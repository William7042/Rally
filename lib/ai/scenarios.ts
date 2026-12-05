// Simulated data for mock mode and tests. Every name is labeled "Simulated".
// Times are relative to now so a mock demo always has a mission in the future.
import type { Mission, UUID } from "../types";
import { demo } from "../data/fixtures";
import type { Member } from "./rules";
import type { MockState } from "./store";

const id = (n: number) => `9a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const SCENARIO = {
  breadGroup: id(1),
  beachGroup: id(2),
  breadMission: id(11),
  beachMission: id(12),
  reliefGroup: id(3),
  reliefMission: id(13),
} as const;

const hour = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();
const window = (start: number, end: number) => JSON.stringify([{ starts_at: iso(start), ends_at: iso(end) }]);

type Seed = Partial<Member> & Pick<Member, "name">;

function members(prefix: number, seeds: Seed[], availability: string): Member[] {
  return seeds.map((s, i) => ({
    user_id: id(prefix + i),
    role: i === 0 ? "organizer" : "member",
    skills: [], certs: [], transport: "none", lifting: "light", mobility: [], languages: ["English"],
    interests: [], age_band: "adult", radius_km: 10, notes: "", availability,
    ...s,
    name: `Simulated · ${s.name}`,
  }));
}

export function buildScenarios(now = Date.now()): MockState {
  const nextHour = Math.ceil(now / hour) * hour;
  const breadStart = nextHour + hour;
  const breadEnd = breadStart + 3 * hour;
  const beachStart = nextHour + 18 * hour;
  const beachEnd = beachStart + 3 * hour;

  // Lower East Side bakery → shelter run (all simulated people).
  const bread = members(100, [
    { name: "Dana Ortiz (organizer)", skills: ["Coordination"], transport: "car" },
    { name: "Sam Rivera", skills: ["Driving", "Delivery"], transport: "truck", lifting: "heavy", languages: ["English", "Spanish"] },
    { name: "Noor Ali", skills: ["Packing", "Driving"], certs: ["Food handling"], transport: "car", languages: ["English", "Arabic"], interests: ["Cooking"] },
    { name: "Morgan Reed", skills: ["Inventory"], transport: "none", lifting: "none", mobility: ["Seated tasks"] },
    { name: "Jules Park", skills: ["Photography"], transport: "bike", lifting: "none", age_band: "minor", notes: "Nervous around dogs" },
    { name: "Eli Foster", skills: ["Sorting", "Packing"], lifting: "heavy", interests: ["Food share"] },
    { name: "Priya Shah", skills: ["Driving"], transport: "car", certs: ["Food handling"], radius_km: 6 },
    { name: "Leo Grant", skills: ["Cooking"], certs: ["Food handling"], transport: "bike", languages: ["English", "French"] },
  ], window(breadStart - hour, breadEnd + hour));

  // Rockaway Beach cleanup with 18 simulated members, mixed abilities.
  const roles = ["Waste sorting", "First aid", "Photography", "Setup", "Lifting", "Coordination"];
  const beach = members(200, Array.from({ length: 18 }, (_, i): Seed => ({
    name: `Beach volunteer ${i + 1}`,
    skills: [roles[i % roles.length]],
    certs: i % 6 === 1 ? ["First aid"] : [],
    transport: i % 5 === 0 ? "car" : i % 3 === 0 ? "bike" : "none",
    lifting: i % 4 === 0 ? "heavy" : i % 7 === 3 ? "none" : "light",
    age_band: i === 9 || i === 15 ? "minor" : "adult",
    interests: i % 2 ? ["Marine life"] : ["Outdoors"],
    languages: i % 4 === 2 ? ["English", "Spanish"] : ["English"],
    radius_km: 25,
  })), window(beachStart - hour, beachEnd));
  beach[0].name = "Simulated · Casey King (organizer)";

  // Red Hook flood-relief supply hub (simulated people; the hub is a staging site, not a flood zone).
  const reliefStart = nextHour + 2 * hour;
  const reliefEnd = reliefStart + 4 * hour;
  const relief = members(300, [
    { name: "Rosa Diaz (organizer)", skills: ["Coordination"], transport: "car", languages: ["English", "Spanish"] },
    { name: "Malik Johnson", skills: ["Driving", "Logistics"], transport: "truck", lifting: "heavy" },
    { name: "Ana Torres", skills: ["Driving"], transport: "car", languages: ["English", "Spanish"] },
    { name: "Wei Zhang", skills: ["Inventory", "Sorting"], languages: ["English", "Mandarin"] },
    { name: "Grace Kim", skills: ["First aid"], certs: ["First aid"], lifting: "light" },
    { name: "Omar Haddad", skills: ["Lifting", "Setup"], lifting: "heavy", languages: ["English", "Arabic"] },
    { name: "Bea Lopez", skills: ["Check-in"], lifting: "none", mobility: ["Seated tasks"], languages: ["English", "Spanish"] },
    { name: "Theo Grant", skills: ["Sorting"], age_band: "minor", lifting: "light" },
    { name: "Priya Nair", skills: ["Packing", "Sorting"], transport: "bike" },
    { name: "Sam Okafor", skills: ["Driving", "Delivery"], transport: "car", lifting: "heavy" },
  ], window(reliefStart - hour, reliefEnd));

  const mission = (missionId: UUID, groupId: UUID, over: Partial<Mission>): Mission => ({
    id: missionId, group_id: groupId, type: "custom", goal: "", lat: 0, lng: 0, starts_at: "", ends_at: "",
    status: "draft", summary: "", why_time: "", supplies: [], risks: [], created_at: iso(now), ...over,
  });

  const fixtureMembers = new Map<UUID, Member[]>();
  for (const m of demo.memberships) {
    const p = demo.profiles.find((x) => x.user_id === m.user_id)!;
    const list = fixtureMembers.get(m.group_id) ?? [];
    // Fixture availability is free text; the database needs time windows, so mock mode treats it as always free.
    list.push({ ...p, role: m.role, availability: "" });
    fixtureMembers.set(m.group_id, list);
  }

  return {
    missions: [
      mission(SCENARIO.breadMission, SCENARIO.breadGroup, {
        type: "food", goal: "Move today's surplus bread to the shelter by 6",
        lat: 40.7205, lng: -73.9876, starts_at: iso(breadStart), ends_at: iso(breadEnd),
      }),
      mission(SCENARIO.beachMission, SCENARIO.beachGroup, {
        type: "cleanup", goal: "Clean the beach with 15 people",
        lat: 40.5834, lng: -73.8159, starts_at: iso(beachStart), ends_at: iso(beachEnd),
      }),
      mission(SCENARIO.reliefMission, SCENARIO.reliefGroup, {
        type: "relief",
        goal: "Run a supply hub at the Red Hook community center after the flood and deliver supply kits to partner sites",
        lat: 40.6763, lng: -74.0106, starts_at: iso(reliefStart), ends_at: iso(reliefEnd),
      }),
      ...structuredClone(demo.missions),
    ],
    members: new Map([[SCENARIO.breadGroup, bread], [SCENARIO.beachGroup, beach], [SCENARIO.reliefGroup, relief], ...fixtureMembers]),
    tasks: structuredClone(demo.tasks),
    assignments: structuredClone(demo.assignments),
    reports: [],
    locations: structuredClone(demo.locations),
    submissions: structuredClone(demo.submissions),
    plan_versions: structuredClone(demo.plan_versions),
    agent_log: [],
  };
}

export const WALK_UP_NOTE = "Walk-up volunteer: joined today by QR; training and certifications not verified.";

/** Simulated walk-up volunteers for the surge demo: willing, mostly untrained, few vehicles. */
export function walkUps(count: number, window: { starts_at: string; ends_at: string }, seed = Date.now()): Member[] {
  const skills = ["Sorting", "Packing", "Lifting", "Setup", "Greeting", "Cleaning"];
  const languages = [["English"], ["English", "Spanish"], ["English"], ["English", "Mandarin"], ["English"], ["English", "Arabic"]];
  return Array.from({ length: count }, (_, i): Member => ({
    user_id: crypto.randomUUID(),
    name: `Simulated · Walk-up ${String(seed).slice(-3)}-${i + 1}`,
    role: "member",
    skills: [skills[i % skills.length]],
    certs: [],
    transport: i % 9 === 4 ? "car" : "none",
    lifting: i % 4 === 0 ? "heavy" : i % 5 === 3 ? "none" : "light",
    mobility: i % 10 === 7 ? ["Seated tasks"] : [],
    languages: languages[i % languages.length],
    interests: [],
    age_band: i % 8 === 5 ? "minor" : "adult",
    radius_km: 5,
    notes: WALK_UP_NOTE,
    availability: JSON.stringify([window]),
  }));
}
