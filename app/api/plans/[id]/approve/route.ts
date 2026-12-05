import { api, json, rpc } from "@/lib/server/api";
import { approvalSchema } from "@/lib/server/schemas";

export const POST = api(async (request, { client, id }) => {
  const body = await json(request, approvalSchema);
  await rpc(client, "approve_plan", { p_id: id, p_approve: body.approve, p_changes: body.changes ?? null });
  return { ok: true };
}, () => ({ ok: true }));
