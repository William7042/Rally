import { aiRoute, requireRole } from "@/lib/ai/http";
import { runPlanner } from "@/lib/ai/planner";

export const maxDuration = 60;

export const POST = aiRoute(async (_request, { store, userId, id }) => {
  const { mission } = await store.missionContext(id);
  await requireRole(store, mission.group_id, userId, "organizer");
  const result = await runPlanner(id, store);
  return { plan_version_id: result.plan_version_id, fallback: result.fallback, warnings: result.warnings };
});
