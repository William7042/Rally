import type { TaskStatus } from "@/lib/types";

export const enabled =
  process.env.NEXT_PUBLIC_MOCK === "1" && process.env.NEXT_PUBLIC_DEMO === "1";
export const names = {
  maya: "Maya Patel",
  sam: "Sam Rivera",
  noor: "Noor Ali",
};
export type Person = keyof typeof names;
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
  proof?: string;
  note?: string;
};
export type Show = {
  goal: string;
  stage: "ready" | "draft" | "active";
  jobs: Job[];
  repair: boolean;
  moving: boolean;
  tick: number;
  sharing: Record<Person, boolean>;
  log: string[];
};
export const bread = "Move surplus bread to the shelter by 6";
const key = "rally.rehearsal.v1";
export function initial(): Show {
  return {
    goal: bread,
    stage: "ready",
    jobs: [],
    repair: false,
    moving: false,
    tick: 0,
    sharing: { maya: false, sam: false, noor: false },
    log: [],
  };
}
export function jobs(): Job[] {
  return [
    {
      id: "pack",
      title: "Pack the bread crates",
      time: "4:30 PM · 20 min",
      place: "Maple Bakery",
      steps: [
        "Check the pickup labels with the bakery lead.",
        "Pack the wrapped loaves into clean crates.",
      ],
      bring: "Clean crates and labels",
      team: "Bakery lead",
      reason: "Your packing experience fits the bakery handoff.",
      owner: "maya",
    },
    {
      id: "drive",
      title: "Deliver the bread crates",
      time: "5:00 PM · 30 min",
      place: "Harbor Pantry",
      steps: [
        "Collect sealed crates at Maple Bakery.",
        "Hand them to the pantry coordinator before 6 PM.",
      ],
      bring: "Car and delivery slip",
      team: "Pantry coordinator",
      reason: "You have a car and can make the pickup window.",
      owner: "sam",
    },
    {
      id: "labels",
      title: "Prepare pickup labels",
      time: "5:35 PM · 10 min",
      place: "Harbor Pantry",
      steps: [
        "Count the delivered crates.",
        "Write a pickup label for each crate.",
      ],
      bring: "Marker and labels",
      team: "Pantry coordinator",
      reason: "An open task after the delivery window.",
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
export function decline(s: Show, j: Job) {
  const before = j.owner;
  j.owner = "";
  j.status = "open";
  if (j.id === "drive" && before === "sam") s.repair = true;
  s.log.unshift(j.title + " needs a volunteer.");
}
