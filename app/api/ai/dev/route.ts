// Mock-mode test tool for the AI layer. Lets you approve a plan, make someone drop
// out, read the mission, warm the map data, or reset, without the database or UI.
// It refuses to run unless NEXT_PUBLIC_MOCK=1.
import { z } from "zod";
import { aiRoute, body, isMock } from "@/lib/ai/http";
import { gatherFacts } from "@/lib/ai/planner";
import { savedCount } from "@/lib/ai/saved";
import { SCENARIO, walkUps } from "@/lib/ai/scenarios";
import { runReplan } from "@/lib/ai/replan";
import { AiError, MockStore, mockStore } from "@/lib/ai/store";

const schema = z.object({
  action: z.enum(["state", "approve", "dropout", "warm", "reset", "alert", "surge"]),
  count: z.number().int().min(1).max(60).default(20),
  mission_id: z.uuid().default(SCENARIO.breadMission),
  plan_version_id: z.uuid().optional(),
  user_id: z.uuid().optional(),
});

export const maxDuration = 60;

export const POST = aiRoute(async (request) => {
  if (!isMock()) throw new AiError(404, "Not found.");
  const input = await body(request, schema);
  const store = mockStore();
  const s = store.state;
  const name = (id: string) => [...s.members.values()].flat().find((m) => m.user_id === id)?.name ?? id;

  switch (input.action) {
    case "reset": {
      (globalThis as unknown as { __rallyMockStore?: MockStore }).__rallyMockStore = new MockStore();
      return { ok: true, message: "Mock data reset." };
    }
    case "approve": {
      const plan = input.plan_version_id
        ? s.plan_versions.find((p) => p.id === input.plan_version_id)
        : s.plan_versions.filter((p) => p.mission_id === input.mission_id && p.status === "pending").at(-1);
      if (!plan) throw new AiError(404, "No pending plan for that mission. Run the planner first.");
      store.applyPlan(plan.id);
      return { ok: true, approved: plan.id, message: `Approved: ${plan.changes.changes.length} change(s) applied.` };
    }
    case "dropout": {
      // Default: the first driver on a live driving task says "Can't do it".
      const tasks = s.tasks.filter((t) => t.mission_id === input.mission_id && !["verified", "cancelled"].includes(t.status));
      const live = s.assignments.filter((a) => a.status !== "declined" && tasks.some((t) => t.id === a.task_id));
      const pick = input.user_id
        ? live.find((a) => a.user_id === input.user_id)
        : live.find((a) => ["car", "truck"].includes(tasks.find((t) => t.id === a.task_id)!.req_transport)) ?? live[0];
      if (!pick) throw new AiError(404, "No one is assigned yet. Approve a plan first.");
      pick.status = "declined";
      const task = tasks.find((t) => t.id === pick.task_id)!;
      return { ok: true, message: `${name(pick.user_id)} tapped "Can't do it" on "${task.title}". Now run the replanner.`, task_id: task.id, user_id: pick.user_id };
    }
    case "alert": {
      // A drill, clearly labeled: the replanner treats it as a hazard but must keep the word "Simulated".
      const reason = "SIMULATED flood warning (drill, not a real alert): coastal flooding expected within 2 blocks of the Red Hook waterfront for the next 3 hours. "
        + "The supply hub at the community center is outside the warned area and stays open. Move any work or delivery routes along the waterfront; keep volunteers away from the water.";
      const result = await runReplan(input.mission_id, reason, store);
      return { ok: true, message: "Sent a SIMULATED flood warning to the replanner. Approve the result to apply it.", ...result };
    }
    case "surge": {
      // Simulated walk-ups join the mission's group by QR, then the replanner absorbs them.
      const mission = s.missions.find((m) => m.id === input.mission_id);
      if (!mission) throw new AiError(404, "Mission not found.");
      const added = walkUps(input.count, { starts_at: mission.starts_at, ends_at: mission.ends_at });
      s.members.set(mission.group_id, [...(s.members.get(mission.group_id) ?? []), ...added]);
      const reason = `SURGE: ${added.length} walk-up volunteers just joined by QR (simulated; training not verified). Put them to work safely.`;
      const result = await runReplan(input.mission_id, reason, store);
      return { ok: true, message: `${added.length} simulated walk-ups joined. The replanner proposed changes; approve to apply.`, ...result };
    }
    case "warm": {
      const ctx = await store.missionContext(input.mission_id);
      const facts = await gatherFacts(ctx, store);
      return { ok: true, saved_lookups: savedCount(), checked: Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, "data" in v ? "ok" : v.result])), log: s.agent_log.filter((l) => l.mission_id === input.mission_id).slice(-Object.keys(facts).length).map((l) => `${l.tool}: ${l.summary}`) };
    }
    case "state": {
      const tasks = s.tasks.filter((t) => t.mission_id === input.mission_id);
      return {
        mission: s.missions.find((m) => m.id === input.mission_id),
        tasks: tasks.map((t) => ({
          title: t.title, status: t.status, starts_at: t.starts_at, needs: t.req_transport,
          people: s.assignments.filter((a) => a.task_id === t.id).map((a) => `${name(a.user_id)} (${a.status})`),
        })),
        latest_plan: s.plan_versions.filter((p) => p.mission_id === input.mission_id).at(-1) ?? null,
        agent_log: s.agent_log.filter((l) => l.mission_id === input.mission_id).map((l) => `${l.tool}: ${l.summary}`),
      };
    }
  }
});
