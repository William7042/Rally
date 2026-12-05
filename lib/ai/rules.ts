// Assignment rules. The model proposes; this file decides who may take a task.
// Hard rules mirror private.assert_assignment in the database, plus the rules the
// database cannot see (mobility, minors). Scoring ranks everyone who passes.
import type { AgeBand, Lifting, Transport, UUID } from "../types";

export interface Member {
  user_id: UUID;
  name: string;
  role: "organizer" | "member";
  skills: string[];
  certs: string[];
  transport: Transport;
  lifting: Lifting;
  mobility: string[];
  languages: string[];
  interests: string[];
  age_band: AgeBand;
  radius_km: number;
  notes: string;
  /** "" means always available; otherwise JSON [{starts_at, ends_at}]. */
  availability: string;
}

export interface TaskShape {
  title: string;
  steps: string[];
  lat: number;
  lng: number;
  starts_at: string;
  minutes: number;
  people_needed: number;
  req_transport: Transport;
  req_lifting: Lifting;
  req_certs: string[];
}

export interface Interval { start: number; end: number; task_id?: string }

export interface RuleContext {
  mission: { lat: number; lng: number };
  /** Existing commitments per user (other tasks, other missions). */
  busy: Map<UUID, Interval[]>;
  /** Number of tasks each user already holds in this mission, for fair workload. */
  load: Map<UUID, number>;
  /** Fresh shared positions only (callers drop stale ones; see freshLocations). */
  locations: Map<UUID, { lat: number; lng: number }>;
  /** Task being re-checked, so its own slot does not count as a clash. */
  ignoreTaskId?: string;
}

/**
 * Shift limits, after NIOSH's advice to cap hours per 24 h and allow breaks.
 * Defaults suit a volunteer shift; set RALLY_MAX_SHIFT_HOURS / RALLY_MAX_CONTINUOUS_HOURS to change them.
 */
export const shiftLimits = () => ({
  dailyMinutes: 60 * Number(process.env.RALLY_MAX_SHIFT_HOURS || 4),
  continuousMinutes: 60 * Number(process.env.RALLY_MAX_CONTINUOUS_HOURS || 3),
  breakMinutes: 15,
});

const TRANSPORT: Transport[] = ["none", "bike", "car", "truck"];
const LIFTING: Lifting[] = ["none", "light", "heavy"];
export const STALE_LOCATION_MS = 2 * 60 * 1000;

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  // Same haversine as the database (Earth diameter 12742 km).
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function interval(task: Pick<TaskShape, "starts_at" | "minutes">): Interval {
  const start = Date.parse(task.starts_at);
  return { start, end: start + task.minutes * 60_000 };
}

export function parseAvailability(text: string): Interval[] | "always" | null {
  if (!text.trim()) return "always";
  try {
    const windows: unknown = JSON.parse(text);
    if (!Array.isArray(windows)) return null;
    const parsed = windows.map((w) => ({
      start: Date.parse((w as { starts_at?: string }).starts_at ?? ""),
      end: Date.parse((w as { ends_at?: string }).ends_at ?? ""),
    }));
    return parsed.every((w) => Number.isFinite(w.start) && Number.isFinite(w.end)) ? parsed : null;
  } catch {
    return null;
  }
}

/** A task that needs a car or truck is a driving task. */
export const isDriving = (task: Pick<TaskShape, "req_transport">) =>
  task.req_transport === "car" || task.req_transport === "truck";

const mentions = (task: Pick<TaskShape, "title" | "steps">, word: RegExp) =>
  word.test([task.title, ...task.steps].join(" "));

/** Reasons a member may not take a task. Empty list means allowed. */
export function hardFailures(member: Member, task: TaskShape, ctx: RuleContext): string[] {
  const fails: string[] = [];
  const slot = interval(task);

  const availability = parseAvailability(member.availability);
  if (availability === null) fails.push("availability is not set as time windows");
  else if (availability !== "always" && !availability.some((w) => w.start <= slot.start && w.end >= slot.end)) {
    fails.push("not available then");
  }
  if (TRANSPORT.indexOf(member.transport) < TRANSPORT.indexOf(task.req_transport)) {
    fails.push(`needs ${task.req_transport}`);
  }
  if (LIFTING.indexOf(member.lifting) < LIFTING.indexOf(task.req_lifting)) {
    fails.push(`needs ${task.req_lifting} lifting`);
  }
  const missing = task.req_certs.filter((c) => !member.certs.includes(c));
  if (missing.length) fails.push(`missing ${missing.join(", ")}`);
  if (km(ctx.mission, task) > member.radius_km) fails.push("outside travel radius");

  const mobility = member.mobility.map((m) => m.toLowerCase());
  if (mobility.some((m) => m.includes("seated")) && (task.req_lifting !== "none" || isDriving(task))) {
    fails.push("needs a seated task");
  }
  if (mobility.length && task.req_lifting === "heavy") fails.push("mobility needs rule out heavy lifting");
  if (mobility.some((m) => m.includes("stairs")) && mentions(task, /\bstairs?\b|\bladder\b/i)) {
    fails.push("task involves stairs");
  }

  // Walk-ups' training isn't verified yet (see WALK_UP_NOTE in scenarios.ts): no driving or certified work.
  if (member.notes.startsWith("Walk-up volunteer:") && (isDriving(task) || task.req_certs.length)) {
    fails.push("walk-up: training not verified");
  }

  if (member.age_band === "minor") {
    if (isDriving(task)) fails.push("under 18: no driving tasks");
    if (task.people_needed < 2) fails.push("under 18: no solo tasks");
  }

  // Only skip the task being re-checked. Draft slots have no task_id and must still count.
  const others = (ctx.busy.get(member.user_id) ?? []).filter((b) => ctx.ignoreTaskId === undefined || b.task_id !== ctx.ignoreTaskId);
  if (others.some((b) => b.start < slot.end && slot.start < b.end)) fails.push("double-booked");
  else fails.push(...shiftFailures(others, slot));
  return fails;
}

/** Too many hours in 24 h, or too long without a break. */
export function shiftFailures(others: Interval[], slot: Interval): string[] {
  const limits = shiftLimits();
  const day = 24 * 60 * 60_000;
  const minutes = (i: Interval) => (i.end - i.start) / 60_000;
  const inDay = others.filter((b) => b.end > slot.end - day && b.start < slot.start + day);
  const total = inDay.reduce((sum, b) => sum + minutes(b), 0) + minutes(slot);
  if (total > limits.dailyMinutes) return [`would pass the ${limits.dailyMinutes / 60}-hour shift limit`];

  // Join work separated by less than a short break into one block.
  const gap = limits.breakMinutes * 60_000;
  const all = [...inDay, slot].sort((a, b) => a.start - b.start);
  let block = { ...all[0] };
  for (const next of all.slice(1)) {
    if (next.start - block.end < gap) block.end = Math.max(block.end, next.end);
    else {
      if (block.start <= slot.start && slot.end <= block.end) break;
      block = { ...next };
    }
  }
  if (minutes(block) > limits.continuousMinutes) {
    return [`needs a ${limits.breakMinutes}-minute break after ${limits.continuousMinutes / 60} hours`];
  }
  return [];
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
const stem = (w: string) => w.replace(/(ing|ers|er|es|s)$/, "");

function overlap(items: string[], text: Set<string>): number {
  if (!items.length) return 0;
  const stems = new Set([...text].map(stem));
  const hits = items.filter((item) => [...words(item)].some((w) => stems.has(stem(w))));
  return hits.length / items.length;
}

export interface Candidate {
  user_id: UUID;
  name: string;
  score: number;
  distance_km: number | null;
  why: string;
  parts: { skills: number; distance: number; workload: number; interests_languages: number };
}

/** Score 0–100: skills 40, distance 25, fair workload 20, interests and languages 15. */
export function score(member: Member, task: TaskShape, ctx: RuleContext): Candidate {
  const text = words([task.title, ...task.steps].join(" "));
  const skill = member.skills.length ? Math.min(1, overlap(member.skills, text) * 2) : 0;

  const here = ctx.locations.get(member.user_id);
  const distance_km = here ? km(here, task) : null;
  const distance = distance_km === null ? 0.5 : Math.max(0, 1 - distance_km / Math.max(1, member.radius_km));

  const load = ctx.load.get(member.user_id) ?? 0;
  const workload = 1 / (1 + load);

  const interest = overlap(member.interests, text);
  const named = member.languages.filter((l) => text.has(l.toLowerCase()));
  const languageNeeded = [...text].some((w) => LANGUAGE_WORDS.has(w));
  const language = languageNeeded ? (named.length ? 1 : 0) : 0.5;
  const interestsLanguages = (interest + language) / 2;

  const total = 40 * skill + 25 * distance + 20 * workload + 15 * interestsLanguages;
  const why: string[] = [];
  const skillHits = member.skills.filter((s) => [...words(s)].some((w) => [...text].map(stem).includes(stem(w))));
  if (skillHits.length) why.push(`skills: ${skillHits.join(", ")}`);
  if (distance_km !== null) why.push(`${distance_km.toFixed(1)} km away now`);
  if (isDriving(task)) why.push(`has a ${member.transport}`);
  if (named.length) why.push(`speaks ${named.join(", ")}`);
  why.push(load ? `${load} task${load > 1 ? "s" : ""} already` : "no tasks yet");

  return {
    user_id: member.user_id,
    name: member.name,
    score: Math.round(total),
    distance_km: distance_km === null ? null : Math.round(distance_km * 10) / 10,
    why: why.join("; "),
    parts: { skills: skill, distance, workload, interests_languages: interestsLanguages },
  };
}

const LANGUAGE_WORDS = new Set([
  "spanish", "english", "french", "arabic", "mandarin", "chinese", "korean", "russian",
  "portuguese", "hindi", "bengali", "urdu", "vietnamese", "tagalog", "haitian", "creole", "polish",
]);

/** Everyone who passes the hard rules, best first. */
export function rankCandidates(members: Member[], task: TaskShape, ctx: RuleContext): Candidate[] {
  return members
    .filter((m) => hardFailures(m, task, ctx).length === 0)
    .map((m) => score(m, task, ctx))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function freshLocations(
  rows: { user_id: UUID; lat: number; lng: number; updated_at: string }[],
  now = Date.now(),
): Map<UUID, { lat: number; lng: number }> {
  return new Map(
    rows.filter((r) => now - Date.parse(r.updated_at) <= STALE_LOCATION_MS)
      .map((r) => [r.user_id, { lat: r.lat, lng: r.lng }]),
  );
}

/** Team-level rule: a task with a minor needs an adult on it too. */
export function teamFailures(task: TaskShape, team: Member[]): string[] {
  const minors = team.filter((m) => m.age_band === "minor");
  if (minors.length && !team.some((m) => m.age_band === "adult")) {
    return [`${minors.map((m) => m.name).join(", ")} must work with an adult on "${task.title}"`];
  }
  return [];
}
