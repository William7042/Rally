import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const api = process.env.RALLY_TEST_URL ?? "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anon || !service) throw new Error("Configure the local Supabase URL, anon key, and service role key.");

const admin = createClient(url, service);
const clients = [];
const run = crypto.randomUUID();
let groupId;
let photoPath;

function checked({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

async function account(label) {
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { session, user } = checked(await client.auth.signUp({
    email: `rally-${label}-${run}@example.com`,
    password: crypto.randomUUID(),
  }));
  clients.push({ client, user });
  assert(session, "Disable email confirmation in the development project.");
  return { client, user, token: session.access_token };
}

async function request(actor, path, body, method = "POST", expected = 200) {
  const headers = { Authorization: `Bearer ${actor.token}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${api}/api/${path}`, { method, body: JSON.stringify(body), headers });
  const payload = await res.json();
  assert.equal(res.status, expected, `${method} ${path}: ${JSON.stringify(payload)}`);
  return payload;
}

try {
  const owner = await account("owner");
  const member = await account("member");
  const outsider = await account("outsider");
  const { group } = await request(owner, "groups", { name: `Simulated · Smoke ${run}`, type: "cleanup" });
  groupId = group.id;
  assert.equal((await request(member, "groups/join", { code: group.join_code })).group.id, group.id);

  const location = { lat: 40.7, lng: -74 };
  const startsAt = new Date(Date.now() - 60_000).toISOString();
  const endsAt = new Date(Date.now() + 3_600_000).toISOString();
  const { mission } = await request(owner, "missions", {
    group_id: group.id, type: group.type, goal: "Simulated · Smoke test",
    ...location, starts_at: startsAt, ends_at: endsAt,
  });
  assert.equal(checked(await member.client.from("missions").select("id").eq("id", mission.id)).length, 1);
  assert.deepEqual(checked(await outsider.client.from("missions").select("*").eq("id", mission.id)), []);

  const task = {
    title: "Simulated · Sort bags", steps: [], place: "Simulated hall", ...location,
    starts_at: startsAt, minutes: 20, people_needed: 2, proof_needed: true,
    requires: { transport: "none", lifting: "none", certs: [] },
    assignees: [],
  };
  const plan = checked(await admin.from("plan_versions").insert({
    mission_id: mission.id,
    changes: { summary: "Simulated", why_time: "Smoke test", supplies: [], risks: [], changes: [{ op: "add", task }] },
  }).select().single());

  let notify;
  const changed = new Promise((resolve) => { notify = resolve; });
  await member.client.realtime.setAuth(member.token);
  const channel = member.client.channel(`rally:user:${member.user.id}`, { config: { private: true } })
    .on("broadcast", { event: "mission_changed" }, ({ payload }) => {
      if (payload.mission_id === mission.id) notify();
    });
  await new Promise((resolve, reject) => {
    channel.subscribe((status, error) => {
      if (status === "SUBSCRIBED") resolve();
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(error ?? new Error(status));
    });
  });
  await request(owner, `plans/${plan.id}/approve`, { approve: true });
  const deadline = AbortSignal.timeout(8000);
  await Promise.race([changed, new Promise((_, reject) => {
    deadline.addEventListener("abort", () => reject(new Error("No live mission update arrived.")), { once: true });
  })]);
  const rows = checked(await member.client.from("tasks").select("id,title").eq("mission_id", mission.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, task.title);

  await request(member, `tasks/${rows[0].id}/respond`, { action: "join" });
  const share = { mission_id: mission.id, ...location, accuracy_m: 12 };
  await request(member, "location", share);
  assert.equal(checked(await owner.client.from("locations").select("*").eq("mission_id", mission.id)).length, 1);
  assert.deepEqual(checked(await outsider.client.from("locations").select("*").eq("mission_id", mission.id)), []);
  await request(outsider, "location", share, "POST", 403);
  await request(member, `location?mission_id=${mission.id}`, undefined, "DELETE");
  assert.deepEqual(checked(await owner.client.from("locations").select("*").eq("mission_id", mission.id)), []);
  const form = new FormData();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7x0AAAAASUVORK5CYII=", "base64");
  form.set("photo", new File([png], "smoke.png", { type: "image/png" }));
  form.set("note", "Simulated proof");
  const proof = await fetch(`${api}/api/tasks/${rows[0].id}/submit`, {
    method: "POST", headers: { Authorization: `Bearer ${member.token}` }, body: form,
  });
  const uploaded = await proof.json();
  assert.equal(proof.status, 200, JSON.stringify(uploaded));
  const { submission } = uploaded;
  photoPath = submission.photo_path;
  const outsiderProof = await outsider.client.storage.from("submission-photos").download(photoPath);
  assert(outsiderProof.error, "Outsiders must not be able to download proof.");
  checked(await owner.client.storage.from("submission-photos").download(photoPath));
  await request(owner, `submissions/${submission.id}/review`, { decision: "approve" });
  const verified = checked(await member.client.from("tasks").select("status").eq("id", rows[0].id).single());
  assert.equal(verified.status, "verified");
  console.log("Passed signup, group join, plan approval, private Realtime, task join, location isolation, and proof review.");
} finally {
  await Promise.all(clients.map(({ client }) => client.removeAllChannels()));
  if (photoPath) checked(await admin.storage.from("submission-photos").remove([photoPath]));
  if (groupId) checked(await admin.from("groups").delete().eq("id", groupId));
  await Promise.all(clients.filter(({ user }) => user).map(async ({ user }) => {
    checked(await admin.auth.admin.deleteUser(user.id));
  }));
}
