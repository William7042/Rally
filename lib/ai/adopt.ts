// Copies the browser's mock mission into the server mock store before an agent runs.
// The two stores do not share memory: the UI keeps its own copy, the agents keep theirs.
import { z } from "zod";
import type {
  Assignment, Location, Mission, Report, Submission, Task,
} from "../types";
import type { Member } from "./rules";
import type { MockStore } from "./store";

const uuid = z.uuid();
const text = z.string();
const words = z.array(text);

const memberSchema = z.object({
  user_id: uuid,
  name: text,
  role: z.enum(["organizer", "member"]),
  skills: words,
  certs: words,
  transport: z.enum(["none", "bike", "car", "truck"]),
  lifting: z.enum(["none", "light", "heavy"]),
  mobility: words,
  languages: words,
  interests: words,
  age_band: z.enum(["minor", "adult"]),
  radius_km: z.number(),
  notes: text,
  availability: text,
});

const missionSchema = z.object({
  id: uuid,
  group_id: uuid,
  type: z.enum(["food", "cleanup", "relief", "custom"]),
  goal: text,
  lat: z.number(),
  lng: z.number(),
  starts_at: text,
  ends_at: text,
  status: z.enum(["draft", "active", "done"]),
  summary: text,
  why_time: text,
  supplies: words,
  risks: words,
  created_at: text,
});

const taskSchema = z.object({
  id: uuid,
  mission_id: uuid,
  title: text,
  steps: words,
  place: text,
  lat: z.number(),
  lng: z.number(),
  starts_at: text,
  minutes: z.number(),
  people_needed: z.number(),
  req_transport: z.enum(["none", "bike", "car", "truck"]),
  req_lifting: z.enum(["none", "light", "heavy"]),
  req_certs: words,
  proof_needed: z.boolean(),
  status: z.enum(["open", "assigned", "accepted", "in_progress", "submitted", "verified", "needs_help", "cancelled"]),
  created_at: text,
});

const assignmentSchema = z.object({
  task_id: uuid,
  user_id: uuid,
  status: z.enum(["offered", "accepted", "declined"]),
  reason: text,
  created_at: text,
});

const reportSchema = z.object({
  id: uuid,
  mission_id: uuid,
  user_id: uuid,
  type: text,
  text,
  lat: z.number(),
  lng: z.number(),
  created_at: text,
});

const locationSchema = z.object({
  user_id: uuid,
  mission_id: uuid,
  lat: z.number(),
  lng: z.number(),
  accuracy_m: z.number(),
  updated_at: text,
  created_at: text,
});

const submissionSchema = z.object({
  id: uuid,
  task_id: uuid,
  user_id: uuid,
  photo_path: text,
  note: text,
  ai_verdict: z.enum(["ok", "unclear", "mismatch"]).nullable(),
  ai_note: text.nullable(),
  decision: z.enum(["approve", "redo"]).nullable(),
  created_at: text,
});

export const snapshotSchema = z.object({
  mission: missionSchema,
  members: z.array(memberSchema).max(200),
  tasks: z.array(taskSchema).max(200),
  assignments: z.array(assignmentSchema).max(400),
  reports: z.array(reportSchema).max(100),
  locations: z.array(locationSchema).max(200),
  submissions: z.array(submissionSchema).max(200),
});

export const bridgeSchema = z.object({
  action: z.enum(["plan", "replan", "help", "check"]),
  reason: z.string().max(1000).optional(),
  message: z.string().max(1000).optional(),
  group_id: uuid.optional(),
  submission_id: uuid.optional(),
  missions: z.array(snapshotSchema).max(20).default([]),
});

export type MissionSnapshot = z.infer<typeof snapshotSchema>;

export function adoptMissions(store: MockStore, snapshots: MissionSnapshot[]) {
  for (const snapshot of snapshots) adoptMission(store, snapshot);
}

function adoptMission(store: MockStore, snapshot: MissionSnapshot) {
  const state = store.state;
  const mission = snapshot.mission as Mission;
  const index = state.missions.findIndex((item) => item.id === mission.id);
  if (index === -1) state.missions.push(structuredClone(mission));
  else state.missions[index] = structuredClone(mission);

  state.members.set(mission.group_id, structuredClone(snapshot.members) as Member[]);

  const previous = new Set(state.tasks.filter((task) => task.mission_id === mission.id).map((task) => task.id));
  const next = new Set(snapshot.tasks.map((task) => task.id));
  const touched = (taskId: string) => previous.has(taskId) || next.has(taskId);

  state.tasks = state.tasks
    .filter((task) => task.mission_id !== mission.id)
    .concat(structuredClone(snapshot.tasks) as Task[]);
  state.assignments = state.assignments
    .filter((assignment) => !touched(assignment.task_id))
    .concat(structuredClone(snapshot.assignments) as Assignment[]);
  state.submissions = state.submissions
    .filter((submission) => !touched(submission.task_id))
    .concat(structuredClone(snapshot.submissions) as Submission[]);
  state.reports = state.reports
    .filter((report) => report.mission_id !== mission.id)
    .concat(structuredClone(snapshot.reports) as Report[]);
  state.locations = state.locations
    .filter((location) => location.mission_id !== mission.id)
    .concat(structuredClone(snapshot.locations) as Location[]);
}
