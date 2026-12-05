// The saved sample plan used when the AI or Wi-Fi fails. It is labeled as a fallback
// everywhere it appears, uses only the mission's own point and times, and lets the
// rules engine pick people, so it is still safe to approve.
import type { PlanOut } from "./planner";
import type { MissionContext } from "./store";

const at = (start: string, minutes: number) => new Date(Date.parse(start) + minutes * 60_000).toISOString();

export function fallbackPlan(ctx: MissionContext, reason: string): PlanOut {
  const m = ctx.mission;
  const span = Math.max(30, (Date.parse(m.ends_at) - Date.parse(m.starts_at)) / 60_000);
  const point = { lat: m.lat, lng: m.lng, place: "Mission meeting point" };
  const base = {
    ...point, people_needed: 1, proof: "", use_by: "", assignees: [],
    requires: { transport: "none" as const, lifting: "light" as const, certs: [] as string[] },
  };
  const warnings = [
    `This is the saved fallback plan because ${reason}. Check places and times before publishing.`,
    "Weather, alerts and places were not checked for this plan.",
  ];

  if (m.type === "food") {
    return {
      summary: "Collect the surplus food, check it, and deliver it to the partner site before the deadline.",
      why_this_time: "Fits the mission window set by the organizer. Weather was not checked.",
      supplies: ["Clean crates or bags", "Gloves", "Hand sanitizer"],
      risks: ["Keep food covered and off the ground."],
      warnings,
      tasks: [
        { ...base, title: "Check and pack the food", minutes: Math.min(30, span / 3), starts_at: m.starts_at, people_needed: 2,
          steps: ["Meet at the pickup point", "Check packaging and use-by dates", "Pack into clean crates"],
          proof: "Packed crates ready to load", use_by: m.ends_at },
        { ...base, title: "Drive the food to the partner site", minutes: Math.min(45, span / 3), starts_at: at(m.starts_at, Math.min(30, span / 3)),
          requires: { transport: "car", lifting: "light", certs: [] },
          steps: ["Load the crates", "Drive to the partner drop-off site", "Hand over to staff"],
          proof: "Crates handed over at the drop-off site", use_by: m.ends_at },
        { ...base, title: "Coordinate the handoff", minutes: Math.min(30, span / 3), starts_at: at(m.starts_at, Math.min(30, span / 3)),
          requires: { transport: "none", lifting: "none", certs: [] },
          steps: ["Call the partner site to confirm the drop-off", "Track the driver's progress", "Log what was delivered"] },
      ],
    };
  }
  if (m.type === "cleanup") {
    const crew = Math.max(2, Math.min(12, ctx.members.length - 3));
    return {
      summary: "Set up a base, clean in teams, then sort and haul the bags.",
      why_this_time: "Fits the mission window set by the organizer. Weather and tides were not checked.",
      supplies: ["Gloves", "Trash bags", "Grabbers", "Water", "First aid kit"],
      risks: ["Stay away from the water line and stay with your team."],
      warnings,
      tasks: [
        { ...base, title: "Set up the base and safety briefing", minutes: 20, starts_at: m.starts_at, people_needed: 2,
          steps: ["Lay out supplies", "Give the safety briefing", "Hand out gloves and bags"], proof: "Supply table set up" },
        { ...base, title: "Clean the area in teams", minutes: Math.max(30, span - 50), starts_at: at(m.starts_at, 20), people_needed: crew,
          steps: ["Work in pairs", "Bag trash, separate recyclables", "Mark sharps or chemicals and report them"], proof: "Filled bags at the collection point" },
        { ...base, title: "Sort and haul the bags", minutes: 30, starts_at: at(m.starts_at, Math.max(20, span - 30)), people_needed: 2,
          requires: { transport: "car", lifting: "heavy", certs: [] },
          steps: ["Count the bags", "Load them for disposal", "Drop at the disposal point"], proof: "Bags loaded for disposal" },
      ],
    };
  }
  return {
    summary: "Meet, split the work, and finish together.",
    why_this_time: "Fits the mission window set by the organizer.",
    supplies: ["Gloves", "Water"],
    risks: [],
    warnings,
    tasks: [
      { ...base, title: "Set up and brief the team", minutes: 20, starts_at: m.starts_at, people_needed: 2,
        steps: ["Lay out supplies", "Explain the jobs"] },
      { ...base, title: "Do the main work", minutes: Math.max(30, span - 40), starts_at: at(m.starts_at, 20),
        people_needed: Math.max(2, Math.min(8, ctx.members.length - 2)), steps: ["Work in pairs", "Report problems in the app"],
        proof: "Photo of the finished work" },
      { ...base, title: "Pack up", minutes: 20, starts_at: at(m.starts_at, Math.max(20, span - 20)), people_needed: 2,
        steps: ["Collect supplies", "Leave the site clean"] },
    ],
  };
}
