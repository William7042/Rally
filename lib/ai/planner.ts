// Planner: one typed goal → a pending plan_version (up to 8 tasks, each assignee with a reason).
import { z } from "zod";
import type { PlanChanges, UUID } from "../types";
import { DATA_RULE, asData, hasModel, runAgent, type ModelClient } from "./agent";
import {
  describeExternal, findPlaces, getAlerts, getDeclarations, getNaturalEvents, getTides, getWeather, type External, type PlaceKind,
} from "./external";
import { fallbackPlan } from "./fallback";
import {
  MAX_STEPS, MAX_TASKS, PLAN_SAFETY, TIME_RULE, localTime, cloneBusy, repairTask, reserve, shape, taskErrors, taskOut, toPlanTask, type TaskOut,
} from "./plan";
import type { MissionContext, Store } from "./store";
import { shiftLimits } from "./rules";
import { candidatesFor, missionTools } from "./tools";

export const planOut = z.object({
  summary: z.string(),
  why_this_time: z.string(),
  supplies: z.array(z.string()),
  risks: z.array(z.string()),
  warnings: z.array(z.string()),
  tasks: z.array(taskOut),
});
export type PlanOut = z.infer<typeof planOut>;

const PLACE_KINDS_BY_TYPE: Record<string, PlaceKind[]> = {
  food: ["food_bank", "shelter", "community_centre", "parking"],
  cleanup: ["waste_bins", "recycling", "toilets", "parking", "beach", "drinking_water"],
  relief: ["shelter", "community_centre", "hospital", "drinking_water"],
  custom: ["community_centre", "parking", "toilets"],
};

export interface PlanResult { plan_version_id: UUID; fallback: boolean; warnings: string[]; seconds: number }

/** Looks up the facts every plan needs, in parallel, before the model starts. */
export async function gatherFacts(ctx: MissionContext, store: Store) {
  const m = ctx.mission;
  const date = m.starts_at.slice(0, 10);
  const coastal = m.type === "cleanup" && /beach|shore|coast|tide|harbor|bay|river/i.test(m.goal);
  const checks: [string, Promise<External<unknown>>][] = [
    ["get_weather", getWeather({ lat: m.lat, lng: m.lng, start: m.starts_at, end: m.ends_at })],
    ["get_alerts", getAlerts(m)],
    ["find_places", findPlaces({ lat: m.lat, lng: m.lng, radius_m: 3000, kinds: PLACE_KINDS_BY_TYPE[m.type] ?? PLACE_KINDS_BY_TYPE.custom })],
  ];
  if (coastal) checks.push(["get_tides", getTides({ lat: m.lat, lng: m.lng, date })]);
  const disaster = m.type === "relief" || /flood|storm|hurricane|wildfire|fire|earthquake|tornado|disaster|evacuat/i.test(m.goal);
  if (disaster) {
    checks.push(["get_disaster_declarations", getDeclarations(m)]);
    checks.push(["get_natural_events", getNaturalEvents(m)]);
  }
  const results = await Promise.all(checks.map(async ([tool, p]) => {
    const r = await p;
    await store.log(m.id, tool, describeExternal(r)).catch(() => undefined);
    return [tool, r.ok
      ? { source: r.source, fetched_at: r.fetched_at, data: r.data, ...(r.saved_copy ? { saved_copy: true } : {}) }
      : { source: r.source, result: r.note }] as const;
  }));
  return Object.fromEntries(results);
}

/** Relief plans follow the service lines disaster agencies use, so they read like a real operation. */
export const RELIEF_LINES = `This is a disaster-relief mission. Organize tasks by the service lines relief agencies like the Red Cross use, and start each task title with its line, e.g. "Distribution · Hand out supply kits":
  - Distribution: emergency supplies handed out at a fixed distribution site (the hub) or delivered to partner sites.
  - Feeding: meals, snacks and water served at the hub or a partner shelter.
  - Shelter support: setting up and staffing a partner shelter or warming centre (cots, supplies, check-in desk), never inside private homes.
  - Logistics: receiving donations, sorting, packing, loading and driving to partner sites.
  - Volunteer intake: greeting new volunteers, a safety briefing, and handing out simple jobs.
Use only the lines the goal needs. Trained roles (first aid, food handling, driving) go to members who have them.`;

export function planInstructions(ctx: MissionContext) {
  return `You are Rally's Planner. Turn a volunteer group's goal into a short, safe, doable plan.
${ctx.mission.type === "relief" ? `\n${RELIEF_LINES}\n` : ""}
Return JSON only, matching the schema. Rules:
- At most ${MAX_TASKS} tasks; aim for 3–6. A task card shows at most ${MAX_STEPS} lines. Rally adds one line for "proof" and one for "use_by" when they're set, so write at most ${MAX_STEPS - 2} steps for food tasks with both, and never write those lines yourself.
- Size tasks to the team you're given (team summary). Each person may work at most ${shiftLimits().dailyMinutes / 60} hours and needs a break after ${shiftLimits().continuousMinutes / 60} hours in a row, so split long work into shifts. Set requires (transport, lifting, certs) to what the task really needs.
- Every task starts and ends inside the mission window (${ctx.mission.starts_at} to ${ctx.mission.ends_at}). Times are ISO 8601 with offset.
- "proof" says what photo shows the task is done, e.g. "Crates stacked at the shelter door". Use "" when no photo is needed.
- "use_by" is an ISO time for food tasks (when the food must be used or handed over), otherwise "".
- Leave "assignees" empty. Rally picks people in the next step.
- Use real places: the mission point or the places in checked_data. Call geocode only for a named place you don't have.
- Choose times using the weather, alerts and tides you were given and explain the choice in why_this_time, naming the source.
- For disaster work, use the FEMA declarations and NASA natural events in checked_data, naming the source and date. If they show nothing, say so; never describe a disaster, alert or damage that isn't in the data or the goal. A goal or reason marked SIMULATED is a drill: plan for it and keep the word "Simulated" when you mention it.
- In disaster areas, volunteers only work at safe staging sites (community centres, shelters, supply hubs) and deliver to partner sites, never into flooded, burned or closed areas.
- ${TIME_RULE()}
- Put anything uncertain or "not checked" in warnings.
- ${PLAN_SAFETY}
- ${DATA_RULE}
Be quick: most plans need no tool calls at all.`;
}

export function teamInstructions() {
  return `You are Rally's team picker. For each task, choose who does it from that task's candidates only. Candidates already passed every hard rule; a higher score is a better fit.
- Pick exactly people_needed people when there are enough candidates; otherwise pick everyone available and say so in warnings.
- Don't put the same person on two tasks that overlap in time, and spread work fairly.
- ${TIME_RULE()}
- Write a one-line "why you" reason for each person that names a real fact from their candidate entry (skill, vehicle, distance, language). Keep it under 15 words.
- ${DATA_RULE}`;
}

export const teamOut = z.object({
  tasks: z.array(z.object({ task: z.number().int(), assignees: z.array(z.object({ user_id: z.string(), reason: z.string() })) })),
  warnings: z.array(z.string()),
});

/** Counts the model needs to size tasks, without anyone's personal details. */
export function teamSummary(ctx: MissionContext) {
  const ms = ctx.members;
  const count = (f: (m: (typeof ms)[number]) => boolean) => ms.filter(f).length;
  const certs: Record<string, number> = {};
  for (const m of ms) for (const c of m.certs) certs[c] = (certs[c] ?? 0) + 1;
  const skills: Record<string, number> = {};
  for (const m of ms) for (const k of m.skills) skills[k] = (skills[k] ?? 0) + 1;
  return {
    members: ms.length,
    with_car_or_truck: count((m) => m.transport === "car" || m.transport === "truck"),
    with_bike: count((m) => m.transport === "bike"),
    can_lift_heavy: count((m) => m.lifting === "heavy"),
    no_lifting: count((m) => m.lifting === "none"),
    under_18: count((m) => m.age_band === "minor"),
    certs, skills,
    languages: [...new Set(ms.flatMap((m) => m.languages))],
  };
}

export function planInput(ctx: MissionContext, facts: Record<string, unknown>) {
  return JSON.stringify({
    goal: asData("organizer goal", ctx.mission.goal),
    mission: {
      type: ctx.mission.type, lat: ctx.mission.lat, lng: ctx.mission.lng,
      starts_at: ctx.mission.starts_at, ends_at: ctx.mission.ends_at,
      local_window: `${localTime(ctx.mission.starts_at)} to ${localTime(ctx.mission.ends_at)}`,
    },
    team: teamSummary(ctx),
    checked_data: facts,
  });
}

export function validatePlan(plan: PlanOut, ctx: MissionContext): string[] {
  const errors: string[] = [];
  if (!plan.tasks.length) errors.push("The plan has no tasks.");
  if (plan.tasks.length > MAX_TASKS) errors.push(`The plan has ${plan.tasks.length} tasks; the limit is ${MAX_TASKS}.`);
  if (ctx.mission.type === "food" && !plan.tasks.some((t) => t.use_by)) {
    errors.push("Food missions need a use_by time on the tasks that move food.");
  }
  const taken = cloneBusy(ctx);
  plan.tasks.forEach((t, i) => {
    errors.push(...taskErrors(t, ctx, taken, `Task ${i + 1} "${t.title}"`));
    reserve(taken, t);
  });
  return errors;
}

/** Phase 1 checks: everything except who is on each task. */
export function validateTasks(plan: PlanOut, ctx: MissionContext): string[] {
  return validatePlan({ ...plan, tasks: plan.tasks.map((t) => ({ ...t, assignees: [] })) }, ctx);
}

/** save_draft_plan: repair what is still wrong, then store a pending plan_version. */
export async function saveDraftPlan(plan: PlanOut, ctx: MissionContext, store: Store, label = "") {
  const warnings = [...plan.warnings];
  const taken = cloneBusy(ctx);
  const tasks: TaskOut[] = plan.tasks.slice(0, MAX_TASKS).map((t) => structuredClone(t));
  if (plan.tasks.length > MAX_TASKS) warnings.push(`Kept the first ${MAX_TASKS} tasks.`);
  const kept: TaskOut[] = [];
  const loadSoFar: string[] = [];
  for (const t of tasks) {
    const blocking = taskErrors({ ...t, assignees: [] }, ctx, new Map(), t.title);
    if (blocking.length) {
      warnings.push(`Dropped "${t.title}": ${blocking[0].replace(`${t.title}: `, "")}`);
      continue;
    }
    warnings.push(...repairTask(t, ctx, taken, loadSoFar));
    reserve(taken, t);
    loadSoFar.push(...t.assignees.map((a) => a.user_id));
    kept.push(t);
  }
  const risks = [...plan.risks];
  if (ctx.mission.type === "food") risks.push("Organizer checks food safety (packaging, smell, use-by) before any handoff.");
  if (ctx.mission.type === "cleanup") risks.push("Don't touch needles, sharps or unknown chemicals: mark the spot and report it.");
  const changes: PlanChanges = {
    summary: `${label}${plan.summary}`.slice(0, 2000),
    why_time: plan.why_this_time.slice(0, 2000),
    supplies: [...new Set(plan.supplies.map((s) => s.trim()).filter(Boolean))].slice(0, 30),
    risks: [...risks, ...[...new Set(warnings)].map((w) => `Warning: ${w}`)].map((r) => r.slice(0, 2000)).slice(0, 40),
    changes: kept.map((t) => ({ op: "add" as const, task: toPlanTask(t, ctx.mission.type) })),
  };
  const id = await store.savePlanVersion(ctx.mission.id, changes);
  const people = new Set(kept.flatMap((t) => t.assignees.map((a) => a.user_id))).size;
  await store.log(ctx.mission.id, "save_draft_plan",
    `Saved draft plan: ${kept.length} tasks, ${people} people assigned${warnings.length ? `, ${warnings.length} warnings` : ""}`);
  return { id, warnings };
}

export async function runPlanner(missionId: UUID, store: Store, options: { client?: ModelClient; deadlineMs?: number; singleAssignee?: boolean } = {}): Promise<PlanResult> {
  const started = Date.now();
  const ctx = await store.missionContext(missionId);
  await store.log(missionId, "planner", `Planning: "${ctx.mission.goal.slice(0, 120)}"`);

  if (!options.client && !hasModel()) {
    await store.log(missionId, "planner", "No OpenAI key set: using the saved fallback plan.");
    return useFallback(ctx, store, started, "AI is not configured");
  }
  let draft: PlanOut;
  try {
    const facts = await gatherFacts(ctx, store);
    const tasks = await runAgent({
      name: "rally_plan",
      missionId,
      store,
      instructions: planInstructions(ctx) + (options.singleAssignee ? "\nUse one volunteer per task card (people_needed: 1)." : ""),
      input: planInput(ctx, facts),
      tools: missionTools(ctx).filter((t) => ["geocode", "find_places", "get_route"].includes(t.name)),
      maxToolCalls: 4,
      schema: planOut,
      validate: (plan) => [
        ...validateTasks(plan, ctx),
        ...(options.singleAssignee && plan.tasks.some((task) => task.people_needed !== 1)
          ? ["Use one volunteer per task card."] : []),
      ],
      client: options.client,
      deadlineMs: options.deadlineMs ?? 26_000,
    });
    draft = {
      ...tasks.output,
      tasks: tasks.output.tasks.map((t) => ({
        ...t, people_needed: options.singleAssignee ? 1 : t.people_needed, assignees: [],
      })),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    await store.log(missionId, "planner", `AI planning failed (${reason}); using the saved fallback plan.`);
    return useFallback(ctx, store, started, reason);
  }

  // Phase 2: code finds who qualifies; the model picks teams and writes reasons.
  const shortlists = draft.tasks.slice(0, MAX_TASKS).map((t, i) => {
    const found = candidatesFor(ctx, shape(t));
    void store.log(missionId, "find_candidates", found.log);
    return {
      task: i, title: t.title, starts_at: t.starts_at, minutes: t.minutes, people_needed: t.people_needed,
      candidates: (found.output as { candidates: unknown[] }).candidates,
    };
  });
  let plan = draft;
  try {
    const remaining = Math.max(8_000, (options.deadlineMs ?? 40_000) - (Date.now() - started));
    const team = await runAgent({
      name: "rally_team",
      missionId,
      store,
      instructions: teamInstructions(),
      input: JSON.stringify({ tasks: shortlists }),
      tools: [],
      schema: teamOut,
      validate: (picks) => validatePlan(withTeams(draft, picks), ctx),
      client: options.client,
      deadlineMs: remaining,
    });
    plan = withTeams(draft, team.output);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    await store.log(missionId, "planner", `AI team picking failed (${reason}); Rally's rules picked the teams.`);
  }
  const { id, warnings } = await saveDraftPlan(plan, ctx, store);
  return { plan_version_id: id, fallback: false, warnings, seconds: (Date.now() - started) / 1000 };
}

function withTeams(draft: PlanOut, picks: z.infer<typeof teamOut>): PlanOut {
  return {
    ...draft,
    warnings: [...draft.warnings, ...picks.warnings],
    tasks: draft.tasks.map((t, i) => ({ ...t, assignees: picks.tasks.find((p) => p.task === i)?.assignees ?? [] })),
  };
}

async function useFallback(ctx: MissionContext, store: Store, started: number, reason: string): Promise<PlanResult> {
  const plan = fallbackPlan(ctx, reason);
  const { id, warnings } = await saveDraftPlan(plan, ctx, store, "FALLBACK (saved sample plan, not AI-generated) · ");
  return { plan_version_id: id, fallback: true, warnings, seconds: (Date.now() - started) / 1000 };
}
