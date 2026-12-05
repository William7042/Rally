import { z } from "zod";
import { aiRoute, body, requireRole } from "@/lib/ai/http";
import { runReplan } from "@/lib/ai/replan";

export const maxDuration = 60;

const schema = z.object({ reason: z.string().trim().max(1000).default("") });

export const POST = aiRoute(async (request, { store, userId, id }) => {
  const { reason } = await body(request, schema);
  const { mission } = await store.missionContext(id);
  await requireRole(store, mission.group_id, userId, "organizer");
  const result = await runReplan(id, reason, store);
  return { plan_version_id: result.plan_version_id, ai: result.ai, warnings: result.warnings };
});
