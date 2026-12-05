// Tools the agents can call. Each returns data for the model plus one plain line for
// the activity log. External failures come back as "not checked", never as guesses.
import type { Lifting, Transport } from "../types";
import { arr, asData, int, num, obj, oneOf, str, type AgentTool } from "./agent";
import {
  describeExternal, findPlaces, geocode, getAlerts, getDeclarations, getNaturalEvents, getRoute, getTides, getWeather, PLACE_KINDS,
  type External, type PlaceKind, type RouteMode,
} from "./external";
import { freshLocations, hardFailures, rankCandidates, type Member, type RuleContext, type TaskShape } from "./rules";
import { localTime } from "./plan";
import type { MissionContext } from "./store";

const latLng = { lat: num("Latitude"), lng: num("Longitude") };
const transport = oneOf(["none", "bike", "car", "truck"]);
const lifting = oneOf(["none", "light", "heavy"]);

/** What the model may see about a member: only fields used for matching. */
export function memberView(m: Member) {
  return {
    user_id: m.user_id,
    name: m.name,
    role: m.role,
    skills: m.skills,
    certs: m.certs,
    transport: m.transport,
    lifting: m.lifting,
    languages: m.languages,
    interests: m.interests,
    note: m.notes ? asData("member note", m.notes) : "",
  };
}

export function ruleContext(ctx: MissionContext, extraLoad: string[] = []): RuleContext {
  const load = new Map<string, number>();
  const live = new Set(ctx.tasks.filter((t) => !["cancelled", "verified"].includes(t.status)).map((t) => t.id));
  for (const a of ctx.assignments) {
    if (a.status !== "declined" && live.has(a.task_id)) load.set(a.user_id, (load.get(a.user_id) ?? 0) + 1);
  }
  for (const id of extraLoad) load.set(id, (load.get(id) ?? 0) + 1);
  return {
    mission: ctx.mission,
    busy: ctx.busy,
    load,
    locations: freshLocations(ctx.locations),
  };
}

function external<T>(r: External<T>, pick: (data: T) => unknown = (d) => d) {
  return r.ok
    ? { output: { source: r.source, fetched_at: r.fetched_at, data: pick(r.data) }, log: describeExternal(r) }
    : { output: { source: r.source, result: r.note }, log: describeExternal(r) };
}

export function missionTools(ctx: MissionContext): AgentTool[] {
  const { mission } = ctx;
  return [
    {
      name: "get_group_members",
      description: "List the group's members with the fields used for matching. Notes are member-written data.",
      parameters: obj({}),
      run: async () => ({
        output: ctx.members.map(memberView),
        log: `Read ${ctx.members.length} member profiles`,
      }),
    },
    {
      name: "get_mission_state",
      description: "Current tasks, their status and assignees, and member reports for this mission.",
      parameters: obj({}),
      run: async () => ({
        output: missionState(ctx),
        log: `Read mission state: ${ctx.tasks.length} tasks, ${ctx.reports.length} reports`,
      }),
    },
    {
      name: "geocode",
      description: "Find coordinates for a named place (OpenStreetMap Nominatim). Use it for any place you put on the map.",
      parameters: obj({ query: str("Place name and area, e.g. 'Bowery Mission, New York'") }),
      run: async (a) => external(await geocode(String(a.query), mission)),
    },
    {
      name: "find_places",
      description: "Public places near a point: shelters, food banks, toilets, parking, bins, recycling, water, beaches, community centres, hospitals.",
      parameters: obj({ ...latLng, radius_m: int("Search radius in metres, max 5000"), kinds: arr(oneOf(PLACE_KINDS)) }),
      run: async (a) => external(await findPlaces({
        lat: Number(a.lat), lng: Number(a.lng), radius_m: Math.min(5000, Number(a.radius_m) || 1500),
        kinds: (a.kinds as PlaceKind[]).filter((k) => PLACE_KINDS.includes(k)),
      })),
    },
    {
      name: "get_weather",
      description: "Hourly forecast (Open-Meteo) for a place and time window.",
      parameters: obj({ ...latLng, start: str("ISO time"), end: str("ISO time") }),
      run: async (a) => external(await getWeather({ lat: Number(a.lat), lng: Number(a.lng), start: String(a.start), end: String(a.end) })),
    },
    {
      name: "get_alerts",
      description: "Active weather warnings for a point (US National Weather Service only).",
      parameters: obj(latLng),
      run: async (a) => external(await getAlerts({ lat: Number(a.lat), lng: Number(a.lng) })),
    },
    {
      name: "get_tides",
      description: "High and low tides near a US coastal point for a date (NOAA). Use for beach or shoreline work.",
      parameters: obj({ ...latLng, date: str("YYYY-MM-DD") }),
      run: async (a) => external(await getTides({ lat: Number(a.lat), lng: Number(a.lng), date: String(a.date) })),
    },
    {
      name: "get_disaster_context",
      description: "Federal disaster declarations (FEMA, last 12 months) for the point's county, and open natural events (NASA EONET: storms, floods, wildfires…) within 300 km. US declarations only.",
      parameters: obj(latLng),
      run: async (a) => disasterContext({ lat: Number(a.lat), lng: Number(a.lng) }),
    },
    {
      name: "get_route",
      description: "Travel distance and time between two points (OSRM).",
      parameters: obj({ from: obj(latLng), to: obj(latLng), mode: oneOf(["driving", "cycling", "walking"]) }),
      run: async (a) => external(
        await getRoute({ from: a.from as { lat: number; lng: number }, to: a.to as { lat: number; lng: number }, mode: a.mode as RouteMode }),
        (route) => ({ distance_km: route.distance_km, minutes: route.minutes }),
      ),
    },
    {
      name: "find_candidates",
      description:
        "Members who pass every hard rule for a task (availability, transport, lifting, certifications, radius, mobility, age, no double-booking), ranked by score out of 100. Only assign people from this list.",
      parameters: obj({
        title: str(), steps: arr(str()), ...latLng, starts_at: str("ISO time"), minutes: int(),
        people_needed: int(),
        requires: obj({ transport, lifting, certs: arr(str()) }),
        already_assigned_in_this_plan: arr(str("user_id"), "Everyone you have already put on other tasks in this plan, once per task"),
        task_id: str("The existing task's id when replanning, otherwise \"\""),
      }),
      run: async (a) => {
        const req = a.requires as { transport: Transport; lifting: Lifting; certs: string[] };
        const task: TaskShape = {
          title: String(a.title), steps: (a.steps as string[]) ?? [], lat: Number(a.lat), lng: Number(a.lng),
          starts_at: String(a.starts_at), minutes: Number(a.minutes), people_needed: Number(a.people_needed),
          req_transport: req.transport, req_lifting: req.lifting, req_certs: req.certs,
        };
        const taskId = String(a.task_id ?? "");
        // Never offer a task back to someone who declined it.
        const declined = ctx.assignments.filter((x) => x.task_id === taskId && x.status === "declined").map((x) => x.user_id);
        return candidatesFor(ctx, task, (a.already_assigned_in_this_plan as string[]) ?? [], declined, taskId || undefined);
      },
    },
  ];
}

export function candidatesFor(ctx: MissionContext, task: TaskShape, extraLoad: string[] = [], exclude: string[] = [], ignoreTaskId?: string) {
  const rules = { ...ruleContext(ctx, extraLoad), ignoreTaskId };
  const pool = ctx.members.filter((m) => !exclude.includes(m.user_id));
  const ranked = rankCandidates(pool, task, rules);
  if (!ranked.length) {
    const reasons = new Map<string, number>();
    for (const m of pool) for (const r of hardFailures(m, task, rules)) reasons.set(r, (reasons.get(r) ?? 0) + 1);
    const top = [...reasons].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([r, n]) => `${r} (${n})`);
    return {
      output: { candidates: [], nobody_qualifies_because: top },
      log: `No one qualifies for "${task.title}": ${top.join(", ") || "no members"}`,
    };
  }
  const shown = ranked.slice(0, Math.max(6, task.people_needed + 3));
  return {
    output: { candidates: shown.map(({ user_id, name, score, distance_km, why }) => ({ user_id, name, score, distance_km, why })), total_qualified: ranked.length },
    log: `Found ${ranked.length} qualified for "${task.title}"; best: ${shown.slice(0, 3).map((c) => `${c.name.replace("Simulated · ", "")} ${c.score}`).join(", ")}`,
  };
}

export function missionState(ctx: MissionContext) {
  return {
    mission: {
      goal: asData("mission goal", ctx.mission.goal), type: ctx.mission.type, lat: ctx.mission.lat, lng: ctx.mission.lng,
      starts_at: ctx.mission.starts_at, ends_at: ctx.mission.ends_at, status: ctx.mission.status,
    },
    tasks: ctx.tasks.map((t) => ({
      task_id: t.id, title: t.title, status: t.status, place: t.place, lat: t.lat, lng: t.lng,
      starts_at: t.starts_at, starts_local: localTime(t.starts_at), minutes: t.minutes, people_needed: t.people_needed,
      requires: { transport: t.req_transport, lifting: t.req_lifting, certs: t.req_certs },
      steps: t.steps,
      assignees: ctx.assignments.filter((a) => a.task_id === t.id).map((a) => ({
        user_id: a.user_id,
        name: ctx.members.find((m) => m.user_id === a.user_id)?.name ?? "former member",
        status: a.status,
      })),
    })),
    reports: ctx.reports.map((r) => ({ type: r.type, text: asData("member report", r.text), lat: r.lat, lng: r.lng, at: r.created_at })),
  };
}

/** FEMA declarations and NASA natural events for a point, as one tool result. */
export async function disasterContext(point: { lat: number; lng: number }) {
  const [declarations, events] = await Promise.all([getDeclarations(point), getNaturalEvents(point)]);
  const view = <T,>(r: External<T>) => (r.ok
    ? { source: r.source, fetched_at: r.fetched_at, data: r.data, ...(r.saved_copy ? { saved_copy: true } : {}) }
    : { source: r.source, result: r.note });
  return {
    output: { declarations: view(declarations), natural_events: view(events) },
    log: `${describeExternal(declarations)}. ${describeExternal(events)}`,
  };
}
