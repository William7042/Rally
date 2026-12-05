// Live store. Uses the service-role key on the server only, after http.ts has checked
// that the caller belongs to the group. plan_versions, agent_log and AI verdicts are
// written here because members can't write those tables directly.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AiVerdict, Assignment, Location, Membership, Mission, PlanChanges, Profile, Report, Submission, Task, UUID,
} from "../types";
import type { Member } from "./rules";
import { AiError, busyFrom, type MissionContext, type Store, type SubmissionContext } from "./store";

function rows<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new AiError(502, `Couldn't read ${what}.`);
  if (r.data === null) throw new AiError(404, `${what} not found.`);
  return r.data;
}

export class SupabaseStore implements Store {
  readonly mock = false;
  constructor(private db: SupabaseClient) {}

  static fromEnv(): SupabaseStore {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new AiError(503, "The AI service isn't connected to the database.");
    return new SupabaseStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
  }

  async missionContext(missionId: UUID): Promise<MissionContext> {
    const db = this.db;
    const mission = rows(await db.from("missions").select("*").eq("id", missionId).maybeSingle<Mission>(), "Mission");
    const [memberships, tasks, reports, locations] = await Promise.all([
      db.from("memberships").select("*").eq("group_id", mission.group_id).returns<Membership[]>(),
      db.from("tasks").select("*").eq("mission_id", missionId).returns<Task[]>(),
      db.from("reports").select("*").eq("mission_id", missionId).order("created_at", { ascending: false }).limit(20).returns<Report[]>(),
      db.from("locations").select("*").eq("mission_id", missionId).returns<Location[]>(),
    ]);
    const ms = rows(memberships, "members");
    const ts = rows(tasks, "tasks");
    const ids = ms.map((m) => m.user_id);
    const profiles = rows(await db.from("profiles").select("*").in("user_id", ids).returns<Profile[]>(), "profiles");
    const members: Member[] = ms.flatMap((m) => {
      const p = profiles.find((x) => x.user_id === m.user_id);
      return p ? [{ ...p, role: m.role, availability: m.availability ?? "" }] : [];
    });

    // Every live commitment of these members, in any mission, for double-booking.
    const allAssignments = ids.length
      ? rows(await db.from("assignments").select("*").in("user_id", ids).neq("status", "declined").returns<Assignment[]>(), "assignments")
      : [];
    const missionAssignments = ts.length
      ? rows(await db.from("assignments").select("*").in("task_id", ts.map((t) => t.id)).returns<Assignment[]>(), "assignments")
      : [];
    const otherTaskIds = [...new Set(allAssignments.map((a) => a.task_id))].filter((id) => !ts.some((t) => t.id === id));
    const otherTasks = otherTaskIds.length
      ? rows(await db.from("tasks").select("*").in("id", otherTaskIds).returns<Task[]>(), "tasks")
      : [];

    return {
      mission,
      members,
      tasks: ts,
      assignments: missionAssignments,
      reports: rows(reports, "reports"),
      locations: rows(locations, "locations"),
      busy: busyFrom([...ts, ...otherTasks], allAssignments),
    };
  }

  async activeMissionIds(groupId: UUID) {
    const r = await this.db.from("missions").select("id").eq("group_id", groupId).eq("status", "active").returns<{ id: UUID }[]>();
    return rows(r, "missions").map((m) => m.id);
  }

  async role(groupId: UUID, userId: UUID) {
    const r = await this.db.from("memberships").select("role").eq("group_id", groupId).eq("user_id", userId).maybeSingle<{ role: "organizer" | "member" }>();
    return r.data?.role ?? null;
  }

  async savePlanVersion(missionId: UUID, changes: PlanChanges) {
    const r = await this.db.from("plan_versions").insert({ mission_id: missionId, changes, status: "pending" }).select("id").single<{ id: UUID }>();
    return rows(r, "plan version").id;
  }

  async log(missionId: UUID, tool: string, summary: string) {
    await this.db.from("agent_log").insert({ mission_id: missionId, tool, summary: summary.slice(0, 500) });
  }

  async submission(id: UUID): Promise<SubmissionContext> {
    const submission = rows(await this.db.from("submissions").select("*").eq("id", id).maybeSingle<Submission>(), "Submission");
    const task = rows(await this.db.from("tasks").select("*").eq("id", submission.task_id).maybeSingle<Task>(), "Task");
    const mission = rows(await this.db.from("missions").select("*").eq("id", task.mission_id).maybeSingle<Mission>(), "Mission");
    const signed = await this.db.storage.from("submission-photos").createSignedUrl(submission.photo_path, 300);
    return { submission, task, mission, photo_url: signed.data?.signedUrl ?? null };
  }

  async saveCheck(id: UUID, verdict: AiVerdict, note: string) {
    await this.db.from("submissions").update({ ai_verdict: verdict, ai_note: note }).eq("id", id);
  }
}
