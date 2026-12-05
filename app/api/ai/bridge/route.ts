// Mock-only bridge. The organizer and member screens keep their own in-memory data,
// so this copies that snapshot into the AI store, runs the real agent, and returns
// the plan and activity lines the screen has to save.
import { aiRoute, body, isMock } from "@/lib/ai/http";
import { adoptMissions, bridgeSchema } from "@/lib/ai/adopt";
import { runCheck } from "@/lib/ai/check";
import { runHelp } from "@/lib/ai/help";
import { runPlanner } from "@/lib/ai/planner";
import { runReplan } from "@/lib/ai/replan";
import { AiError, type MockStore } from "@/lib/ai/store";

export const maxDuration = 60;

export const POST = aiRoute(async (request, { store, userId }) => {
  if (!isMock() || !store.mock) throw new AiError(404, "Not found.");
  const input = await body(request, bridgeSchema);
  const mock = store as MockStore;
  const mark = mock.state.agent_log.length;
  adoptMissions(mock, input.missions);
  const agent_log = () => mock.state.agent_log.slice(mark);

  if (input.action === "plan" || input.action === "replan") {
    const mission = input.missions[0]?.mission;
    if (!mission) throw new AiError(400, "Send the mission first.");
    const result = input.action === "plan"
      ? await runPlanner(mission.id, mock)
      : await runReplan(mission.id, input.reason ?? "", mock);
    const plan = mock.state.plan_versions.find((item) => item.id === result.plan_version_id) ?? null;
    if (!plan) throw new AiError(500, "The planner did not return a plan.");
    return { ...result, plan, agent_log: agent_log() };
  }

  if (input.action === "help") {
    if (!input.group_id) throw new AiError(400, "Send the group first.");
    return runHelp(input.group_id, userId, input.message ?? "", mock);
  }

  if (!input.submission_id) throw new AiError(400, "Send the submission first.");
  const result = await runCheck(input.submission_id, mock);
  return { ...result, agent_log: agent_log() };
});
