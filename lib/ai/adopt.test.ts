// The UI mock store and the AI mock store are separate. Adopting a mission must
// make the planner use that mission's goal and pin, including when no model key is set.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Mission } from "../types";
import { adoptMissions } from "./adopt";
import { runPlanner } from "./planner";
import type { Member } from "./rules";
import { MockStore } from "./store";

test("an adopted mission is planned from its own goal and pin", async () => {
  const previous = process.env.OPENAI_API_KEY;
  const realFetch = globalThis.fetch;
  delete process.env.OPENAI_API_KEY;
  globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
  try {
    const store = new MockStore();
    const start = new Date(Date.now() + 3_600_000).toISOString();
    const end = new Date(Date.now() + 4 * 3_600_000).toISOString();
    const mission: Mission = {
      id: "90000000-0000-4000-8000-000000000099",
      group_id: "90000000-0000-4000-8000-000000000098",
      type: "food",
      goal: "Move the Saturday bread to the shelter before six",
      lat: 41.11,
      lng: -72.22,
      starts_at: start,
      ends_at: end,
      status: "draft",
      summary: "",
      why_time: "",
      supplies: [],
      risks: [],
      created_at: new Date().toISOString(),
    };
    const member: Member = {
      user_id: "90000000-0000-4000-8000-000000000097",
      name: "Simulated · Dana",
      role: "organizer",
      skills: ["Coordination"],
      certs: [],
      transport: "car",
      lifting: "light",
      mobility: [],
      languages: ["English"],
      interests: [],
      age_band: "adult",
      radius_km: 30,
      notes: "",
      availability: "",
    };
    adoptMissions(store, [{
      mission,
      members: [member],
      tasks: [],
      assignments: [],
      reports: [],
      locations: [],
      submissions: [],
    }]);

    const result = await runPlanner(mission.id, store);
    const plan = store.state.plan_versions.find((item) => item.id === result.plan_version_id);
    assert.ok(plan);
    assert.match(plan.changes.summary, /FALLBACK/);
    assert.equal(result.fallback, true);
    const add = plan.changes.changes[0];
    assert.equal(add?.op, "add");
    if (add?.op === "add") {
      assert.equal(add.task.lat, 41.11);
      assert.equal(add.task.lng, -72.22);
      assert.equal(add.task.title, "Check and pack the food");
    }
    assert.ok(store.state.agent_log.some((entry) => entry.summary.includes("Saturday bread")));
  } finally {
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});
