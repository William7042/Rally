export type UUID = string;
export type Timestamp = string;
export type MissionType = "food" | "cleanup" | "relief" | "custom";
export type Transport = "none" | "bike" | "car" | "truck";
export type Lifting = "none" | "light" | "heavy";
export type AgeBand = "minor" | "adult";
export type GroupRole = "organizer" | "member";
export type MissionStatus = "draft" | "active" | "done";
export type TaskStatus =
  | "open"
  | "assigned"
  | "accepted"
  | "in_progress"
  | "submitted"
  | "verified"
  | "needs_help"
  | "cancelled";
export type AssignmentStatus = "offered" | "accepted" | "declined";
export type AiVerdict = "ok" | "unclear" | "mismatch";
export type ReviewDecision = "approve" | "redo";
export type PlanStatus = "pending" | "approved" | "rejected";
export type TaskAction = "accept" | "decline" | "start" | "help" | "join";

interface CreatedRow {
  created_at: Timestamp;
}

interface IdentifiedRow extends CreatedRow {
  id: UUID;
}

export interface Profile extends CreatedRow {
  user_id: UUID;
  name: string;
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
}

export interface Group extends IdentifiedRow {
  name: string;
  type: MissionType;
  join_code: string;
}

export interface Membership extends CreatedRow {
  group_id: UUID;
  user_id: UUID;
  role: GroupRole;
  availability: string;
}

export interface Mission extends IdentifiedRow {
  group_id: UUID;
  type: MissionType;
  goal: string;
  lat: number;
  lng: number;
  starts_at: Timestamp;
  ends_at: Timestamp;
  status: MissionStatus;
  summary: string;
  why_time: string;
  supplies: string[];
  risks: string[];
}

export interface Task extends IdentifiedRow {
  mission_id: UUID;
  title: string;
  steps: string[];
  place: string;
  lat: number;
  lng: number;
  starts_at: Timestamp;
  minutes: number;
  people_needed: number;
  req_transport: Transport;
  req_lifting: Lifting;
  req_certs: string[];
  proof_needed: boolean;
  status: TaskStatus;
}

export interface Assignment extends CreatedRow {
  task_id: UUID;
  user_id: UUID;
  status: AssignmentStatus;
  reason: string;
}

export interface Submission extends IdentifiedRow {
  task_id: UUID;
  user_id: UUID;
  photo_path: string;
  note: string;
  ai_verdict: AiVerdict | null;
  ai_note: string | null;
  decision: ReviewDecision | null;
}

export interface Report extends IdentifiedRow {
  mission_id: UUID;
  user_id: UUID;
  type: string;
  text: string;
  lat: number;
  lng: number;
}

export interface PlanTask {
  title: string;
  steps: string[];
  place: string;
  lat: number;
  lng: number;
  starts_at: Timestamp;
  minutes: number;
  people_needed: number;
  requires: { transport: Transport; lifting: Lifting; certs: string[] };
  proof_needed: boolean;
  assignees: { user_id: UUID; reason: string }[];
}

export type Change =
  | { op: "add"; task: PlanTask }
  | { op: "update"; task_id: UUID; fields: Partial<PlanTask> }
  | { op: "cancel"; task_id: UUID };

export interface PlanChanges {
  summary: string;
  why_time: string;
  supplies: string[];
  risks: string[];
  changes: Change[];
}

export interface PlanVersion extends IdentifiedRow {
  mission_id: UUID;
  changes: PlanChanges;
  status: PlanStatus;
}

export interface AgentLog extends IdentifiedRow {
  mission_id: UUID;
  tool: string;
  summary: string;
}

export interface Location extends CreatedRow {
  user_id: UUID;
  mission_id: UUID;
  lat: number;
  lng: number;
  accuracy_m: number;
  updated_at: Timestamp;
}

export interface MissionDetails {
  mission: Mission;
  tasks: Task[];
  assignments: Assignment[];
  submissions: Submission[];
  plan_versions: PlanVersion[];
  agent_log: AgentLog[];
}

export type GroupInput = Pick<Group, "name" | "type">;
export type ProfileInput = Omit<Profile, "user_id" | "created_at">;
export type MissionInput = Pick<Mission, "group_id" | "type" | "goal" | "lat" | "lng" | "starts_at" | "ends_at">;
export type LocationInput = Pick<Location, "mission_id" | "lat" | "lng" | "accuracy_m">;
export interface ApiError { error: string }
