import { aiRoute, requireRole } from "@/lib/ai/http";
import { runCheck } from "@/lib/ai/check";

export const maxDuration = 30;

export const POST = aiRoute(async (_request, { store, userId, id }) => {
  const { submission, mission } = await store.submission(id);
  if (submission.user_id !== userId) await requireRole(store, mission.group_id, userId, "organizer");
  return runCheck(id, store);
});
