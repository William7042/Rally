// Help finder: "Who should I help?" → up to 3 open tasks the member qualifies for.
// Code builds the shortlist (hard rules, nearest and most useful first); the model
// only picks from it and writes the reply.
import { z } from "zod";
import type { UUID } from "../types";
import { DATA_RULE, asData, hasModel, runAgent, type ModelClient } from "./agent";
import { hardFailures, km, type TaskShape } from "./rules";
import type { Store } from "./store";
import { ruleContext } from "./tools";

const OPEN = new Set(["open", "assigned", "accepted", "in_progress", "needs_help"]);

export interface HelpOption {
  task_id: UUID; mission_id: UUID; title: string; place: string; starts_at: string;
  spots_left: number; distance_km: number; useful: number; why: string;
}

export const helpOut = z.object({
  reply: z.string(),
  suggestions: z.array(z.object({ task_id: z.string(), why: z.string() })),
});

export async function helpOptions(groupId: UUID, userId: UUID, store: Store, now = Date.now()): Promise<HelpOption[]> {
  const options: HelpOption[] = [];
  for (const missionId of await store.activeMissionIds(groupId)) {
    const ctx = await store.missionContext(missionId);
    const me = ctx.members.find((m) => m.user_id === userId);
    if (!me) continue;
    const rules = ruleContext(ctx);
    const here = rules.locations.get(userId) ?? ctx.mission;
    for (const t of ctx.tasks) {
      if (!OPEN.has(t.status)) continue;
      const mine = ctx.assignments.filter((a) => a.task_id === t.id);
      if (mine.some((a) => a.user_id === userId)) continue; // already on it, or declined it
      const spots = t.people_needed - mine.filter((a) => a.status !== "declined").length;
      if (spots <= 0 && t.status !== "needs_help") continue;
      const end = Date.parse(t.starts_at) + t.minutes * 60_000;
      if (end < now) continue;
      const shape: TaskShape = { ...t };
      if (hardFailures(me, shape, rules).length) continue;
      // Members under 18 only join teams that already have an adult.
      const adultOnTeam = mine.some((a) => a.status !== "declined" && ctx.members.find((m) => m.user_id === a.user_id)?.age_band === "adult");
      if (me.age_band === "minor" && !adultOnTeam) continue;
      const distance = km(here, t);
      const startsIn = Math.max(0, (Date.parse(t.starts_at) - now) / 3_600_000);
      const useful = (t.status === "needs_help" ? 2 : 0) + Math.max(1, spots) / t.people_needed + 1 / (1 + startsIn);
      const why = [
        t.status === "needs_help" ? "someone asked for help" : `${spots} spot${spots === 1 ? "" : "s"} open`,
        `${distance.toFixed(1)} km away`,
        startsIn < 1 ? "starts soon" : `starts in ${Math.round(startsIn)} h`,
      ].join(", ");
      options.push({ task_id: t.id, mission_id: missionId, title: t.title, place: t.place, starts_at: t.starts_at, spots_left: Math.max(spots, 0), distance_km: Math.round(distance * 10) / 10, useful, why });
    }
  }
  // Nearest and most useful first.
  return options.sort((a, b) => (b.useful - b.distance_km / 5) - (a.useful - a.distance_km / 5)).slice(0, 6);
}

export async function runHelp(groupId: UUID, userId: UUID, message: string, store: Store, options: { client?: ModelClient } = {}) {
  const shortlist = await helpOptions(groupId, userId, store);
  const codeAnswer = {
    reply: shortlist.length
      ? `Here ${shortlist.length === 1 ? "is a task" : "are tasks"} you can join right now.`
      : "Nothing open fits your profile right now. Check back soon, or ask an organizer.",
    suggestions: shortlist.slice(0, 3).map((o) => ({ task_id: o.task_id, why: o.why })),
  };
  if (!shortlist.length || (!options.client && !hasModel())) return codeAnswer;

  try {
    const result = await runAgent({
      name: "rally_help",
      missionId: null,
      store,
      instructions: `You are Rally's Help finder. A volunteer asked what they could help with. Pick up to 3 tasks ONLY from the shortlist (already filtered to tasks they qualify for, nearest and most useful first) that best fit their message, and explain each in one friendly line. Reply in one or two short sentences, in the language of their message. ${DATA_RULE}`,
      input: JSON.stringify({ message: asData("volunteer message", message), shortlist }),
      tools: [],
      schema: helpOut,
      validate: (o) => o.suggestions.filter((s) => !shortlist.some((x) => x.task_id === s.task_id)).map((s) => `${s.task_id} is not in the shortlist`),
      client: options.client,
      deadlineMs: 15_000,
    });
    const suggestions = result.output.suggestions
      .filter((s, i, all) => shortlist.some((x) => x.task_id === s.task_id) && all.findIndex((y) => y.task_id === s.task_id) === i)
      .slice(0, 3)
      .map((s) => ({ task_id: s.task_id, why: s.why.slice(0, 300) }));
    return suggestions.length ? { reply: result.output.reply.slice(0, 600), suggestions } : codeAnswer;
  } catch {
    return codeAnswer;
  }
}
