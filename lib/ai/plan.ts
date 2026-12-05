// Shared plan checking. The model's draft passes through here twice: once to find
// errors to send back, and once to repair whatever is still wrong after the retry.
import { z } from "zod";
import type { PlanTask } from "../types";
import { hardFailures, interval, km, rankCandidates, teamFailures, type Member, type TaskShape } from "./rules";
import type { MissionContext } from "./store";
import { ruleContext } from "./tools";

export const MAX_TASKS = 8;
export const MAX_STEPS = 5;
const MAX_KM_FROM_MISSION = 30;

export const taskOut = z.object({
  title: z.string(),
  place: z.string(),
  lat: z.number(),
  lng: z.number(),
  starts_at: z.string(),
  minutes: z.number().int(),
  people_needed: z.number().int(),
  requires: z.object({
    transport: z.enum(["none", "bike", "car", "truck"]),
    lifting: z.enum(["none", "light", "heavy"]),
    certs: z.array(z.string()),
  }),
  steps: z.array(z.string()),
  proof: z.string(),
  use_by: z.string(),
  assignees: z.array(z.object({ user_id: z.string(), reason: z.string() })),
});
export type TaskOut = z.infer<typeof taskOut>;

export const shape = (t: TaskOut): TaskShape => ({
  title: t.title, steps: t.steps, lat: t.lat, lng: t.lng, starts_at: t.starts_at, minutes: t.minutes,
  people_needed: t.people_needed, req_transport: t.requires.transport, req_lifting: t.requires.lifting,
  req_certs: t.requires.certs,
});

const INDIVIDUALS = /\b(homeless (person|man|woman|people|individuals?)|encampment|tent city|sleeping rough|recipient'?s? (home|address))\b/i;

/** Problems in one task. `taken` holds draft slots so the plan can't double-book itself. */
export function taskErrors(
  t: TaskOut, ctx: MissionContext, taken: Map<string, { start: number; end: number; task_id?: string }[]>,
  label: string, ignoreTaskId?: string,
): string[] {
  const errors: string[] = [];
  const { mission } = ctx;
  const slot = interval(t);
  if (!t.title.trim()) errors.push(`${label}: needs a title`);
  if (!Number.isFinite(slot.start)) errors.push(`${label}: starts_at must be an ISO time`);
  else if (slot.start < Date.parse(mission.starts_at) || slot.end > Date.parse(mission.ends_at)) {
    errors.push(`${label}: must start and finish between ${mission.starts_at} and ${mission.ends_at}`);
  }
  if (t.minutes < 5 || t.minutes > 480) errors.push(`${label}: minutes must be 5–480`);
  if (t.people_needed < 1 || t.people_needed > 50) errors.push(`${label}: people_needed must be 1–50`);
  const ownSteps = t.steps.filter((step) => !GENERATED_STEP.test(step.trim())).length;
  if (ownSteps + (t.proof ? 1 : 0) + (t.use_by ? 1 : 0) > MAX_STEPS) errors.push(`${label}: at most ${MAX_STEPS} steps including the proof and use-by lines Rally adds`);
  if (!Number.isFinite(t.lat) || !Number.isFinite(t.lng) || km(mission, t) > MAX_KM_FROM_MISSION) {
    errors.push(`${label}: location must be a real point within ${MAX_KM_FROM_MISSION} km of the mission`);
  }
  if (INDIVIDUALS.test([t.title, t.place, ...t.steps].join(" "))) {
    errors.push(`${label}: never send volunteers to individual aid recipients or homeless people; use a partner drop-off site`);
  }
  if (t.use_by && !Number.isFinite(Date.parse(t.use_by))) errors.push(`${label}: use_by must be an ISO time or empty`);
  if (t.assignees.length > t.people_needed) errors.push(`${label}: ${t.assignees.length} assignees but only ${t.people_needed} needed`);

  const rules = { ...ruleContext(ctx), busy: taken, ignoreTaskId };
  const team: Member[] = [];
  const seen = new Set<string>();
  for (const a of t.assignees) {
    const member = ctx.members.find((m) => m.user_id === a.user_id);
    if (!member) { errors.push(`${label}: unknown user_id ${a.user_id}`); continue; }
    if (seen.has(a.user_id)) { errors.push(`${label}: ${member.name} is listed twice`); continue; }
    seen.add(a.user_id);
    const fails = hardFailures(member, shape(t), rules);
    if (fails.length) errors.push(`${label}: ${member.name} can't take it (${fails.join(", ")})`);
    else team.push(member);
  }
  errors.push(...teamFailures(shape(t), team).map((e) => `${label}: ${e}`));
  return errors;
}

export function reserve(taken: Map<string, { start: number; end: number; task_id?: string }[]>, t: TaskOut, taskId?: string) {
  const slot = { ...interval(t), task_id: taskId };
  for (const a of t.assignees) taken.set(a.user_id, [...(taken.get(a.user_id) ?? []), slot]);
}

export function cloneBusy(ctx: MissionContext) {
  return new Map([...ctx.busy].map(([k, v]) => [k, [...v]]));
}

/**
 * Makes a task safe to save: canonical cert names, no failing assignees, minors only
 * with an adult, empty slots filled from the ranked shortlist. Returns warnings.
 */
export function repairTask(
  t: TaskOut, ctx: MissionContext, taken: Map<string, { start: number; end: number; task_id?: string }[]>,
  loadSoFar: string[], ignoreTaskId?: string, exclude: string[] = [],
): string[] {
  const warnings: string[] = [];
  const knownCerts = [...new Set(ctx.members.flatMap((m) => m.certs))];
  t.requires.certs = t.requires.certs.map((c) => knownCerts.find((k) => k.toLowerCase() === c.toLowerCase()) ?? c);
  t.people_needed = Math.max(1, Math.min(50, Math.round(t.people_needed)));
  t.minutes = Math.max(5, Math.min(480, Math.round(t.minutes)));
  t.steps = t.steps.filter((s) => s.trim()).slice(0, MAX_STEPS - (t.proof ? 1 : 0));

  const rules = { ...ruleContext(ctx, loadSoFar), busy: taken, ignoreTaskId };
  const kept: TaskOut["assignees"] = [];
  for (const a of t.assignees) {
    const member = ctx.members.find((m) => m.user_id === a.user_id);
    if (!member || kept.some((k) => k.user_id === a.user_id) || exclude.includes(a.user_id)) continue;
    const fails = hardFailures(member, shape(t), rules);
    if (fails.length) warnings.push(`Removed ${member.name} from "${t.title}": ${fails.join(", ")}`);
    else kept.push({ user_id: a.user_id, reason: a.reason.trim().slice(0, 200) || "Matched by Rally's rules." });
  }
  t.assignees = kept.slice(0, t.people_needed);

  // Fill empty slots from the ranked shortlist.
  const team = () => t.assignees.map((a) => ctx.members.find((m) => m.user_id === a.user_id)!);
  const pool = ctx.members.filter((m) => !exclude.includes(m.user_id) && !t.assignees.some((a) => a.user_id === m.user_id));
  // Best score first (fair workload is part of the score). Minors wait until an adult is on the team.
  const ranked = rankCandidates(pool, shape(t), rules)
    .map((c) => ({ m: pool.find((p) => p.user_id === c.user_id)!, why: c.why }));
  const deferred: typeof ranked = [];
  const add = ({ m, why }: (typeof ranked)[number]) =>
    t.assignees.push({ user_id: m.user_id, reason: `Auto-matched by Rally's rules: ${why}.` });
  for (const c of ranked) {
    if (t.assignees.length >= t.people_needed) break;
    if (c.m.age_band === "minor" && !team().some((p) => p.age_band === "adult")) { deferred.push(c); continue; }
    add(c);
    // An adult just joined: waiting minors keep their place in the ranking.
    while (deferred.length && t.assignees.length < t.people_needed && team().some((p) => p.age_band === "adult")) add(deferred.shift()!);
  }
  for (const c of deferred) {
    if (t.assignees.length >= t.people_needed || !team().some((p) => p.age_band === "adult")) break;
    add(c);
  }
  // If a minor still has no adult, take the minor off.
  if (teamFailures(shape(t), team()).length) {
    const removed = team().filter((m) => m.age_band === "minor");
    t.assignees = t.assignees.filter((a) => !removed.some((m) => m.user_id === a.user_id));
    warnings.push(`"${t.title}": took ${removed.map((m) => m.name).join(", ")} off because no adult was free to lead`);
  }
  const open = t.people_needed - t.assignees.length;
  if (open > 0) {
    warnings.push(t.assignees.length
      ? `"${t.title}" still needs ${open} more ${open > 1 ? "people" : "person"}; no one else qualifies`
      : `"${t.title}" is open: no member qualifies yet`);
  }
  return warnings;
}

export const zone = () => process.env.RALLY_TIMEZONE || "America/New_York";

/** e.g. "Sat 6:00 PM" in the demo's time zone, for anything people will read. */
export const localTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: zone() });

export const TIME_RULE = () =>
  `Write every time people will read in local time (${zone()}), like "6:30 PM". Never write UTC or ISO times in summary, why_this_time, steps, warnings, reasons or notes. ISO times are only for the starts_at and use_by fields.`;
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone() });

/** Converts a checked model task into the contract's PlanTask. */
const GENERATED_STEP = /^(Use by .*|The organizer checks food safety.*|Photo proof:.*)$/i;

export function toPlanTask(t: TaskOut, missionType: string): PlanTask {
  // Rally writes these lines itself; drop any copies the model echoed back.
  const safetyLine = Boolean(t.use_by) || (missionType === "food" && t.requires.transport !== "none");
  const steps = t.steps.filter((step) => !GENERATED_STEP.test(step.trim()))
    .slice(0, MAX_STEPS - (safetyLine ? 1 : 0) - (t.proof ? 1 : 0));
  if (t.use_by) steps.push(`Use by ${clock(t.use_by)}. The organizer checks food safety before handoff.`);
  else if (missionType === "food" && t.requires.transport !== "none") {
    steps.push("The organizer checks food safety before handoff.");
  }
  if (t.proof) steps.push(`Photo proof: ${t.proof}`);
  return {
    title: t.title.trim().slice(0, 200),
    steps: steps.map((s) => s.slice(0, 2000)),
    place: t.place.trim().slice(0, 200) || "Mission point",
    lat: t.lat,
    lng: t.lng,
    starts_at: new Date(t.starts_at).toISOString(),
    minutes: t.minutes,
    people_needed: t.people_needed,
    requires: { transport: t.requires.transport, lifting: t.requires.lifting, certs: t.requires.certs },
    proof_needed: Boolean(t.proof.trim()),
    assignees: t.assignees,
  };
}

export const PLAN_SAFETY = [
  "Never place pins on or send volunteers to individual aid recipients, homeless people or private homes. Use partner drop-off sites such as shelters or food banks.",
  "Never send volunteers into a hazard zone or into an area under an active warning. If a warning is active, say so in warnings and plan only safe work.",
  "Cleanup tasks never ask members to handle needles, sharps or unknown chemicals: they mark and report them.",
  "Food tasks need a use_by time and an organizer food-safety check before handoff.",
  "Members under 18 only work on tasks with 2+ people and an adult on the team, and never drive.",
  "Only use coordinates from the mission, from tool results, or from the checked data given to you. If something was 'not checked', do not guess its value.",
].join("\n- ");
