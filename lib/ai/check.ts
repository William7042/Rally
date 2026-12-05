// Proof checker: compares a submitted photo with what the task asked for.
// It only advises; an organizer makes the decision. A photo can't prove who took it or when.
import { z } from "zod";
import type { AiVerdict, UUID } from "../types";
import { DATA_RULE, asData, hasModel, runAgent, type ModelClient } from "./agent";
import type { Store } from "./store";

export const checkOut = z.object({
  ai_verdict: z.enum(["ok", "unclear", "mismatch"]),
  ai_note: z.string(),
});

export async function runCheck(submissionId: UUID, store: Store, options: { client?: ModelClient } = {}) {
  const { submission, task, mission, photo_url } = await store.submission(submissionId);
  const proof = task.steps.find((s) => s.startsWith("Photo proof:"))?.replace("Photo proof:", "").trim()
    || `Shows that "${task.title}" is done`;

  let verdict: AiVerdict = "unclear";
  let note: string;
  if (!photo_url) note = "No photo could be loaded for the AI check. An organizer should review it.";
  else if (!options.client && !hasModel()) note = "AI check is off (no OpenAI key). An organizer should review the photo.";
  else {
    try {
      const result = await runAgent({
        name: "rally_proof_check",
        missionId: mission.id,
        store,
        instructions: `You check volunteer photo proof for Rally. Compare the photo with the expected proof and say:
- "ok" if it plausibly shows the expected result,
- "unclear" if you can't tell (blurry, dark, too far, partial),
- "mismatch" if it clearly shows something else.
Write ai_note as one short, kind sentence for the organizer describing what you see. You only advise: never say the task is verified. Don't identify or describe people's faces, and don't guess who took the photo or when. ${DATA_RULE}`,
        input: [{
          role: "user",
          content: [
            { type: "input_text", text: JSON.stringify({ task: task.title, expected_proof: proof, volunteer_note: asData("volunteer note", submission.note) }) },
            { type: "input_image", image_url: photo_url, detail: "low" },
          ],
        }],
        tools: [],
        schema: checkOut,
        client: options.client,
        deadlineMs: 20_000,
      });
      verdict = result.output.ai_verdict;
      note = result.output.ai_note.slice(0, 500);
    } catch {
      note = "The AI check didn't finish. An organizer should review the photo.";
    }
  }
  note = `${note} (AI advice only; an organizer decides.)`;
  await store.saveCheck(submissionId, verdict, note);
  await store.log(mission.id, "proof_check", `Photo for "${task.title}": ${verdict}`);
  return { ai_verdict: verdict, ai_note: note };
}
