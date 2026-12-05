// Replanner: a dropout, report or weather change → a pending list of changes.
// It only touches affected tasks, never verified ones, and keeps people who accepted.
import { z } from "zod";
import type { Change, PlanChanges, PlanTask, Task, UUID } from "../types";
import { DATA_RULE, asData, hasModel, runAgent, type ModelClient } from "./agent";
import { describeExternal, getAlerts, getWeather } from "./external";
import { PLAN_SAFETY, TIME_RULE, localTime, zone, cloneBusy, repairTask, reserve, taskErrors, taskOut, toPlanTask, type TaskOut } from "./plan";
import type { MissionContext, Store } from "./store";
import { memberView, missionState, missionTools } from "./tools";

const FINAL = new Set(["verified", "cancelled"]);

export const replanOut = z.object({
  summary: z.string(),
  changes: z.array(z.object({
    op: z.enum(["reassign", "update", "cancel", "add"]),
    task_id: z.string(),
    task: taskOut.nullable(),
    why: z.string(),
  })),
  warnings: z.array(z.string()),
});
export type ReplanOut = z.infer<typeof replanOut>;

/** Tasks the replan may change, and why each one needs attention. */
export function affectedTasks(ctx: MissionContext, reason: string): Map<UUID, string> {
  const affected = new Map<UUID, string>();
  const live = ctx.tasks.filter((t) => !FINAL.has(t.status));
  for (const t of live) {
    const mine = ctx.assignments.filter((a) => a.task_id === t.id);
    const declined = mine.filter((a) => a.status === "declined");
    const active = mine.filter((a) => a.status !== "declined");
    if (declined.length && active.length < t.people_needed) {
      const names = declined.map((a) => ctx.members.find((m) => m.user_id === a.user_id)?.name ?? "someone");
      affected.set(t.id, `${names.join(", ")} can't do it; ${t.people_needed - active.length} spot(s) open`);
    } else if (t.status === "needs_help") affected.set(t.id, "a member asked for help");
    else if (!active.length && t.status === "open") affected.set(t.id, "nobody is assigned");
    // People who left the group can't keep tasks.
    const gone = active.filter((a) => !ctx.members.some((m) => m.user_id === a.user_id));
    if (gone.length) affected.set(t.id, "an assignee left the group");
  }
  const broad = /weather|rain|storm|wind|heat|cold|snow|flood|alert|tide|closed|cancel|late|delay|change|surge|joined|walk-?up|new volunteers/i.test(reason) || ctx.reports.length > 0;
  if (broad || !affected.size) {
    for (const t of live) if (!affected.has(t.id) && t.status !== "submitted") affected.set(t.id, `may be affected: ${reason || "conditions changed"}`);
  }
  return affected;
}

const toOut = (t: Task, ctx: MissionContext): TaskOut => ({
  title: t.title, place: t.place, lat: t.lat, lng: t.lng, starts_at: t.starts_at, minutes: t.minutes,
  people_needed: t.people_needed,
  requires: { transport: t.req_transport, lifting: t.req_lifting, certs: t.req_certs },
  steps: t.steps, proof: "", use_by: "",
  assignees: ctx.assignments
    .filter((a) => a.task_id === t.id && a.status !== "declined" && ctx.members.some((m) => m.user_id === a.user_id))
    .map((a) => ({ user_id: a.user_id, reason: a.reason })),
});

export const MAX_LIVE_TASKS = 10;

export function validateReplan(out: ReplanOut, ctx: MissionContext, affected: Map<UUID, string>): string[] {
  const errors: string[] = [];
  const live = ctx.tasks.filter((t) => !FINAL.has(t.status)).length;
  const adds = out.changes.filter((c) => c.op === "add").length;
  const cancels = out.changes.filter((c) => c.op === "cancel").length;
  if (live + adds - cancels > MAX_LIVE_TASKS) errors.push(`At most ${MAX_LIVE_TASKS} live tasks in a mission; you'd have ${live + adds - cancels}. Grow existing teams instead.`);
  const taken = cloneBusy(ctx);
  for (const c of out.changes) {
    const existing = ctx.tasks.find((t) => t.id === c.task_id);
    if (c.op !== "add") {
      if (!existing) { errors.push(`${c.op}: unknown task_id ${c.task_id}`); continue; }
      if (existing.status === "verified") { errors.push(`"${existing.title}" is verified and must not change`); continue; }
      if (!affected.has(existing.id)) { errors.push(`"${existing.title}" is not affected; leave it alone`); continue; }
    }
    if (c.op === "cancel" || (c.op === "reassign" && !c.task)) continue;
    if (!c.task) { errors.push(`${c.op} "${existing?.title ?? "new task"}" needs the full task`); continue; }
    errors.push(...taskErrors(c.task, ctx, taken, `"${c.task.title}"`, existing?.id));
    reserve(taken, c.task, existing?.id);
  }
  return errors;
}

/** Turns checked replan output into contract changes; keeps accepted people on their tasks. */
export function buildChanges(out: ReplanOut, ctx: MissionContext, affected: Map<UUID, string>) {
  const warnings = [...out.warnings];
  const changes: (Change & { why?: string })[] = [];
  const taken = cloneBusy(ctx);
  const declinedBy = (taskId: string) => ctx.assignments.filter((a) => a.task_id === taskId && a.status === "declined").map((a) => a.user_id);
  const loadSoFar: string[] = [];

  for (const c of out.changes) {
    const existing = ctx.tasks.find((t) => t.id === c.task_id);
    if (c.op !== "add" && (!existing || existing.status === "verified" || existing.status === "cancelled" || !affected.has(existing.id))) {
      if (existing) warnings.push(`Skipped a change to "${existing.title}": it isn't open to changes.`);
      continue;
    }
    if (c.op === "cancel") {
      changes.push({ op: "cancel", task_id: existing!.id, why: c.why });
      continue;
    }
    const draft = structuredClone(c.task ?? (existing ? toOut(existing, ctx) : null));
    if (!draft) continue;
    if (existing) {
      // Never drop someone who already accepted, unless they declined since.
      for (const a of ctx.assignments.filter((x) => x.task_id === existing.id && x.status === "accepted")) {
        if (!draft.assignees.some((d) => d.user_id === a.user_id)) draft.assignees.unshift({ user_id: a.user_id, reason: a.reason });
      }
      if (c.op === "reassign") Object.assign(draft, { ...toOut(existing, ctx), assignees: draft.assignees });
    }
    const exclude = existing ? declinedBy(existing.id) : [];
    warnings.push(...repairTask(draft, ctx, taken, loadSoFar, existing?.id, exclude));
    reserve(taken, draft, existing?.id);
    loadSoFar.push(...draft.assignees.map((a) => a.user_id));

    if (c.op === "add" || !existing) {
      changes.push({ op: "add", task: toPlanTask(draft, ctx.mission.type), why: c.why });
      continue;
    }
    const next = toPlanTask(draft, ctx.mission.type);
    // A reassign only changes people. An update keeps the task's proof requirement.
    next.proof_needed ||= existing.proof_needed;
    const fields: Partial<PlanTask> = c.op === "reassign" ? {} : diff(existing, next);
    fields.assignees = next.assignees;
    changes.push({ op: "update", task_id: existing.id, fields, why: c.why });
  }
  return { changes, warnings };
}

function diff(t: Task, next: PlanTask): Partial<PlanTask> {
  const fields: Partial<PlanTask> = {};
  if (next.title !== t.title) fields.title = next.title;
  if (JSON.stringify(next.steps) !== JSON.stringify(t.steps)) fields.steps = next.steps;
  if (next.place !== t.place) fields.place = next.place;
  if (next.lat !== t.lat || next.lng !== t.lng) Object.assign(fields, { lat: next.lat, lng: next.lng });
  if (Date.parse(next.starts_at) !== Date.parse(t.starts_at)) fields.starts_at = next.starts_at;
  if (next.minutes !== t.minutes) fields.minutes = next.minutes;
  if (next.people_needed !== t.people_needed) fields.people_needed = next.people_needed;
  if (next.requires.transport !== t.req_transport || next.requires.lifting !== t.req_lifting
    || JSON.stringify(next.requires.certs) !== JSON.stringify(t.req_certs)) fields.requires = next.requires;
  if (next.proof_needed !== t.proof_needed) fields.proof_needed = next.proof_needed;
  return fields;
}

/** Code-only repair used when the AI is unavailable: refill open spots from the shortlist. */
export function ruleRepair(ctx: MissionContext, affected: Map<UUID, string>): ReplanOut {
  const changes = [...affected.keys()]
    .map((id) => ctx.tasks.find((t) => t.id === id)!)
    .filter((t) => {
      const active = ctx.assignments.filter((a) => a.task_id === t.id && a.status !== "declined").length;
      return active < t.people_needed;
    })
    .map((t) => ({ op: "reassign" as const, task_id: t.id, task: null, why: affected.get(t.id) ?? "spot open" }));
  return { summary: "Refilled open spots with the best qualified members.", changes, warnings: [] };
}

export async function runReplan(missionId: UUID, reason: string, store: Store, options: {
  client?: ModelClient;
  deadlineMs?: number;
  dropoutTaskId?: UUID;
  singleAssignee?: boolean;
} = {}) {
  const started = Date.now();
  const ctx = await store.missionContext(missionId);
  const affected = affectedTasks(ctx, reason);
  if (options.dropoutTaskId) {
    for (const taskId of affected.keys()) {
      if (taskId !== options.dropoutTaskId) affected.delete(taskId);
    }
  }
  if (options.singleAssignee) {
    for (const task of ctx.tasks) {
      if (task.status === "submitted") affected.delete(task.id);
    }
  }
  await store.log(missionId, "replanner", `Replanning (${reason || "change reported"}): ${affected.size} task(s) affected`);

  let out: ReplanOut;
  let usedAi = false;
  if (!options.client && !hasModel()) {
    out = ruleRepair(ctx, affected);
    await store.log(missionId, "replanner", "No OpenAI key set: refilled open spots with the rules engine.");
  } else {
    try {
      const m = ctx.mission;
      const checkedData = {};
      if (!options.dropoutTaskId) {
        const [weather, alerts] = await Promise.all([
          getWeather({ lat: m.lat, lng: m.lng, start: m.starts_at, end: m.ends_at }),
          getAlerts(m),
        ]);
        await store.log(missionId, "get_weather", describeExternal(weather));
        await store.log(missionId, "get_alerts", describeExternal(alerts));
        Object.assign(checkedData, {
          weather: weather.ok ? { source: weather.source, fetched_at: weather.fetched_at, summary: weather.data.summary } : weather.note,
          alerts: alerts.ok ? alerts.data : alerts.note,
        });
      }
      const toolNames = options.dropoutTaskId
        ? ["find_candidates", "get_mission_state"]
        : ["find_candidates", "geocode", "find_places", "get_route", "get_weather", "get_alerts", "get_tides", "get_disaster_context"];
      const result = await runAgent({
        name: "rally_replan",
        missionId,
        store,
        instructions: `You are Rally's Replanner. Something changed during a live volunteer mission. Repair the plan with as few changes as possible.

- Only change the affected tasks listed. Never change verified tasks. Leave everything else alone.
- For a dropout, use op "reassign" with task_id and task: null, OR op "update" with the full corrected task. Find replacements with find_candidates, passing the task's task_id (people who declined are left out for you) and give each new person a one-line "why you" reason.
- If the reason is a warning or hazard (real or marked SIMULATED), change only the tasks inside the warned area or whose route crosses it. Prefer moving them to a safe site (the hub, a staging site, or remote work) over cancelling. Tasks at sites the reason says are safe keep running, with one added safety step if useful. Say what changed in "why". Keep the word "Simulated" for drills.
- ${TIME_RULE()}
- If new walk-up volunteers joined (a surge), put them to work safely: raise people_needed on tasks that can use more hands, and add simple tasks that need no training (sorting, packing, greeting, setup) at safe sites. Walk-ups' training is not verified: never give them driving, first aid, food handling or other trained roles, and put each new team with at least one experienced member. Keep each change small and say how many walk-ups each task absorbs.
- Use "cancel" only when a task can't be done safely. Use "add" (task_id "") only when a new task is truly needed.
- People who already accepted stay on their task.
- Keep each task's existing steps unless the change requires new ones; at most 5 steps including proof.
- Explain each change in "why" and give a one-sentence summary the organizer will read before approving.
- ${PLAN_SAFETY}
- ${DATA_RULE}
${options.singleAssignee ? "Use one volunteer per task card (people_needed: 1). Leave submitted tasks alone." : ""}
${options.dropoutTaskId ? "This is a roster-only repair. Call find_candidates and return exactly one reassign for the affected task. Include the selected volunteer in the full task's assignees, or use null if there is no candidate." : ""}`,
        input: JSON.stringify({
          reason: asData("replan reason", reason),
          affected: [...affected].map(([task_id, why]) => ({ task_id, why })),
          state: missionState(ctx),
          local_time_zone: zone(),
          mission_window_local: `${localTime(ctx.mission.starts_at)} to ${localTime(ctx.mission.ends_at)}`,
          members: ctx.members.map(memberView),
          checked_data: checkedData,
        }),
        tools: missionTools(ctx).filter((t) => toolNames.includes(t.name)),
        schema: replanOut,
        validate: (o) => [
          ...validateReplan(o, ctx, affected),
          ...(options.singleAssignee && o.changes.some((change) => change.task && change.task.people_needed !== 1)
            ? ["Use one volunteer per task card."] : []),
          ...(options.dropoutTaskId && (o.changes.length !== 1 || o.changes[0].op !== "reassign" || o.changes[0].task_id !== options.dropoutTaskId)
            ? ["Return exactly one reassignment for the dropout task."] : []),
        ],
        client: options.client,
        deadlineMs: options.deadlineMs ?? 35_000,
      });
      if ((options.singleAssignee || options.dropoutTaskId) && result.errors.length) {
        throw new Error("The proposal did not pass Rally's plan checks.");
      }
      out = result.output;
      usedAi = true;
    } catch (error) {
      const why = error instanceof Error ? error.message : "unknown error";
      await store.log(missionId, "replanner", `AI replan failed (${why}); refilled open spots with the rules engine.`);
      out = ruleRepair(ctx, affected);
    }
  }

  const { changes, warnings } = buildChanges(out, ctx, affected);
  const payload: PlanChanges & { note: string } = {
    summary: ctx.mission.summary,
    why_time: ctx.mission.why_time,
    supplies: ctx.mission.supplies,
    risks: [...ctx.mission.risks.filter((r) => !r.startsWith("Warning: ")), ...warnings.map((w) => `Warning: ${w}`)],
    changes,
    note: `${usedAi ? "" : "Rules-engine repair (no AI). "}${out.summary}`.slice(0, 2000),
  };
  const id = await store.savePlanVersion(missionId, payload);
  await store.log(missionId, "save_draft_plan", `Proposed ${changes.length} change(s) for approval${warnings.length ? `, ${warnings.length} warning(s)` : ""}`);
  return { plan_version_id: id, ai: usedAi, changes: changes.length, warnings, seconds: (Date.now() - started) / 1000 };
}

