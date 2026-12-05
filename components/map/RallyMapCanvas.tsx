"use client";

import type { LeafletMouseEvent } from "leaflet";
import L from "leaflet";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { RallyMapProps } from "./RallyMap";
import type { MapFocus, MapPerson, MapTask } from "./types";

const TASK_STATUS: Record<string, { color: string; label: string; icon: IconName }> = {
  open: { color: "#8b97a3", label: "Open", icon: "circle" },
  assigned: { color: "#3b82f6", label: "Assigned", icon: "person" },
  accepted: { color: "#3b82f6", label: "Accepted", icon: "person" },
  in_progress: { color: "#f5a524", label: "In progress", icon: "play" },
  submitted: { color: "#a855f7", label: "Submitted", icon: "camera" },
  verified: { color: "#22c55e", label: "Verified", icon: "check" },
  needs_help: { color: "#ef4444", label: "Needs help", icon: "alert" },
  cancelled: { color: "#64748b", label: "Cancelled", icon: "x" },
};

type IconName = "circle" | "person" | "play" | "camera" | "check" | "alert" | "x";

const ICONS: Record<IconName, string> = {
  circle: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7" fill="none" stroke="#fff" stroke-width="2"/></svg>`,
  person: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3" fill="#fff"/><path d="M6.2 19c1.1-3 3.1-4.5 5.8-4.5s4.7 1.5 5.8 4.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`,
  play: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polygon points="9,7 18,12 9,17" fill="#fff"/></svg>`,
  camera: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h3.2L9 6h6l1.8 2H20v10H4V8z" fill="none" stroke="#fff" stroke-width="2"/><circle cx="12" cy="13" r="3" fill="none" stroke="#fff" stroke-width="2"/></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 12.5 10 16.5 18 8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  alert: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4 21 20H3L12 4z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17" r="1" fill="#fff"/></svg>`,
  x: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 7 17 17M17 7 7 17" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>`,
};

const MAP_CSS = `
.rally-map,
.rally-map .leaflet-container {
  height: 100%;
  width: 100%;
  background: #0b1218;
}
.rally-map .leaflet-container {
  font-family: inherit;
}
.rally-map .leaflet-tile-pane {
  filter: grayscale(75%) saturate(75%);
}
.rally-map .leaflet-container img {
  max-width: none;
  max-height: none;
}
.rally-map .rally-divicon {
  background: transparent;
  border: none;
}
.rally-map .rally-pin,
.rally-map .rally-person {
  position: relative;
}
.rally-map .rally-pin {
  width: 28px;
  height: 28px;
}
.rally-map .rally-pin-dot,
.rally-map .rally-avatar {
  display: grid;
  place-items: center;
  border-radius: 999px;
}
.rally-map .rally-pin-dot {
  width: 28px;
  height: 28px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
}
.rally-map .rally-pin-dot svg {
  display: block;
}
.rally-map .rally-pin-label,
.rally-map .rally-person-name,
.rally-map .rally-mission-label {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  color: #f8fafc;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  text-shadow: 0 1px 2px #0b1218, 0 0 6px #0b1218;
}
.rally-map .rally-pin-label {
  top: 32px;
  opacity: 0;
  pointer-events: none;
}
.rally-map .rally-divicon:hover .rally-pin-label,
.rally-map .rally-divicon:focus-visible .rally-pin-label {
  opacity: 1;
}
.rally-map .rally-person {
  width: 40px;
  height: 40px;
}
.rally-map .rally-avatar {
  width: 40px;
  height: 40px;
  background: var(--color-sky-100, #e0f2fe);
  color: var(--color-ink, #152a3b);
  font-size: 14px;
  font-weight: 600;
  border: 2px solid #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
}
.rally-map .rally-person-name {
  top: 44px;
}
.rally-map .rally-mission {
  position: relative;
  width: 32px;
  height: 40px;
}
.rally-map .rally-mission-label {
  top: 42px;
}
.rally-map .rally-drop {
  animation: rally-drop 450ms ease-out both;
}
.rally-map .rally-pulse {
  animation: rally-pulse 1.5s ease-out infinite;
  box-shadow: 0 0 0 2px #fff, 0 0 0 4px #f5a524;
}
@keyframes rally-drop {
  from { opacity: 0; transform: translateY(-18px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes rally-pulse {
  0% { box-shadow: 0 0 0 2px #fff, 0 0 0 3px #f5a524; }
  100% { box-shadow: 0 0 0 2px #fff, 0 0 0 14px rgba(245, 165, 36, 0); }
}
.rally-map path.rally-accuracy-stale {
  opacity: 0.45;
}
.rally-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .rally-map .rally-drop,
  .rally-map .rally-pulse {
    animation: none;
  }
  .rally-map .rally-pulse {
    box-shadow: 0 0 0 2px #fff, 0 0 0 4px #f5a524;
  }
}
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isValidCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function taskVisual(status: string): { color: string; label: string; icon: IconName } {
  const known = TASK_STATUS[status];
  if (known) return known;
  const label = status.replaceAll("_", " ").trim();
  return { color: "#6b7280", label: label || "Unknown", icon: "circle" };
}

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first || "?";
}

function taskIcon(task: MapTask): L.DivIcon {
  const visual = taskVisual(task.status);
  const drop = task.drop ? " rally-drop" : "";
  const pulse = task.pulse ? " rally-pulse" : "";
  const label = escapeHtml(visual.label);
  return L.divIcon({
    className: "rally-divicon",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -18],
    html: `<div class="rally-pin${drop}" aria-label="${label}"><div class="rally-pin-dot${pulse}" style="background:${visual.color}">${ICONS[visual.icon]}</div><span class="rally-pin-label">${label}</span></div>`,
  });
}

function personIcon(person: MapPerson): L.DivIcon {
  const initials = escapeHtml(person.initials.trim() || "?");
  const name = escapeHtml(firstName(person.name));
  return L.divIcon({
    className: "rally-divicon",
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    popupAnchor: [0, -24],
    html: `<div class="rally-person" aria-label="${escapeHtml(person.name)}"><div class="rally-avatar">${initials}</div><span class="rally-person-name">${name}</span></div>`,
  });
}

function missionIcon(): L.DivIcon {
  return L.divIcon({
    className: "rally-divicon",
    iconSize: [32, 40],
    iconAnchor: [16, 38],
    popupAnchor: [0, -40],
    html: `<div class="rally-mission" aria-label="Mission pin"><svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40" aria-hidden="true" focusable="false"><path d="M16 2C9.4 2 4 7.3 4 13.8 4 22.2 16 38 16 38s12-15.8 12-24.2C28 7.3 22.6 2 16 2z" fill="#f8fafc" stroke="#155d79" stroke-width="2"/><circle cx="16" cy="14" r="4" fill="#155d79"/></svg><span class="rally-mission-label">Mission pin</span></div>`,
  });
}

const MISSION_ICON = missionIcon();

function TaskMarker({ task, onSelectTask }: { task: MapTask; onSelectTask?: (id: string) => void }) {
  const icon = useMemo(
    () => taskIcon(task),
    [task.status, task.pulse, task.drop],
  );
  const position = useMemo<[number, number]>(() => [task.lat, task.lng], [task.lat, task.lng]);
  const visual = taskVisual(task.status);

  return (
    <Marker
      position={position}
      icon={icon}
      eventHandlers={{
        click: () => {
          onSelectTask?.(task.id);
        },
      }}
    >
      <Popup>
        <div className="grid gap-1 text-sm leading-snug">
          <p className="text-xs font-semibold text-muted">{visual.label}</p>
          <p className="font-semibold text-ink">{task.title}</p>
          {task.place ? <p className="text-ink">{task.place}</p> : null}
          {task.detail ? <p className="text-muted">{task.detail}</p> : null}
        </div>
      </Popup>
    </Marker>
  );
}

function PersonMarker({ person }: { person: MapPerson }) {
  const icon = useMemo(() => personIcon(person), [person.initials, person.name]);
  const position = useMemo<[number, number]>(() => [person.lat, person.lng], [person.lat, person.lng]);
  const accuracy = Number.isFinite(person.accuracyM) && person.accuracyM > 0 ? person.accuracyM : null;

  return (
    <>
      {accuracy != null ? (
        <Circle
          center={position}
          radius={accuracy}
          interactive={false}
          pathOptions={{
            className: person.stale ? "rally-accuracy rally-accuracy-stale" : "rally-accuracy",
            color: "#38bdf8",
            weight: 1,
            fillColor: "#38bdf8",
            fillOpacity: 0.18,
            opacity: 1,
          }}
        />
      ) : null}
      <Marker position={position} icon={icon} opacity={person.stale ? 0.45 : 1} zIndexOffset={200}>
        <Popup>
          <div className="grid gap-1 text-sm leading-snug">
            <p className="font-semibold text-ink">{person.name}</p>
            <p className="text-ink">{person.taskTitle ? person.taskTitle : "No current task"}</p>
            <p className="text-ink">{person.lastSeen}</p>
            {Number.isFinite(person.accuracyM) ? (
              <p className="text-ink">{Math.round(person.accuracyM)} m</p>
            ) : null}
            {person.stale ? <p className="text-muted">Location is over 2 minutes old</p> : null}
          </div>
        </Popup>
      </Marker>
    </>
  );
}

function PickHandler({ onPick }: { onPick?: (lat: number, lng: number) => void }) {
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const handlers = useMemo(
    () => ({
      click(event: LeafletMouseEvent) {
        const pick = onPickRef.current;
        if (!pick) return;
        const target = event.originalEvent.target;
        if (
          target instanceof Element &&
          target.closest(".leaflet-marker-icon, .leaflet-popup, .leaflet-control")
        ) {
          return;
        }
        pick(event.latlng.lat, event.latlng.lng);
      },
    }),
    [],
  );

  useMapEvents(handlers);
  return null;
}

function MapView({ focus, points }: { focus?: MapFocus; points: [number, number][] }) {
  const map = useMap();
  const fitted = useRef(false);
  const flownToken = useRef<number | undefined>(undefined);
  const [layoutTick, setLayoutTick] = useState(0);

  useEffect(() => {
    const container = map.getContainer();
    const sync = () => {
      const before = map.getSize();
      map.invalidateSize();
      const after = map.getSize();
      if ((before.x === 0 || before.y === 0) && after.x > 0 && after.y > 0) {
        setLayoutTick((tick) => tick + 1);
      }
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => sync());
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    if (map.getSize().x === 0 || map.getSize().y === 0) return;
    const focused = Boolean(focus && isValidCoord(focus.lat, focus.lng));

    if (!fitted.current && points.length > 0 && flownToken.current === undefined && !focused) {
      fitted.current = true;
      if (points.length === 1) {
        map.setView(points[0], 15, { animate: false });
      } else {
        map.fitBounds(points, { padding: [48, 48], maxZoom: 16, animate: false });
      }
    }

    if (!focus || !isValidCoord(focus.lat, focus.lng)) return;
    if (flownToken.current === focus.token) return;
    flownToken.current = focus.token;
    fitted.current = true;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      map.setView([focus.lat, focus.lng], 17, { animate: false });
      return;
    }
    map.flyTo([focus.lat, focus.lng], 17);
  }, [map, points, focus, layoutTick]);

  return null;
}

export default function RallyMapCanvas({
  tasks,
  people,
  center,
  focus,
  onSelectTask,
  onPick,
  picked,
}: Omit<RallyMapProps, "className">) {
  const labelId = useId();
  const safeCenter = useMemo<[number, number]>(() => {
    if (isValidCoord(center.lat, center.lng)) return [center.lat, center.lng];
    return [0, 0];
  }, [center.lat, center.lng]);

  const points = useMemo(() => {
    const next: [number, number][] = [];
    for (const task of tasks) {
      if (isValidCoord(task.lat, task.lng)) next.push([task.lat, task.lng]);
    }
    for (const person of people) {
      if (isValidCoord(person.lat, person.lng)) next.push([person.lat, person.lng]);
    }
    if (picked && isValidCoord(picked.lat, picked.lng)) next.push([picked.lat, picked.lng]);
    return next;
  }, [tasks, people, picked]);

  const visibleTasks = tasks.filter((task) => isValidCoord(task.lat, task.lng));
  const visiblePeople = people.filter((person) => isValidCoord(person.lat, person.lng));
  const visiblePick = picked && isValidCoord(picked.lat, picked.lng) ? picked : null;

  return (
    <div className="rally-map relative h-full w-full" role="region" aria-labelledby={labelId}>
      <span id={labelId} className="rally-visually-hidden">
        Mission map
      </span>
      <style>{MAP_CSS}</style>
      <MapContainer
        center={safeCenter}
        zoom={13}
        zoomControl
        scrollWheelZoom
        className="h-full w-full"
        style={{ height: "100%", width: "100%", background: "#0b1218" }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <MapView focus={focus} points={points} />
        <PickHandler onPick={onPick} />
        {visiblePeople.map((person) => (
          <PersonMarker key={person.userId} person={person} />
        ))}
        {visibleTasks.map((task) => (
          <TaskMarker key={task.id} task={task} onSelectTask={onSelectTask} />
        ))}
        {visiblePick ? (
          <Marker position={[visiblePick.lat, visiblePick.lng]} icon={MISSION_ICON} zIndexOffset={500}>
            <Popup>
              <p className="text-sm font-semibold text-ink">Mission pin</p>
            </Popup>
          </Marker>
        ) : null}
      </MapContainer>
    </div>
  );
}
