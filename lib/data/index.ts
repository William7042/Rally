import type {
  AgentLog, AiVerdict, Assignment, Group, GroupInput, Location, LocationInput, Mission,
  MissionDetails, MissionInput, PlanChanges, PlanVersion, Profile, ProfileInput,
  ReviewDecision, Submission, Task, TaskAction, TaskStatus, UUID,
} from "../types";
import { demo, DEMO_EMAIL, DEMO_USER_ID } from "./fixtures";
import * as live from "./live";

const mock = process.env.NEXT_PUBLIC_MOCK === "1";

export interface Session {
  user: { id: UUID; email: string };
  access_token: string;
}

export interface GroupMember extends Profile {
  role: "organizer" | "member";
  availability: string;
}

const state = structuredClone(demo);
const accounts = new Map([[DEMO_EMAIL, DEMO_USER_ID]]);
const listeners = new Map<UUID, Set<() => void>>();
let session = demoSession(DEMO_EMAIL, DEMO_USER_ID);

function demoSession(email: string, id: UUID): Session {
  return { user: { email, id }, access_token: "simulated-session" };
}

function getRow<T>(rows: T[], predicate: (row: T) => boolean, label: string): T {
  const row = rows.find(predicate);
  if (!row) throw new Error(`${label} not found.`);
  return row;
}

function activeUser() {
  return session.user.id;
}

function now() {
  return new Date().toISOString();
}

function emit(missionId: UUID) {
  listeners.get(missionId)?.forEach((callback) => queueMicrotask(callback));
}

export async function getSession(): Promise<Session> {
  if (!mock) return live.getSession();
  return structuredClone(session);
}

export async function signIn(email: string, password: string): Promise<Session> {
  if (!mock) return live.signIn(email, password);
  const address = email.trim().toLowerCase();
  const id = accounts.get(address);
  if (!id) throw new Error("Simulated account not found.");
  session = demoSession(address, id);
  return getSession();
}

export async function signUp(email: string, password: string): Promise<Session> {
  if (!mock) return live.signUp(email, password);
  const address = email.trim().toLowerCase();
  if (!address) throw new Error("Enter an email address.");
  if (accounts.has(address)) throw new Error("Simulated account already exists.");
  const id = crypto.randomUUID();
  accounts.set(address, id);
  session = demoSession(address, id);
  return getSession();
}

export async function getMyGroups(): Promise<Group[]> {
  if (!mock) return live.getMyGroups();
  const userId = activeUser();
  const groups = state.memberships.filter(({ user_id }) => user_id === userId);
  return structuredClone(state.groups.filter(({ id }) => groups.some(({ group_id }) => group_id === id)));
}

export async function getGroup(id: UUID): Promise<Group> {
  if (!mock) return live.getGroup(id);
  return structuredClone(getRow(state.groups, (group) => group.id === id, "Group"));
}

export async function getMembers(groupId: UUID): Promise<GroupMember[]> {
  if (!mock) return live.getMembers(groupId);
  return structuredClone(state.memberships
    .filter(({ group_id }) => group_id === groupId)
    .flatMap(({ user_id, role, availability }) => {
      const profile = state.profiles.find((item) => item.user_id === user_id);
      return profile ? [{ ...profile, role, availability }] : [];
    }));
}

export async function getMissions(groupId: UUID): Promise<Mission[]> {
  if (!mock) return live.getMissions(groupId);
  return structuredClone(state.missions.filter(({ group_id }) => group_id === groupId));
}

export async function getMission(id: UUID): Promise<MissionDetails> {
  if (!mock) return live.getMission(id);
  const mission = getRow(state.missions, (item) => item.id === id, "Mission");
  const tasks = state.tasks.filter(({ mission_id }) => mission_id === id);
  const taskIds = new Set(tasks.map((task) => task.id));
  return structuredClone({
    mission,
    tasks,
    assignments: state.assignments.filter(({ task_id }) => taskIds.has(task_id)),
    submissions: state.submissions.filter(({ task_id }) => taskIds.has(task_id)),
    plan_versions: state.plan_versions.filter(({ mission_id }) => mission_id === id),
    agent_log: state.agent_log.filter(({ mission_id }) => mission_id === id),
  });
}

export async function getMyTasks(missionId?: UUID): Promise<Task[]> {
  if (!mock) return live.getMyTasks(missionId);
  const userId = activeUser();
  const ids = new Set(state.assignments
    .filter(({ user_id, status }) => user_id === userId && status !== "declined")
    .map(({ task_id }) => task_id));
  return structuredClone(state.tasks.filter(({ id, mission_id }) =>
    ids.has(id) && (missionId === undefined || mission_id === missionId)));
}

export async function getLocations(missionId: UUID): Promise<Location[]> {
  if (!mock) return live.getLocations(missionId);
  const userId = activeUser();
  const mission = getRow(state.missions, ({ id }) => id === missionId, "Mission");
  const membership = state.memberships.find(({ group_id, user_id }) =>
    group_id === mission.group_id && user_id === userId);
  if (!membership || mission.status === "done") return [];

  const locations = state.locations.filter(({ mission_id }) => mission_id === missionId);
  if (membership.role === "organizer") return structuredClone(locations);

  const tasks = new Set((await getMyTasks(missionId)).map(({ id }) => id));
  const teammates = new Set(state.assignments
    .filter(({ task_id, status }) => tasks.has(task_id) && status === "accepted")
    .map(({ user_id }) => user_id));
  return structuredClone(locations.filter(({ user_id }) =>
    teammates.has(user_id) && state.profiles.some((profile) =>
      profile.user_id === user_id && profile.age_band === "adult")));
}

export function subscribeMission(id: UUID, onChange: () => void): () => void {
  if (!mock) return live.subscribeMission(id, onChange);
  const callbacks = listeners.get(id) ?? new Set();
  const listener = () => {
    if (callbacks.has(listener)) onChange();
  };
  callbacks.add(listener);
  listeners.set(id, callbacks);

  return () => {
    callbacks.delete(listener);
    if (callbacks.size === 0 && listeners.get(id) === callbacks) listeners.delete(id);
  };
}

export async function createGroup(input: GroupInput): Promise<{ group: Group }> {
  if (!mock) return live.api("groups", "POST", input);
  const userId = activeUser();
  const id = crypto.randomUUID();
  const group = { ...input, id, join_code: id.slice(0, 8).toUpperCase(), created_at: now() };
  state.groups.push(group);
  state.memberships.push({ group_id: id, user_id: userId, role: "organizer", availability: "", created_at: now() });
  return structuredClone({ group });
}

export async function joinGroup(code: string): Promise<{ group: Group }> {
  if (!mock) return live.api("groups/join", "POST", { code });
  const userId = activeUser();
  const group = getRow(state.groups, ({ join_code }) => join_code === code.trim().toUpperCase(), "Group");
  if (!state.memberships.some(({ group_id, user_id }) => group_id === group.id && user_id === userId)) {
    state.memberships.push({ group_id: group.id, user_id: userId, role: "member", availability: "", created_at: now() });
  }
  return structuredClone({ group });
}

export async function updateProfile(input: ProfileInput): Promise<{ profile: Profile }> {
  if (!mock) return live.api("profile", "PUT", { profile: input });
  const userId = activeUser();
  const index = state.profiles.findIndex(({ user_id }) => user_id === userId);
  const profile = {
    ...structuredClone(input),
    user_id: userId,
    created_at: state.profiles[index]?.created_at ?? now(),
  };
  if (index === -1) state.profiles.push(profile);
  else state.profiles[index] = profile;
  return structuredClone({ profile });
}

export async function createMission(input: MissionInput): Promise<{ mission: Mission }> {
  if (!mock) return live.api("missions", "POST", input);
  getRow(state.groups, ({ id }) => id === input.group_id, "Group");
  const mission: Mission = {
    ...input, id: crypto.randomUUID(), status: "draft", created_at: now(),
    summary: "", why_time: "", supplies: [], risks: [],
  };
  state.missions.push(mission);
  emit(mission.id);
  return structuredClone({ mission });
}

export async function approvePlan(
  id: UUID, approve: boolean, changes?: PlanChanges,
): Promise<{ ok: true }> {
  if (!mock) return live.api(`plans/${encodeURIComponent(id)}/approve`, "POST", { approve, changes });
  const plan = getRow(state.plan_versions, (item) => item.id === id, "Plan");
  plan.status = approve ? "approved" : "rejected";
  if (changes) plan.changes = structuredClone(changes);
  emit(plan.mission_id);
  return { ok: true };
}

const taskStatuses: Record<TaskAction, TaskStatus> = {
  accept: "accepted", decline: "open", start: "in_progress", help: "needs_help", join: "accepted",
};

export async function respondToTask(id: UUID, action: TaskAction, note?: string): Promise<{ task: Task }> {
  if (!mock) return live.api(`tasks/${encodeURIComponent(id)}/respond`, "POST", { action, note });
  const userId = activeUser();
  const task = getRow(state.tasks, (item) => item.id === id, "Task");
  const assignment = state.assignments.find(({ task_id, user_id }) => task_id === id && user_id === userId);
  if (action === "accept" || action === "decline" || action === "join") {
    const status: Assignment["status"] = action === "decline" ? "declined" : "accepted";
    if (assignment) {
      assignment.status = status;
      if (note !== undefined) assignment.reason = note;
    } else {
      state.assignments.push({ task_id: id, user_id: userId, status, reason: note ?? "", created_at: now() });
    }
  }
  task.status = taskStatuses[action];
  emit(task.mission_id);
  return structuredClone({ task });
}

export async function submitTask(id: UUID, photo: File, note = ""): Promise<{ submission: Submission }> {
  if (!mock) {
    const form = new FormData();
    form.set("photo", photo);
    form.set("note", note);
    return live.api(`tasks/${encodeURIComponent(id)}/submit`, "POST", form);
  }
  const userId = activeUser();
  const task = getRow(state.tasks, (item) => item.id === id, "Task");
  const submission: Submission = {
    id: crypto.randomUUID(), task_id: id, user_id: userId, created_at: now(),
    photo_path: `simulated/${photo.name}`, note, ai_verdict: null, ai_note: null, decision: null,
  };
  state.submissions.push(submission);
  task.status = "submitted";
  emit(task.mission_id);
  return structuredClone({ submission });
}

export async function reviewSubmission(id: UUID, decision: ReviewDecision, note?: string): Promise<{ ok: true }> {
  if (!mock) return live.api(`submissions/${encodeURIComponent(id)}/review`, "POST", { decision, note });
  const submission = getRow(state.submissions, (item) => item.id === id, "Submission");
  const task = getRow(state.tasks, ({ id }) => id === submission.task_id, "Task");
  submission.decision = decision;
  task.status = decision === "approve" ? "verified" : "in_progress";
  emit(task.mission_id);
  return { ok: true };
}

export async function shareLocation(input: LocationInput): Promise<{ ok: true }> {
  if (!mock) return live.api("location", "POST", input);
  const userId = activeUser();
  const mission = getRow(state.missions, ({ id }) => id === input.mission_id, "Mission");
  if (mission.status === "done") throw new Error("This mission has ended.");
  getRow(state.memberships, ({ group_id, user_id }) =>
    group_id === mission.group_id && user_id === userId, "Membership");
  const index = state.locations.findIndex(({ mission_id, user_id }) =>
    mission_id === input.mission_id && user_id === userId);
  const previous = state.locations[index];
  if (previous && Date.now() - Date.parse(previous.updated_at) < 15_000) return { ok: true };

  const updated_at = now();
  const next = { ...input, user_id: userId, updated_at, created_at: previous?.created_at ?? updated_at };
  if (index === -1) state.locations.push(next);
  else state.locations[index] = next;
  emit(input.mission_id);
  return { ok: true };
}

export async function stopSharingLocation(missionId: UUID): Promise<{ ok: true }> {
  if (!mock) return live.api(`location?${new URLSearchParams({ mission_id: missionId })}`, "DELETE");
  const userId = activeUser();
  const index = state.locations.findIndex(({ mission_id, user_id }) =>
    mission_id === missionId && user_id === userId);
  if (index !== -1) {
    state.locations.splice(index, 1);
    emit(missionId);
  }
  return { ok: true };
}

// Free-text availability fails the hard rule. Empty means always free, matching the AI mock store.
function windowsOrAlways(availability: string): string {
  const text = availability.trim();
  if (!text) return "";
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? text : "";
  } catch {
    return "";
  }
}

function missionSnapshot(mission: Mission) {
  const tasks = state.tasks.filter((task) => task.mission_id === mission.id);
  const taskIds = new Set(tasks.map((task) => task.id));
  return {
    mission,
    members: state.memberships
      .filter((membership) => membership.group_id === mission.group_id)
      .flatMap((membership) => {
        const profile = state.profiles.find((item) => item.user_id === membership.user_id);
        if (!profile) return [];
        return [{
          user_id: profile.user_id,
          name: profile.name,
          role: membership.role,
          skills: profile.skills,
          certs: profile.certs,
          transport: profile.transport,
          lifting: profile.lifting,
          mobility: profile.mobility,
          languages: profile.languages,
          interests: profile.interests,
          age_band: profile.age_band,
          radius_km: profile.radius_km,
          notes: profile.notes,
          availability: windowsOrAlways(membership.availability),
        }];
      }),
    tasks,
    assignments: state.assignments.filter((assignment) => taskIds.has(assignment.task_id)),
    reports: state.reports.filter((report) => report.mission_id === mission.id),
    locations: state.locations.filter((location) => location.mission_id === mission.id),
    submissions: state.submissions.filter((submission) => taskIds.has(submission.task_id)),
  };
}

async function postBridge<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/ai/bridge", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-rally-mock-user": activeUser(),
    },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : "Rally did not finish that request. Try again.";
    throw new Error(message);
  }
  return payload as T;
}

function keepLog(entries: AgentLog[]) {
  const seen = new Set(state.agent_log.map((entry) => entry.id));
  for (const entry of entries) {
    if (!seen.has(entry.id)) state.agent_log.push(entry);
  }
}

interface Planned {
  plan_version_id: UUID;
  plan: PlanVersion | null;
  agent_log: AgentLog[];
}

function keepPlan(missionId: UUID, result: Planned): { plan_version_id: UUID } {
  if (!result.plan) throw new Error("The planner did not return a plan. Try again.");
  const index = state.plan_versions.findIndex((plan) => plan.id === result.plan!.id);
  if (index === -1) state.plan_versions.push(result.plan);
  else state.plan_versions[index] = result.plan;
  keepLog(result.agent_log);
  emit(missionId);
  return { plan_version_id: result.plan_version_id };
}

export async function planMission(id: UUID): Promise<{ plan_version_id: UUID }> {
  if (!mock) return live.api(`missions/${encodeURIComponent(id)}/plan`);
  const mission = getRow(state.missions, (item) => item.id === id, "Mission");
  const result = await postBridge<Planned>({ action: "plan", missions: [missionSnapshot(mission)] });
  return keepPlan(id, result);
}

export async function replanMission(id: UUID, reason: string): Promise<{ plan_version_id: UUID }> {
  if (!mock) return live.api(`missions/${encodeURIComponent(id)}/replan`, "POST", { reason });
  const mission = getRow(state.missions, (item) => item.id === id, "Mission");
  const result = await postBridge<Planned>({
    action: "replan",
    reason,
    missions: [missionSnapshot(mission)],
  });
  return keepPlan(id, result);
}

export async function getHelp(
  groupId: UUID, message: string,
): Promise<{ reply: string; suggestions: { task_id: UUID; why: string }[] }> {
  if (!mock) return live.api("help", "POST", { group_id: groupId, message });
  const missions = state.missions
    .filter((mission) => mission.group_id === groupId && mission.status !== "done")
    .map((mission) => missionSnapshot(mission));
  return postBridge({ action: "help", group_id: groupId, message, missions });
}

export async function checkSubmission(id: UUID): Promise<{ ai_verdict: AiVerdict; ai_note: string }> {
  if (!mock) return live.api(`submissions/${encodeURIComponent(id)}/check`);
  const submission = getRow(state.submissions, (item) => item.id === id, "Submission");
  const task = getRow(state.tasks, (item) => item.id === submission.task_id, "Task");
  const mission = getRow(state.missions, (item) => item.id === task.mission_id, "Mission");
  const result = await postBridge<{ ai_verdict: AiVerdict; ai_note: string; agent_log: AgentLog[] }>({
    action: "check",
    submission_id: id,
    missions: [missionSnapshot(mission)],
  });
  submission.ai_verdict = result.ai_verdict;
  submission.ai_note = result.ai_note;
  keepLog(result.agent_log);
  emit(task.mission_id);
  return { ai_verdict: result.ai_verdict, ai_note: result.ai_note };
}
