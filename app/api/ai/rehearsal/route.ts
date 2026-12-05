import { aiRoute, body, isMock } from "@/lib/ai/http";
import { proposeRehearsal, rehearsalSchema } from "@/lib/ai/rehearsal";
import { AiError } from "@/lib/ai/store";

export const maxDuration = 60;

export const POST = aiRoute(async (request) => {
  if (!isMock() || process.env.NEXT_PUBLIC_DEMO !== "1") throw new AiError(404, "Not found.");
  return proposeRehearsal(await body(request, rehearsalSchema));
});
