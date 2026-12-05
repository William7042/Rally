import {
  createClient,
  type RealtimeChannel,
  type Session as SupabaseSession,
  type SupabaseClient,
} from "@supabase/supabase-js";
import type {
  AgentLog, Assignment, Group, Location, Mission, MissionDetails,
  PlanVersion, Submission, Task, UUID,
} from "../types";
import type { GroupMember, Session } from "./index";

type Table<Row> = {
  Row: { [Key in keyof Row]: Row[Key] };
  Insert: never;
  Update: never;
  Relationships: [];
};

type Database = {
  public: {
    Tables: {
      groups: Table<Group>;
      missions: Table<Mission>;
      locations: Table<Location>;
      tasks: Table<Task>;
    };
    Views: Record<never, never>;
    Functions: {
      get_group_members: {
        Args: { p_group_id: UUID };
        Returns: MemberRow[];
      };
    };
  };
};

let client: SupabaseClient<Database> | undefined;

function supabase(): SupabaseClient<Database> {
  if (typeof window === "undefined") throw new Error("Use Rally’s live data client in the browser.");
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Set the public Supabase URL and anon key.");
  client = createClient<Database>(url, key);
  return client;
}

function sessionValue(session: SupabaseSession | null): Session {
  if (!session?.user.email) throw new Error("Sign in to continue.");
  return {
    user: { id: session.user.id, email: session.user.email },
    access_token: session.access_token,
  };
}

function result<T>(response: { data: T | null; error: { message: string } | null }): T {
  if (response.error) throw new Error(response.error.message);
  if (response.data === null) throw new Error("Rally did not receive any data.");
  return response.data;
}

export async function getSession(): Promise<Session> {
  const { data, error } = await supabase().auth.getSession();
  if (error) throw new Error(error.message);
  return sessionValue(data.session);
}

export async function signIn(email: string, password: string): Promise<Session> {
  const { data, error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.message);
  return sessionValue(data.session);
}

export async function signUp(email: string, password: string): Promise<Session> {
  const { data, error } = await supabase().auth.signUp({ email: email.trim(), password });
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error("Check your email to finish signing up.");
  return sessionValue(data.session);
}

export async function getMyGroups(): Promise<Group[]> {
  return result(await supabase().from("groups").select("*").order("name"));
}

export async function getGroup(id: UUID): Promise<Group> {
  return result(await supabase().from("groups").select("*").eq("id", id).single());
}

type PublicMemberFields = Pick<GroupMember, "user_id" | "role" | "name" | "skills">;

type MemberRow = PublicMemberFields & {
  [K in keyof Omit<GroupMember, keyof PublicMemberFields>]: GroupMember[K] | null;
};

export async function getMembers(groupId: UUID): Promise<GroupMember[]> {
  const members = result(await supabase().rpc("get_group_members", { p_group_id: groupId }));
  // Keep the existing return shape. The database returns null for redacted fields.
  return members.map((member) => ({
    ...member,
    certs: member.certs ?? [],
    transport: member.transport ?? "none",
    lifting: member.lifting ?? "none",
    mobility: member.mobility ?? [],
    languages: member.languages ?? [],
    interests: member.interests ?? [],
    age_band: member.age_band ?? "minor",
    radius_km: member.radius_km ?? 0,
    notes: member.notes ?? "",
    availability: member.availability ?? "",
    created_at: member.created_at ?? "",
  }));
}

export async function getMissions(groupId: UUID): Promise<Mission[]> {
  return result(await supabase().from("missions").select("*").eq("group_id", groupId)
    .order("starts_at", { ascending: false }));
}

type MissionRow = Mission & {
  tasks: (Task & { assignments: Assignment[]; submissions: Submission[] })[];
  plan_versions: PlanVersion[];
  agent_log: AgentLog[];
};

export async function getMission(id: UUID): Promise<MissionDetails> {
  const { tasks: rows, plan_versions, agent_log, ...mission } = result(
    await supabase().from("missions").select("*,tasks(*,assignments(*),submissions(*)),plan_versions(*),agent_log(*)")
      .eq("id", id).single().overrideTypes<MissionRow, { merge: false }>(),
  );
  return {
    mission,
    tasks: rows.map(({ assignments: _assignments, submissions: _submissions, ...task }) => task),
    assignments: rows.flatMap(({ assignments }) => assignments),
    submissions: rows.flatMap(({ submissions }) => submissions),
    plan_versions,
    agent_log,
  };
}

export async function getMyTasks(missionId?: UUID): Promise<Task[]> {
  const { user } = await getSession();
  const query = supabase().from("tasks").select("*,assignments!inner(user_id,status)")
    .eq("assignments.user_id", user.id).neq("assignments.status", "declined");
  if (missionId !== undefined) query.eq("mission_id", missionId);
  const rows = result(await query.order("starts_at").overrideTypes<(Task & { assignments: unknown })[], { merge: false }>());
  return rows.map(({ assignments: _assignments, ...task }) => task);
}

export async function getLocations(missionId: UUID): Promise<Location[]> {
  return result(await supabase().from("locations").select("*").eq("mission_id", missionId));
}

type MissionListener = { missionId: UUID; notify: () => void };

const subscriptions = new Set<MissionListener>();
let broadcast: { userId: UUID; channel: RealtimeChannel } | undefined;
let stopAuthListener: (() => void) | undefined;
let desiredSession: SupabaseSession | null = null;
let channelUpdate = Promise.resolve();

function refreshBroadcast(session: SupabaseSession | null = null) {
  desiredSession = session;
  // Supabase reuses an existing topic until unsubscribe finishes.
  channelUpdate = channelUpdate.then(async () => {
    if (desiredSession?.user.id === broadcast?.userId) return;
    if (broadcast) {
      const { channel } = broadcast;
      broadcast = undefined;
      await supabase().removeChannel(channel);
    }
    const next = desiredSession;
    if (!next) return;

    const connection = supabase();
    // Bootstrap the channel with the current JWT. The SDK handles subsequent token refreshes.
    await connection.realtime.setAuth(next.access_token);
    if (next !== desiredSession) return;

    const userId = next.user.id;
    const channel = connection.channel(`rally:user:${userId}`, { config: { private: true } });
    broadcast = { channel, userId };
    channel
      .on("broadcast", { event: "mission_changed" }, ({ payload }) => {
        if (broadcast?.channel !== channel || broadcast.userId !== desiredSession?.user.id) return;
        for (const { missionId, notify } of subscriptions) {
          if (payload?.mission_id === missionId) queueMicrotask(notify);
        }
      })
      .subscribe((status) => {
        // Refetch after (re)joining so changes during a connection gap are visible.
        if (status !== "SUBSCRIBED" || broadcast?.channel !== channel || broadcast.userId !== desiredSession?.user.id) return;
        for (const { notify } of subscriptions) queueMicrotask(notify);
      });
  });
}

export function subscribeMission(missionId: UUID, onChange: () => void): () => void {
  const auth = supabase().auth;
  const listener = {
    missionId,
    notify: () => {
      if (subscriptions.has(listener)) onChange();
    },
  };
  subscriptions.add(listener);
  if (!stopAuthListener) {
    let deferred: ReturnType<typeof setTimeout> | undefined;
    const { data } = auth.onAuthStateChange((_event, session) => {
      // Supabase may still hold its auth lock in this callback.
      clearTimeout(deferred);
      deferred = setTimeout(() => refreshBroadcast(session), 0);
    });
    stopAuthListener = () => {
      clearTimeout(deferred);
      data.subscription.unsubscribe();
    };
  }
  return () => {
    subscriptions.delete(listener);
    if (subscriptions.size === 0) {
      stopAuthListener?.();
      stopAuthListener = undefined;
      refreshBroadcast();
    }
  };
}

export async function api<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE" = "POST",
  body?: object,
): Promise<T> {
  const { access_token } = await getSession();
  const headers = new Headers({ Authorization: `Bearer ${access_token}` });
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/${path}`, {
    method,
    headers,
    body: multipart ? body : JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string") {
      throw new Error(payload.error);
    }
    throw new Error(`Rally request failed (${response.status}).`);
  }
  if (payload === null) throw new Error("Rally did not receive a JSON response.");
  return payload as T;
}
