// Data access for the AI layer. Routes pick the Supabase store in live mode and the
// in-memory mock store when NEXT_PUBLIC_MOCK=1, so every agent runs the same code.
import type {
  AgentLog, AiVerdict, Assignment, Location, Mission, PlanChanges, PlanVersion, Report, Submission, Task, UUID,
} from "../types";
import type { Interval, Member } from "./rules";
import { buildScenarios } from "./scenarios";

export interface MissionContext {
  mission: Mission;
  members: Member[];
  tasks: Task[];
  assignments: Assignment[];
  reports: Report[];
  locations: Location[];
  /** Non-declined commitments of group members on live tasks in any mission. */
  busy: Map<UUID, Interval[]>;
}

export interface SubmissionContext {
  submission: Submission;
  task: Task;
  mission: Mission;
  /** Short-lived URL the model can fetch, or null when no photo is reachable. */
  photo_url: string | null;
}

export interface Store {
  readonly mock: boolean;
  missionContext(missionId: UUID): Promise<MissionContext>;
  activeMissionIds(groupId: UUID): Promise<UUID[]>;
  role(groupId: UUID, userId: UUID): Promise<"organizer" | "member" | null>;
  savePlanVersion(missionId: UUID, changes: PlanChanges): Promise<UUID>;
  log(missionId: UUID, tool: string, summary: string): Promise<void>;
  submission(id: UUID): Promise<SubmissionContext>;
  saveCheck(id: UUID, verdict: AiVerdict, note: string): Promise<void>;
}

export class AiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const LIVE_TASK = new Set(["open", "assigned", "accepted", "in_progress", "submitted", "needs_help"]);

export function busyFrom(tasks: Task[], assignments: Assignment[]): Map<UUID, Interval[]> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const busy = new Map<UUID, Interval[]>();
  for (const a of assignments) {
    const t = byId.get(a.task_id);
    if (!t || a.status === "declined" || !LIVE_TASK.has(t.status)) continue;
    const start = Date.parse(t.starts_at);
    const list = busy.get(a.user_id) ?? [];
    list.push({ start, end: start + t.minutes * 60_000, task_id: t.id });
    busy.set(a.user_id, list);
  }
  return busy;
}

// ---------- In-memory store for NEXT_PUBLIC_MOCK=1 and tests ----------

export interface MockState {
  missions: Mission[];
  members: Map<UUID, Member[]>; // by group
  tasks: Task[];
  assignments: Assignment[];
  reports: Report[];
  locations: Location[];
  submissions: Submission[];
  plan_versions: PlanVersion[];
  agent_log: AgentLog[];
}

export class MockStore implements Store {
  readonly mock = true;
  state: MockState;
  constructor(state?: MockState) {
    this.state = state ?? buildScenarios();
  }

  async missionContext(missionId: UUID): Promise<MissionContext> {
    const s = this.state;
    const mission = s.missions.find((m) => m.id === missionId);
    if (!mission) throw new AiError(404, "Mission not found.");
    const members = s.members.get(mission.group_id) ?? [];
    const tasks = s.tasks.filter((t) => t.mission_id === missionId);
    const ids = new Set(tasks.map((t) => t.id));
    const memberIds = new Set(members.map((m) => m.user_id));
    return {
      mission,
      members,
      tasks,
      assignments: s.assignments.filter((a) => ids.has(a.task_id)),
      reports: s.reports.filter((r) => r.mission_id === missionId),
      locations: s.locations.filter((l) => l.mission_id === missionId),
      busy: busyFrom(s.tasks, s.assignments.filter((a) => memberIds.has(a.user_id))),
    };
  }

  async activeMissionIds(groupId: UUID) {
    return this.state.missions.filter((m) => m.group_id === groupId && m.status !== "done").map((m) => m.id);
  }

  async role(groupId: UUID, userId: UUID) {
    return this.state.members.get(groupId)?.find((m) => m.user_id === userId)?.role ?? null;
  }

  async savePlanVersion(missionId: UUID, changes: PlanChanges) {
    const id = crypto.randomUUID();
    this.state.plan_versions.push({ id, mission_id: missionId, changes, status: "pending", created_at: new Date().toISOString() });
    return id;
  }

  async log(missionId: UUID, tool: string, summary: string) {
    if (process.env.NODE_ENV !== "test" && !process.env.NODE_TEST_CONTEXT) console.log(`[rally ai] ${tool}: ${summary}`);
    this.state.agent_log.push({ id: crypto.randomUUID(), mission_id: missionId, tool, summary, created_at: new Date().toISOString() });
  }

  async submission(id: UUID): Promise<SubmissionContext> {
    const submission = this.state.submissions.find((s) => s.id === id);
    if (!submission) throw new AiError(404, "Submission not found.");
    const task = this.state.tasks.find((t) => t.id === submission.task_id);
    const mission = task && this.state.missions.find((m) => m.id === task.mission_id);
    if (!task || !mission) throw new AiError(404, "Task not found.");
    const photo_url = /^https?:\/\//.test(submission.photo_path) ? submission.photo_path : null;
    return { submission, task, mission, photo_url };
  }

  async saveCheck(id: UUID, verdict: AiVerdict, note: string) {
    const s = this.state.submissions.find((x) => x.id === id);
    if (s) Object.assign(s, { ai_verdict: verdict, ai_note: note });
  }

  /** Mock version of approve_plan, so demos and tests can act on an approved plan. */
  applyPlan(planVersionId: UUID) {
    const plan = this.state.plan_versions.find((p) => p.id === planVersionId);
    if (!plan || plan.status !== "pending") throw new Error("Plan is not pending");
    const mission = this.state.missions.find((m) => m.id === plan.mission_id)!;
    for (const change of plan.changes.changes) {
      if (change.op === "add") {
        const t = change.task;
        const id = crypto.randomUUID();
        this.state.tasks.push({
          id, mission_id: mission.id, title: t.title, steps: t.steps, place: t.place, lat: t.lat, lng: t.lng,
          starts_at: t.starts_at, minutes: t.minutes, people_needed: t.people_needed,
          req_transport: t.requires.transport, req_lifting: t.requires.lifting, req_certs: t.requires.certs,
          proof_needed: t.proof_needed, status: t.assignees.length ? "assigned" : "open", created_at: new Date().toISOString(),
        });
        for (const a of t.assignees) this.state.assignments.push({ task_id: id, user_id: a.user_id, status: "offered", reason: a.reason, created_at: new Date().toISOString() });
      } else if (change.op === "cancel") {
        const t = this.state.tasks.find((x) => x.id === change.task_id)!;
        t.status = "cancelled";
      } else {
        const t = this.state.tasks.find((x) => x.id === change.task_id)!;
        const { assignees, requires, ...rest } = change.fields;
        Object.assign(t, rest);
        if (requires) Object.assign(t, { req_transport: requires.transport, req_lifting: requires.lifting, req_certs: requires.certs });
        if (assignees) {
          const keep = new Set(assignees.map((a) => a.user_id));
          this.state.assignments = this.state.assignments.filter((a) => a.task_id !== t.id || keep.has(a.user_id));
          for (const a of assignees) {
            const existing = this.state.assignments.find((x) => x.task_id === t.id && x.user_id === a.user_id);
            if (existing) { existing.reason = a.reason; if (existing.status === "declined") existing.status = "offered"; }
            else this.state.assignments.push({ task_id: t.id, user_id: a.user_id, status: "offered", reason: a.reason, created_at: new Date().toISOString() });
          }
          const mine = this.state.assignments.filter((a) => a.task_id === t.id);
          if (["open", "assigned", "accepted"].includes(t.status)) {
            t.status = mine.some((a) => a.status === "accepted") ? "accepted" : mine.some((a) => a.status === "offered") ? "assigned" : "open";
          }
        }
      }
    }
    plan.status = "approved";
    Object.assign(mission, {
      summary: plan.changes.summary, why_time: plan.changes.why_time,
      supplies: plan.changes.supplies, risks: plan.changes.risks, status: "active",
    });
  }
}

const globalMock = globalThis as unknown as { __rallyMockStore?: MockStore };
export function mockStore(): MockStore {
  globalMock.__rallyMockStore ??= new MockStore();
  return globalMock.__rallyMockStore;
}
