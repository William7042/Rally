import { api, json, rpc } from "@/lib/server/api";
import { responseSchema } from "@/lib/server/schemas";
import type { Task } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const POST = api(async (request, { client, id }) => {
  const body = await json(request, responseSchema);
  return { task: await rpc<Task>(client, "respond_to_task", { p_id: id, p_action: body.action, p_note: body.note ?? null }) };
}, () => ({ task: demo.tasks[0] }));
