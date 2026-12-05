// Planner: one typed goal → a pending plan_version (up to 8 tasks, each assignee with a reason).
import { z } from "zod";
import type { PlanChanges, UUID } from "../types";
import { DATA_RULE, asData, hasModel, runAgent, type ModelClient } from "./agent";
import {
  describeExternal, findPlaces, getAlerts, getTides, getWeather, type External, type PlaceKind,
} from "./external";
import { fallbackPlan } from "./fallback";
import {
  MAX_STEPS, MAX_TASKS, PLAN_SAFETY, cloneBusy, repairTask, reserve, taskErrors, taskOut, toPlanTask, type TaskOut,
} from "./plan";
import type { MissionContext, Store } from "./store";
import { memberView, missionTools } from "./tools";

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
  const results = await Promise.all(checks.map(async ([tool, p]) => {
    const r = await p;
    await store.log(m.id, tool, describeExternal(r)).catch(() => undefined);
    return [tool, r.ok ? { source: r.source, fetched_at: r.fetched_at, data: r.data } : { source: r.source, result: r.note }] as const;
  }));
  return Object.fromEntries(results);
}

export function planInstructions(ctx: MissionContext) {
  return `You are Rally's Planner. Turn a volunteer group's goal into a short, safe, doable plan.

Return JSON only, matching the schema. Rules:
- At most ${MAX_TASKS} tasks; aim for 3–6. Each task has at most ${MAX_STEPS} short steps INCLUDING a proof step, so if "proof" is set use at most ${MAX_STEPS - 1} steps.
- Every task starts and ends inside the mission window (${ctx.mission.starts_at} to ${ctx.mission.ends_at}). Times are ISO 8601 with offset.
- "proof" says what photo shows the task is done, e.g. "Crates stacked at the shelter door". Use "" when no photo is needed.
- "use_by" is an ISO time for food tasks (when the food must be used or handed over), otherwise "".
- Assign people only from find_candidates results, never more than people_needed, each with a one-line "why you" reason that names a real fact (skill, vehicle, distance, language). Pass everyone you've already placed in already_assigned_in_this_plan so work is shared fairly.
- If find_candidates returns nobody, leave assignees empty and add a warning.
- Use real places: the mission point, find_places results, or geocode results. Name places plainly.
- Choose times using the weather, alerts and tides you were given and explain the choice in why_this_time, naming the source.
- Put anything uncertain or "not checked" in warnings.
- ${PLAN_SAFETY}
- ${DATA_RULE}
Work quickly: you have about ${8} tool calls. Call find_candidates once per task.`;
}

export function planInput(ctx: MissionContext, facts: Record<string, unknown>) {
  return JSON.stringify({
    goal: asData("organizer goal", ctx.mission.goal),
    mission: {
      type: ctx.mission.type, lat: ctx.mission.lat, lng: ctx.mission.lng,
      starts_at: ctx.mission.starts_at, ends_at: ctx.mission.ends_at,
    },
    members: ctx.members.map(memberView),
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

export async function runPlanner(missionId: UUID, store: Store, options: { client?: ModelClient; deadlineMs?: number } = {}): Promise<PlanResult> {
  const started = Date.now();
  const ctx = await store.missionContext(missionId);
  await store.log(missionId, "planner", `Planning: "${ctx.mission.goal.slice(0, 120)}"`);

  if (!options.client && !hasModel()) {
    await store.log(missionId, "planner", "No OpenAI key set: using the saved fallback plan.");
    return useFallback(ctx, store, started, "AI is not configured");
  }
  try {
    const facts = await gatherFacts(ctx, store);
    const result = await runAgent({
      name: "rally_plan",
      missionId,
      store,
      instructions: planInstructions(ctx),
      input: planInput(ctx, facts),
      tools: missionTools(ctx).filter((t) => t.name !== "get_mission_state"),
      schema: planOut,
      validate: (plan) => validatePlan(plan, ctx),
      client: options.client,
      deadlineMs: options.deadlineMs ?? 40_000,
    });
    const { id, warnings } = await saveDraftPlan(result.output, ctx, store);
    return { plan_version_id: id, fallback: false, warnings, seconds: (Date.now() - started) / 1000 };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    await store.log(missionId, "planner", `AI planning failed (${reason}); using the saved fallback plan.`);
    return useFallback(ctx, store, started, reason);
  }
}

async function useFallback(ctx: MissionContext, store: Store, started: number, reason: string): Promise<PlanResult> {
  const plan = fallbackPlan(ctx, reason);
  const { id, warnings } = await saveDraftPlan(plan, ctx, store, "FALLBACK (saved sample plan, not AI-generated) · ");
  return { plan_version_id: id, fallback: true, warnings, seconds: (Date.now() - started) / 1000 };
}
