import { api, json, rpc } from "@/lib/server/api";
import { profileSchema } from "@/lib/server/schemas";
import type { Profile } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const PUT = api(async (request, { client }) => {
  const body = await json(request, profileSchema);
  return { profile: await rpc<Profile>(client, "update_profile", { p_profile: body.profile }) };
}, () => ({ profile: demo.profiles[0] }));
