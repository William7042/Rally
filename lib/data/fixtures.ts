import type {
  AgentLog, Assignment, Group, Location, Membership, Mission, PlanVersion,
  Profile, Report, Submission, Task,
} from "../types";

const id = (sequence: number) =>
  `90000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
const created_at = "2026-12-05T13:00:00.000Z";
const starts_at = "2026-12-05T15:00:00.000Z";
const lat = 40.728;
const lng = -73.994;
export const DEMO_USER_ID = id(1);
export const DEMO_EMAIL = "ari@example.test";

const groups: Group[] = [
  { id: id(11), created_at, name: "Simulated · Maple Food Share", type: "food", join_code: "MAPLE1" },
  { id: id(12), created_at, name: "Simulated · River Cleanup", type: "cleanup", join_code: "RIVER1" },
];

const people: Pick<Profile, "name" | "skills" | "certs" | "transport" | "lifting" | "languages" | "age_band">[] = [
  { name: "Ari Chen", skills: ["Coordination"], certs: [], transport: "bike", lifting: "light", languages: ["English", "Mandarin"], age_band: "adult" },
  { name: "Sam Rivera", skills: ["Driving"], certs: ["First aid"], transport: "truck", lifting: "heavy", languages: ["English", "Spanish"], age_band: "adult" },
  { name: "Morgan Reed", skills: ["Inventory"], certs: [], transport: "none", lifting: "none", languages: ["English"], age_band: "adult" },
  { name: "Noor Ali", skills: ["Packing"], certs: ["Food handling"], transport: "car", lifting: "light", languages: ["English", "Arabic"], age_band: "adult" },
  { name: "Jules Park", skills: ["Photography"], certs: [], transport: "bike", lifting: "none", languages: ["English", "Korean"], age_band: "minor" },
  { name: "Eli Foster", skills: ["Sorting"], certs: [], transport: "none", lifting: "light", languages: ["English"], age_band: "adult" },
  { name: "Casey King", skills: ["Waste sorting"], certs: ["First aid"], transport: "car", lifting: "heavy", languages: ["English"], age_band: "adult" },
  { name: "Taylor Brooks", skills: ["Setup"], certs: [], transport: "none", lifting: "light", languages: ["English", "French"], age_band: "minor" },
];

const profiles = people.map<Profile>((person, index) => ({
  ...person,
  user_id: id(index + 1),
  created_at,
  mobility: index === 2 ? ["Seated tasks"] : [],
  interests: [index < 6 ? "Food share" : "Cleanup"],
  radius_km: [3, 12, 2, 8, 4, 2, 9, 1][index],
  notes: "Simulated volunteer profile.",
}));

const memberships = profiles.map<Membership>((profile, index) => ({
  user_id: profile.user_id,
  group_id: groups[index < 6 ? 0 : 1].id,
  role: index === 0 || index === 6 ? "organizer" : "member",
  availability: index % 2 ? "Weekends after 10 AM" : "Weekend mornings",
  created_at,
}));
memberships.push({ ...memberships[0], group_id: groups[1].id, role: "member" });

const mission: Mission = {
  id: id(21),
  group_id: groups[0].id,
  type: "food",
  goal: "Simulated · Pack 40 pantry boxes for neighborhood pickup",
  lat,
  lng,
  starts_at,
  ends_at: "2026-12-05T18:00:00.000Z",
  status: "active",
  summary: "Set up, pack, and inventory pantry boxes at the fictional Maple Community Hall.",
  why_time: "Saturday morning gives the team time to pack before the pickup window.",
  supplies: ["Boxes", "Labels", "Markers"],
  risks: ["Keep walkways clear"],
  created_at,
};

const taskTitles = [
  "Set up packing stations", "Collect boxed supplies", "Count shelf-stable items",
  "Pack pantry boxes", "Label finished boxes", "Tidy the packing area",
];
const taskSteps = [
  ["Set out tables", "Stage empty boxes"],
  ["Load supplies at the depot", "Bring supplies to the hall"],
  ["Count each item type", "Record counts on the inventory sheet"],
  ["Follow the packing list", "Close completed boxes"],
  ["Write the box count", "Apply pickup labels"],
  ["Sort waste", "Return tables and equipment"],
];

const tasks = taskTitles.map<Task>((title, index) => ({
  id: id(31 + index),
  mission_id: mission.id,
  title,
  steps: taskSteps[index],
  place: index === 1 ? "Simulated Maple Depot" : "Simulated Maple Community Hall",
  lat: lat + index * 0.0002,
  lng,
  starts_at,
  minutes: [20, 45, 20, 45, 15, 20][index],
  people_needed: index === 3 ? 3 : 1,
  req_transport: index === 1 ? "truck" : "none",
  req_lifting: index === 1 ? "heavy" : "none",
  req_certs: [],
  proof_needed: index < 2,
  status: index === 0 ? "submitted" : index < 4 ? "assigned" : "open",
  created_at,
}));

const assignments = tasks.slice(0, 4).map<Assignment>((task, index) => ({
  task_id: task.id,
  user_id: profiles[index].user_id,
  status: index === 0 ? "accepted" : "offered",
  reason: `Simulated · Matches ${profiles[index].skills[0].toLowerCase()} experience.`,
  created_at,
}));

const plan: PlanVersion = {
  id: id(41),
  mission_id: mission.id,
  status: "pending",
  created_at,
  changes: {
    summary: mission.summary,
    why_time: mission.why_time,
    supplies: mission.supplies,
    risks: mission.risks,
    changes: tasks.map((task) => ({
      op: "add",
      task: {
        title: task.title, steps: task.steps, place: task.place, lat: task.lat, lng: task.lng,
        starts_at: task.starts_at, minutes: task.minutes, people_needed: task.people_needed,
        proof_needed: task.proof_needed,
        requires: { transport: task.req_transport, lifting: task.req_lifting, certs: task.req_certs },
        assignees: assignments.filter(({ task_id }) => task_id === task.id)
          .map(({ user_id, reason }) => ({ user_id, reason })),
      },
    })),
  },
};

const submissions: Submission[] = [{
  id: id(51), task_id: tasks[0].id, user_id: DEMO_USER_ID, created_at,
  photo_path: "simulated/packing-station.jpg", note: "Simulated · Packing stations are ready.",
  ai_verdict: "ok", ai_note: "Simulated · The staged supplies are visible.", decision: null,
}];

const locations = profiles.slice(1, 5).map<Location>((profile, index) => ({
  user_id: profile.user_id,
  mission_id: mission.id,
  lat: lat + index * 0.0008,
  lng: lng - index * 0.0005,
  accuracy_m: 12 + index * 3,
  updated_at: "2026-12-05T15:05:00.000Z",
  created_at,
}));

export const demo = {
  simulated: true,
  groups, profiles, memberships, missions: [mission], tasks, assignments, submissions,
  plan_versions: [plan], locations, reports: [] as Report[],
  agent_log: [{
    id: id(61), mission_id: mission.id, tool: "plan", created_at,
    summary: "Simulated · Drafted a pantry-box plan for organizer review.",
  }] satisfies AgentLog[],
};
