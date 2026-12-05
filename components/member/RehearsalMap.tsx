"use client";

import { RallyMap, type MapPerson } from "@/components/map/RallyMap";
import { jobs, names, type Job, type Person } from "./rehearsal";

const center = { lat: 40.5834, lng: -73.8159 };
const sites: Record<string, { lat: number; lng: number }> = {
  shore: { lat: 40.5832, lng: -73.8153 },
  drive: { lat: 40.5841, lng: -73.8181 },
  count: { lat: 40.5842, lng: -73.8177 },
};

export function RehearsalMap({
  tasks,
  sharing,
  tick = 0,
}: {
  tasks?: Job[];
  sharing?: Partial<Record<Person, boolean>>;
  tick?: number;
}) {
  const pins = (tasks ?? jobs()).flatMap((task) => {
    const site = sites[task.id];
    return site ? [{ ...site, id: task.id, title: task.title, status: task.status, place: task.place }] : [];
  });
  const people = (Object.keys(names) as Person[]).flatMap<MapPerson>((person, index) => {
    if (!sharing?.[person]) return [];
    const phase = tick * 0.6 + index;
    return [{
      userId: person,
      name: names[person],
      initials: names[person].split(" ").map((word) => word[0]).join(""),
      lat: center.lat + index * 0.00015 + Math.sin(phase) * 0.00015,
      lng: center.lng + index * 0.00015 + Math.cos(phase) * 0.0002,
      accuracyM: 12,
      lastSeen: "Simulated live update",
      taskTitle: (tasks ?? []).find((task) => task.owner === person)?.title ?? null,
      stale: false,
    }];
  });

  return (
    <div className="rehearsalStreetMap">
      <RallyMap center={center} tasks={pins} people={people} />
      <span className="rehearsalMapLabel">Simulated pins · Rockaway Beach</span>
    </div>
  );
}
