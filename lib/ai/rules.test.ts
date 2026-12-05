import { test } from "node:test";
import assert from "node:assert/strict";
import {
  freshLocations, hardFailures, km, parseAvailability, rankCandidates, score, teamFailures,
  type Member, type RuleContext, type TaskShape,
} from "./rules";

const mission = { lat: 40.728, lng: -73.994 };
const base: Member = {
  user_id: "u-base", name: "Base", role: "member", skills: [], certs: [], transport: "none",
  lifting: "light", mobility: [], languages: ["English"], interests: [], age_band: "adult",
  radius_km: 10, notes: "", availability: "",
};
const m = (over: Partial<Member>): Member => ({ ...base, ...over });
const task: TaskShape = {
  title: "Pick up bread", steps: ["Load crates", "Drive to shelter"], lat: 40.73, lng: -73.99,
  starts_at: "2026-12-05T21:00:00Z", minutes: 30, people_needed: 1,
  req_transport: "car", req_lifting: "light", req_certs: [],
};
const ctx = (over: Partial<RuleContext> = {}): RuleContext => ({
  mission, busy: new Map(), load: new Map(), locations: new Map(), ...over,
});

test("availability: blank is always, JSON windows are checked, text is rejected", () => {
  assert.equal(parseAvailability(""), "always");
  assert.equal(parseAvailability("Weekend mornings"), null);
  const windows = JSON.stringify([{ starts_at: "2026-12-05T20:00:00Z", ends_at: "2026-12-05T22:00:00Z" }]);
  assert.deepEqual(hardFailures(m({ transport: "car", availability: windows }), task, ctx()), []);
  const early = JSON.stringify([{ starts_at: "2026-12-05T14:00:00Z", ends_at: "2026-12-05T16:00:00Z" }]);
  assert.deepEqual(hardFailures(m({ transport: "car", availability: early }), task, ctx()), ["not available then"]);
  assert.match(hardFailures(m({ transport: "car", availability: "Sat 9-1" }), task, ctx())[0], /time windows/);
});

test("transport, lifting and certs are ranked requirements", () => {
  assert.deepEqual(hardFailures(m({ transport: "truck" }), task, ctx()), []);
  assert.deepEqual(hardFailures(m({ transport: "bike" }), task, ctx()), ["needs car"]);
  assert.deepEqual(hardFailures(m({ transport: "car", lifting: "none" }), task, ctx()), ["needs light lifting"]);
  const food = { ...task, req_certs: ["Food handling"] };
  assert.deepEqual(hardFailures(m({ transport: "car" }), food, ctx()), ["missing Food handling"]);
  assert.deepEqual(hardFailures(m({ transport: "car", certs: ["Food handling"] }), food, ctx()), []);
});

test("radius is measured from the mission point, like the database", () => {
  const far = { ...task, lat: 40.9, lng: -73.99 };
  assert.ok(km(mission, far) > 10);
  assert.deepEqual(hardFailures(m({ transport: "car" }), far, ctx()), ["outside travel radius"]);
});

test("mobility needs", () => {
  const seated = m({ transport: "car", mobility: ["Seated tasks"] });
  assert.ok(hardFailures(seated, task, ctx()).includes("needs a seated task"));
  const desk = { ...task, req_transport: "none" as const, req_lifting: "none" as const };
  assert.deepEqual(hardFailures(seated, desk, ctx()), []);
  const stairs = { ...desk, steps: ["Carry boxes up the stairs"] };
  assert.deepEqual(hardFailures(m({ mobility: ["No stairs"] }), stairs, ctx()), ["task involves stairs"]);
  const heavy = { ...desk, req_lifting: "heavy" as const };
  assert.ok(hardFailures(m({ lifting: "heavy", mobility: ["No stairs"] }), heavy, ctx())
    .includes("mobility needs rule out heavy lifting"));
});

test("minors: no driving, no solo tasks, and an adult on the team", () => {
  const teen = m({ user_id: "teen", name: "Teen", transport: "car", age_band: "minor" });
  assert.deepEqual(hardFailures(teen, task, ctx()), ["under 18: no driving tasks", "under 18: no solo tasks"]);
  const team = { ...task, req_transport: "none" as const, people_needed: 2 };
  assert.deepEqual(hardFailures(teen, team, ctx()), []);
  assert.equal(teamFailures(team, [teen]).length, 1);
  assert.deepEqual(teamFailures(team, [teen, m({})]), []);
});

test("double-booking ignores the task being re-checked", () => {
  const busy = new Map([["u-base", [{ start: Date.parse("2026-12-05T21:15:00Z"), end: Date.parse("2026-12-05T21:45:00Z"), task_id: "t1" }]]]);
  assert.deepEqual(hardFailures(m({ transport: "car" }), task, ctx({ busy })), ["double-booked"]);
  assert.deepEqual(hardFailures(m({ transport: "car" }), task, ctx({ busy, ignoreTaskId: "t1" })), []);
  const after = new Map([["u-base", [{ start: Date.parse("2026-12-05T21:30:00Z"), end: Date.parse("2026-12-05T22:00:00Z") }]]]);
  assert.deepEqual(hardFailures(m({ transport: "car" }), task, ctx({ busy: after })), []);
});

test("score weights: skills 40, distance 25, workload 20, interests and languages 15", () => {
  const perfect = score(m({ skills: ["Driving"], interests: ["bread"], transport: "car" }),
    { ...task, steps: ["Driving to shelter"] },
    ctx({ locations: new Map([["u-base", { lat: task.lat, lng: task.lng }]]) }));
  // skills 1, distance 1, workload 1, interests 1 + language neutral 0.5 → 40+25+20+11.25
  assert.equal(perfect.score, 96);
  const none = score(m({ transport: "car" }), task, ctx({ load: new Map([["u-base", 3]]) }));
  // no skills, unknown distance 0.5, workload 1/4, interests 0 + language 0.5
  assert.equal(none.score, Math.round(12.5 + 5 + 3.75));
  assert.match(none.why, /3 tasks already/);
});

test("fresh shared location beats no location, and stale locations are dropped", () => {
  const now = Date.parse("2026-12-05T21:00:00Z");
  const rows = [
    { user_id: "near", lat: 40.7301, lng: -73.9901, updated_at: "2026-12-05T20:59:30Z" },
    { user_id: "stale", lat: 40.7301, lng: -73.9901, updated_at: "2026-12-05T20:50:00Z" },
  ];
  const locations = freshLocations(rows, now);
  assert.deepEqual([...locations.keys()], ["near"]);
  const ranked = rankCandidates(
    [m({ user_id: "stale", name: "Stale", transport: "car" }), m({ user_id: "near", name: "Near", transport: "car" })],
    task, ctx({ locations }),
  );
  assert.deepEqual(ranked.map((c) => c.user_id), ["near", "stale"]);
  assert.equal(ranked[1].distance_km, null);
});

test("rankCandidates drops everyone who fails a hard rule", () => {
  const ranked = rankCandidates([m({ user_id: "a", transport: "bike" }), m({ user_id: "b", transport: "car" })], task, ctx());
  assert.deepEqual(ranked.map((c) => c.user_id), ["b"]);
});

test("shift limits: 4 hours a day, and a 15-minute break after 3 hours in a row", () => {
  const at = (h: number, m = 0) => Date.parse(`2026-12-05T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
  const t = (h: number, minutes: number, m = 0): TaskShape => ({ ...task, req_transport: "none", starts_at: new Date(at(h, m)).toISOString(), minutes });
  const busy = (...ranges: [number, number][]) => new Map([["u-base", ranges.map(([s, e]) => ({ start: at(s), end: at(e) }))]]);
  // 3 h already today + 1 h more = 4 h: allowed. + 1.5 h: over the limit.
  assert.deepEqual(hardFailures(m({}), t(16, 60), ctx({ busy: busy([10, 13]) })), []);
  assert.deepEqual(hardFailures(m({}), t(16, 90), ctx({ busy: busy([10, 13]) })), ["would pass the 4-hour shift limit"]);
  // Back to back: 2.5 h then 1 h starting 5 min later = 3.5 h with no break.
  assert.deepEqual(hardFailures(m({}), t(12, 60, 35), ctx({ busy: new Map([["u-base", [{ start: at(10), end: at(12, 30) }]]]) })),
    ["needs a 15-minute break after 3 hours"]);
  // The same with a 20-minute gap is fine.
  assert.deepEqual(hardFailures(m({}), t(12, 60, 50), ctx({ busy: new Map([["u-base", [{ start: at(10), end: at(12, 30) }]]]) })), []);
  // Limits are configurable.
  process.env.RALLY_MAX_SHIFT_HOURS = "8";
  assert.deepEqual(hardFailures(m({}), t(16, 90), ctx({ busy: busy([10, 13]) })), []);
  delete process.env.RALLY_MAX_SHIFT_HOURS;
});

test("double-booking counts draft slots that have no task id yet", () => {
  const draftSlot = new Map([["u-base", [{ start: Date.parse("2026-12-05T21:00:00Z"), end: Date.parse("2026-12-05T21:30:00Z") }]]]);
  assert.deepEqual(hardFailures(m({ transport: "car" }), task, ctx({ busy: draftSlot })), ["double-booked"]);
});
