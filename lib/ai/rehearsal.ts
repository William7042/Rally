import { z } from "zod";
import { beachCenter, beachSites, names, type Job, type Person, type Proposal } from "@/components/member/rehearsal";
import type { Assignment, Mission, Task } from "../types";
import { hasModel, type ModelClient } from "./agent";
import { runPlanner } from "./planner";
import { runReplan } from "./replan";
import type { Member } from "./rules";
import { AiError, MockStore } from "./store";

const people = ["maya", "sam", "noor"] as const;
const person = z.enum(people);
const text = z.string().max(2000);
const timestamp = z.iso.datetime({ offset: true });
const snapshotJob = z.object({
  id: z.string().min(1).max(80),
  title: text,
  time: text,
  place: text,
  steps: z.array(text).max(10),
  bring: text,
  team: text,
  reason: text,
  status: z.enum(["open", "assigned", "accepted", "in_progress", "submitted", "verified", "needs_help", "cancelled"]),
  owner: z.union([person, z.literal("")]),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  startsAt: timestamp.optional(),
  minutes: z.number().int().min(5).max(480).optional(),
  requires: z.object({
    transport: z.enum(["none", "bike", "car", "truck"]),
    lifting: z.enum(["none", "light", "heavy"]),
    certs: z.array(text).max(30),
  }).optional(),
  proofNeeded: z.boolean().optional(),
  declined: z.array(person).max(3).optional(),
});

const goal = z.string().trim().min(1).max(1000);
export const rehearsalSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan"), goal }),
  z.object({
    action: z.literal("replan"),
    goal,
    reason: z.string().trim().min(1).max(1000),
    startsAt: timestamp.optional(),
    jobs: z.array(snapshotJob).min(1).max(40).refine(
      (tasks) => new Set(tasks.map((task) => task.id)).size === tasks.length,
      "Each task must have a unique ID.",
    ),
    dropoutTaskId: z.string().max(80).optional(),
  }),
]);
export type RehearsalRequest = z.infer<typeof rehearsalSchema>;

const missionId = "beach-rehearsal";
const groupId = "coast-crew";
const zone = "America/New_York";
const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
const defaultRequirements: NonNullable<Job["requires"]> = { transport: "none", lifting: "light", certs: [] };
const offset = (stamp: string, minutes: number) => new Date(Date.parse(stamp) + 60_000 * minutes).toISOString();

function tomorrowMorning(now: Date) {
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(tomorrow);
  const midday = new Date(date + "T15:00:00Z");
  const localHour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hour: "2-digit",
  }).format(midday));
  return offset(midday.toISOString(), (9 - localHour) * 60);
}

function roster(): Member[] {
  return people.map((user_id) => ({
    user_id,
    name: names[user_id],
    role: "member",
    transport: user_id === "maya" ? "none" : "car",
    skills: user_id === "maya" ? ["Litter cleanup", "Shoreline safety"] : ["Driving", "Delivery"],
    lifting: user_id === "maya" ? "light" : "heavy",
    certs: [], mobility: [], languages: ["English"], interests: [],
    age_band: "adult", radius_km: 20, notes: "", availability: "",
  }));
}

function toTask(job: Job, mission: Mission): Task {
  const site = beachSites[job.id] ?? beachCenter;
  const savedSlot = job.id === "shore" ? 30 : job.id === "drive" ? 60 : 95;
  const savedMinutes = job.id === "shore" ? 20 : job.id === "drive" ? 30 : 10;
  const requires = job.requires ?? { ...defaultRequirements, transport: job.id === "drive" ? "car" : "none" };
  return {
    id: job.id, mission_id: mission.id, title: job.title, steps: job.steps,
    place: job.place, lat: job.lat ?? site.lat, lng: job.lng ?? site.lng,
    starts_at: job.startsAt ?? offset(mission.starts_at, savedSlot), minutes: job.minutes ?? savedMinutes,
    people_needed: 1, req_transport: requires.transport, req_lifting: requires.lifting,
    req_certs: requires.certs, proof_needed: job.proofNeeded ?? true,
    status: job.status, created_at: mission.created_at,
  };
}

function assignmentsFor(job: Job, created_at: string): Assignment[] {
  const assignments: Assignment[] = (job.declined ?? [])
    .filter((id) => id !== job.owner)
    .map((user_id) => ({ task_id: job.id, user_id, status: "declined", reason: "", created_at }));
  if (job.owner) {
    assignments.push({
      task_id: job.id, user_id: job.owner, reason: job.reason, created_at,
      status: job.status === "assigned" ? "offered" : "accepted",
    });
  }
  return assignments;
}

export async function proposeRehearsal(input: RehearsalRequest, client?: ModelClient): Promise<Proposal> {
  const now = new Date();
  const planning = input.action === "plan";
  if (planning && !client && !hasModel()) {
    throw new AiError(503, "Live AI needs OPENAI_API_KEY in .env.local. Add it and restart Rally.");
  }
  const startsAt = (!planning && input.startsAt) || tomorrowMorning(now);
  const current = planning ? [] : input.jobs;
  const dropout = planning ? undefined : input.dropoutTaskId;
  if (dropout && !current.some((job) => job.id === dropout && job.status === "open"
    && (job.declined?.length || job.id === "drive"))) {
    throw new AiError(409, "That volunteer opening has changed.");
  }
  const mission: Mission = {
    id: missionId, group_id: groupId, type: "cleanup", goal: input.goal, ...beachCenter,
    starts_at: startsAt, ends_at: offset(startsAt, 180), status: planning ? "draft" : "active",
    summary: "", why_time: "", supplies: [], risks: [], created_at: now.toISOString(),
  };
  const store = new MockStore({
    missions: [mission], members: new Map([[groupId, roster()]]),
    tasks: current.map((job) => toTask(job, mission)),
    assignments: current.flatMap((job) => assignmentsFor(
      job.id === dropout && job.id === "drive" && !job.declined?.length ? { ...job, declined: ["sam"] } : job,
      mission.created_at,
    )),
    reports: [], locations: [], submissions: [], plan_versions: [], agent_log: [],
  });
  const result = planning
    ? await runPlanner(missionId, store, { client, singleAssignee: true })
    : await runReplan(missionId, input.reason, store, {
        client, singleAssignee: true, dropoutTaskId: dropout, deadlineMs: dropout ? 9_000 : undefined,
      });
  const plan = store.state.plan_versions.find((entry) => entry.id === result.plan_version_id);
  if (!plan) throw new AiError(500, "Rally did not return a proposal.");
  const activity = store.state.agent_log.map(({ summary }) => summary);
  const { changes } = plan;
  if (planning && (("fallback" in result && result.fallback) || !changes.changes.length)) {
    throw new AiError(502, "Live AI did not produce a usable plan. Try building the plan again.");
  }

  const changedIds = new Set(changes.changes.flatMap((change) => change.op === "add" ? [] : [change.task_id]));
  // Materialize the pending plan in this request's private store for preview.
  // The browser's active jobs are replaced only after the organizer approves.
  store.applyPlan(plan.id);
  const next = store.state.tasks.map((task): Job => {
    const existing = current.find((job) => job.id === task.id);
    if (existing && !changedIds.has(task.id)) return existing;
    changedIds.add(task.id);
    const assignment = store.state.assignments.find((row) => row.task_id === task.id && row.status !== "declined");
    return {
      id: task.id, title: task.title, steps: task.steps, place: task.place,
      time: timeLabel.format(new Date(task.starts_at)) + " · " + task.minutes + " min",
      bring: changes.supplies.length ? changes.supplies.join(", ").slice(0, 2000) : existing?.bring ?? "See task steps",
      team: existing?.team ?? "Coast Crew", reason: assignment?.reason ?? "",
      owner: (assignment?.user_id as Person | undefined) ?? "", status: task.status,
      lat: task.lat, lng: task.lng, startsAt: task.starts_at, minutes: task.minutes,
      requires: { transport: task.req_transport, lifting: task.req_lifting, certs: task.req_certs },
      proofNeeded: task.proof_needed, declined: existing?.declined,
    };
  });
  const source = "ai" in result && !result.ai ? "rules" : "ai";
  const note = (changes as typeof changes & { note?: string }).note;
  return {
    source, startsAt, jobs: next, activity, changedJobIds: [...changedIds],
    summary: changes.changes.length ? note ?? changes.summary : "Rally found no changes to propose.",
    warnings: planning ? changes.risks : result.warnings,
  };
}
