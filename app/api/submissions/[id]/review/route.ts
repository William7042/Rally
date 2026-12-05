import { api, json, rpc } from "@/lib/server/api";
import { reviewSchema } from "@/lib/server/schemas";

export const POST = api(async (request, { client, id }) => {
  const body = await json(request, reviewSchema);
  await rpc(client, "review_submission", { p_id: id, p_decision: body.decision, p_note: body.note ?? null });
  return { ok: true };
}, () => ({ ok: true }));
