import { createClient } from "@supabase/supabase-js";

const mode = process.argv[2];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.RALLY_DEMO_PASSWORD;
if (!url || !key || !["seed", "reset"].includes(mode)) {
  throw new Error("Supply NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and seed or reset.");
}
if (mode === "seed" && (!password || password.length < 12)) {
  throw new Error("Set RALLY_DEMO_PASSWORD to at least 12 characters.");
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const marker = "rally-step-1-demo";
const id = (n) => `90000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const group = { id: id(101), name: "Simulated · Maple Food Share", type: "food", join_code: "RALLY-DEMO" };
const accounts = [
  { email: "rally-demo-organizer@example.com", name: "Simulated · Ari", role: "organizer" },
  { email: "rally-demo-member@example.com", name: "Simulated · Sam", role: "member" },
  { email: "rally-demo-outsider@example.com", name: "Simulated · Casey" },
];

async function checked(operation) {
  const { data, error } = await operation;
  if (error) throw new Error(error.message);
  return data;
}

async function demoUsers() {
  const users = new Map();
  for (let page = 1; ; page++) {
    const data = await checked(db.auth.admin.listUsers({ page, perPage: 100 }));
    for (const user of data.users) {
      if (accounts.some((account) => account.email === user.email)) {
        if (user.app_metadata.rally_demo !== marker) {
          throw new Error(`Reserved demo email already belongs to another account: ${user.email}`);
        }
        users.set(user.email, user);
      }
    }
    if (data.users.length < 100) return users;
  }
}

const users = await demoUsers();
const existing = await checked(db.from("groups").select("name,join_code").eq("id", group.id).maybeSingle());
if (existing && (existing.name !== group.name || existing.join_code !== group.join_code)) {
  throw new Error("Reserved demo group ID already belongs to another group.");
}

if (mode === "reset") {
  if (existing) {
    const missions = await checked(db.from("missions").select("id").eq("group_id", group.id));
    for (const mission of missions) {
      const submissions = await checked(db.from("submissions").select("photo_path,tasks!inner(mission_id)")
        .eq("tasks.mission_id", mission.id));
      const paths = submissions.map(({ photo_path }) => photo_path);
      for (let index = 0; index < paths.length; index += 100) {
        await checked(db.storage.from("submission-photos").remove(paths.slice(index, index + 100)));
      }
    }
    await checked(db.from("groups").delete().eq("id", group.id));
  }
  for (const user of users.values()) await checked(db.auth.admin.deleteUser(user.id));
  console.log("Removed the simulated Rally demo group and accounts.");
} else {
  await checked(db.from("groups").upsert(group, { ignoreDuplicates: true }));
  for (const account of accounts) {
    const { email, name, role } = account;
    const existingUser = users.get(email);
    const { user } = await checked(existingUser
      ? db.auth.admin.updateUserById(existingUser.id, { password, email_confirm: true })
      : db.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { rally_demo: marker } }));
    await checked(db.from("profiles").upsert({
      user_id: user.id, name, skills: ["Packing"], age_band: "adult", radius_km: 10,
    }));
    if (role) {
      await checked(db.from("memberships").upsert({ group_id: group.id, user_id: user.id, role }));
    }
  }

  const starts = new Date(Date.now() - 60_000);
  const ends = new Date(Date.now() + 4 * 60 * 60_000);
  await checked(db.from("missions").upsert({
    id: id(102), group_id: group.id, type: "food", status: "active",
    goal: "Simulated · Pack pantry boxes", lat: 40.728, lng: -73.994,
    starts_at: starts.toISOString(), ends_at: ends.toISOString(),
  }, { ignoreDuplicates: true }));
  const mission = await checked(db.from("missions").select("starts_at,ends_at").eq("id", id(102)).single());
  if (new Date(mission.ends_at) <= new Date()) {
    throw new Error("The simulated mission has ended. Run the reset script, then seed again.");
  }
  await checked(db.from("tasks").upsert({
    id: id(103), mission_id: id(102), title: "Simulated · Pack the first box",
    place: "Simulated Maple Hall", lat: 40.728, lng: -73.994,
    starts_at: mission.starts_at, minutes: 20, people_needed: 2, proof_needed: true,
    req_transport: "none", req_lifting: "none",
  }, { ignoreDuplicates: true }));
  console.log(`Simulated group code: ${group.join_code}`);
  for (const { email } of accounts) console.log(email);
}
