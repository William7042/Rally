import type { PlanTask, TaskStatus } from "@/lib/types";

export const enabled =
  process.env.NEXT_PUBLIC_MOCK === "1" && process.env.NEXT_PUBLIC_DEMO === "1";
export const names = {
  maya: "Maya Patel",
  sam: "Sam Rivera",
  noor: "Noor Ali",
};
export type Person = keyof typeof names;
export const beachCenter = { lat: 40.5834, lng: -73.8159 };
export const beachSites: Record<string, { lat: number; lng: number }> = {
  shore: { lat: 40.5832, lng: -73.8153 },
  drive: { lat: 40.5841, lng: -73.8181 },
  count: { lat: 40.5842, lng: -73.8177 },
};

export type Job = {
  id: string;
  title: string;
  time: string;
  place: string;
  steps: string[];
  bring: string;
  team: string;
  reason: string;
  status: TaskStatus;
  owner: string;
  lat?: number;
  lng?: number;
  proof?: string;
  note?: string;
  startsAt?: string;
  minutes?: number;
  requires?: PlanTask["requires"];
  proofNeeded?: boolean;
  declined?: Person[];
};
export type PlanActivity = {
  source: "ai" | "saved" | "rules";
  summary: string;
  warnings: string[];
  activity: string[];
};
export type Proposal = PlanActivity & {
  startsAt: string;
  jobs: Job[];
  changedJobIds?: string[];
};
export type Show = {
  goal: string;
  stage: "ready" | "draft" | "active";
  jobs: Job[];
  ping?: Partial<Record<Person, "waiting" | "received">>;
  repair: boolean;
  repairTaskId?: string;
  startsAt?: string;
  plan?: PlanActivity;
  moving: boolean;
  tick: number;
  sharing: Record<Person, boolean>;
  log: string[];
};
export const cleanupGoal = "Clean the beach before noon";
const key = "rally.beach.rehearsal.v1";
export function initial(): Show {
  return {
    goal: cleanupGoal,
    stage: "ready",
    jobs: [],
    ping: {},
    repair: false,
    repairTaskId: undefined,
    startsAt: undefined,
    plan: undefined,
    moving: false,
    tick: 0,
    sharing: { maya: false, sam: false, noor: false },
    log: [],
  };
}
export function jobs(): Job[] {
  return [
    {
      id: "shore",
      title: "Clear the north shore",
      time: "9:30 AM · 20 min",
      place: "North Beach",
      steps: [
        "Collect ordinary litter above the tide line with your buddy.",
        "Leave sharps and unknown items in place. Report them to the lead.",
      ],
      bring: "Gloves, grabber and bags",
      team: "Shore crew",
      reason: "You know the shoreline and can join the morning crew.",
      owner: "maya",
    },
    {
      id: "drive",
      title: "Collect the filled bags",
      time: "10:00 AM · 30 min",
      place: "Dune Lot",
      steps: [
        "Meet the shore crew at the north entrance.",
        "Drive the tied bags to the marked collection point.",
      ],
      bring: "Vehicle and gloves",
      team: "Cleanup lead",
      reason: "You have a car and can make the pickup window.",
      owner: "sam",
    },
    {
      id: "count",
      title: "Log the bag count",
      time: "10:35 AM · 10 min",
      place: "Dune Lot",
      steps: [
        "Count the tied bags at the collection point.",
        "Record the total with the cleanup lead.",
      ],
      bring: "Tally sheet",
      team: "Cleanup lead",
      reason: "You’re available for the final count.",
      owner: "",
    },
  ].map((j) => ({ ...j, status: j.owner ? "assigned" : "open" }));
}
export function read(): Show {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : initial();
}
export async function edit(change: (s: Show) => void) {
  if (!enabled) throw Error("Rehearsal mode is disabled.");
  await navigator.locks.request(key, () => {
    const s = read();
    change(s);
    localStorage.setItem(key, JSON.stringify(s));
    window.dispatchEvent(new Event(key));
    const channel = new BroadcastChannel(key);
    channel.postMessage("refresh");
    channel.close();
  });
}
export function listen(refresh: () => void) {
  const channel = new BroadcastChannel(key);
  channel.onmessage = refresh;
  window.addEventListener(key, refresh);
  return () => {
    channel.close();
    window.removeEventListener(key, refresh);
  };
}
export function isDrivingJob(job: Job) {
  return job.id === "drive" || job.requires?.transport === "car" || job.requires?.transport === "truck";
}

export function decline(s: Show, j: Job) {
  const before = j.owner;
  if (Object.hasOwn(names, before)) j.declined = [...new Set([...(j.declined ?? []), before as Person])];
  j.owner = "";
  j.status = "open";
  if (isDrivingJob(j) && !s.repair) {
    s.repair = true;
    s.repairTaskId = j.id;
  }
  s.log.unshift(j.title + " needs a volunteer.");
}
