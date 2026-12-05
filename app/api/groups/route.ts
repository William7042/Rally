import { api, json, rpc } from "@/lib/server/api";
import { groupSchema } from "@/lib/server/schemas";
import type { Group } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const POST = api(async (request, { client }) => {
  const body = await json(request, groupSchema);
  return { group: await rpc<Group>(client, "create_group", { p_name: body.name, p_type: body.type }) };
}, () => ({ group: demo.groups[0] }));
