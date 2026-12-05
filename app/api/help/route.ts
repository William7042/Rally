import { z } from "zod";
import { aiRoute, body, requireRole } from "@/lib/ai/http";
import { runHelp } from "@/lib/ai/help";

export const maxDuration = 30;

const schema = z.object({ group_id: z.uuid(), message: z.string().trim().max(1000).default("") });

export const POST = aiRoute(async (request, { store, userId }) => {
  const { group_id, message } = await body(request, schema);
  await requireRole(store, group_id, userId, "member");
  return runHelp(group_id, userId, message, store);
});
