import { api, photoForm, photoUploadFailed, rpc } from "@/lib/server/api";
import type { Submission } from "@/lib/types";
import { demo } from "@/lib/data/fixtures";

export const POST = api(async (request, { client, id, userId }) => {
  const { photo, format, contentType, note } = await photoForm(request);
  const path = `${userId}/${id}/${crypto.randomUUID()}.${format}`;
  const bucket = client.storage.from("submission-photos");
  const uploaded = await bucket.upload(path, photo, { contentType });
  if (uploaded.error) photoUploadFailed("statusCode" in uploaded.error ? uploaded.error.statusCode : undefined);

  try {
    const submission = await rpc<Submission>(client, "submit_task", {
      p_id: id,
      p_photo_path: path,
      p_note: note,
    });
    return { submission };
  } catch (error) {
    // Storage only permits removing an unreferenced object, including on a lost RPC response.
    await bucket.remove([path]).catch(() => undefined);
    throw error;
  }
}, () => ({ submission: demo.submissions[0] }));
