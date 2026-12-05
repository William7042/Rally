import { api, json, rpc } from "@/lib/server/api";
import { joinSchema } from "@/lib/server/schemas";
import type { Group } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const POST = api(async (request, { client }) => {
  const body = await json(request, joinSchema);
  return { group: await rpc<Group>(client, "join_group", { p_code: body.code }) };
}, () => ({ group: demo.groups[0] }));
