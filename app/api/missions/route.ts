import { api, json, rpc } from "@/lib/server/api";
import { missionSchema } from "@/lib/server/schemas";
import type { Mission } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const POST = api(async (request, { client }) => {
  const body = await json(request, missionSchema);
  return { mission: await rpc<Mission>(client, "create_mission", { p_mission: body }) };
}, () => ({ mission: demo.missions[0] }));
