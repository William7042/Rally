import { aiRoute, requireRole } from "@/lib/ai/http";
import { runPlanner } from "@/lib/ai/planner";

export const maxDuration = 60;

export const POST = aiRoute(async (_request, { store, userId, id }) => {
  const { mission } = await store.missionContext(id);
  await requireRole(store, mission.group_id, userId, "organizer");
  const result = await runPlanner(id, store);
  return { plan_version_id: result.plan_version_id, fallback: result.fallback, warnings: result.warnings };
});

/** Mock mode only: see the latest plan and the AI's activity log while testing. */
export const GET = aiRoute(async (_request, { store, id }) => {
  if (!store.mock) return { error: "Read plans through the data layer." };
  const { mockStore } = await import("@/lib/ai/store");
  const state = mockStore().state;
  return {
    plan: state.plan_versions.filter((p) => p.mission_id === id).at(-1) ?? null,
    agent_log: state.agent_log.filter((l) => l.mission_id === id).map((l) => `${l.tool}: ${l.summary}`),
  };
});
