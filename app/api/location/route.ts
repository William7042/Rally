import { api, json, rpc, uuid } from "@/lib/server/api";
import { locationSchema } from "@/lib/server/schemas";

export const POST = api(async (request, { client }) => {
  const body = await json(request, locationSchema);
  await rpc(client, "share_location", { p_location: body });
  return { ok: true };
}, () => ({ ok: true }));

export const DELETE = api(async (request, { client }) => {
  const id = uuid.parse(new URL(request.url).searchParams.get("mission_id"));
  await rpc(client, "stop_sharing_location", { p_mission_id: id });
  return { ok: true };
}, () => ({ ok: true }));
