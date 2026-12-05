import type { Assignment, MissionType, Task, TaskStatus, Transport, Lifting } from "@/lib/types";

export const DEFAULT_CENTER = { lat: 40.728, lng: -73.994 };
export const MISSION_TYPES: MissionType[] = ["food", "cleanup", "relief", "custom"];

const TASK_RANK: TaskStatus[] = ["in_progress", "needs_help", "accepted", "assigned"];

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "Something went wrong.";
}

export function showSimulated(...parts: Array<string | undefined>): boolean {
  if (process.env.NEXT_PUBLIC_MOCK === "1") return true;
  return parts.some((part) => part?.includes("Simulated"));
}

export function needsSignIn(message: string): boolean {
  return /sign in/i.test(message);
}

export function typeLabel(type: MissionType): string {
  if (type === "food") return "Food";
  if (type === "cleanup") return "Cleanup";
  if (type === "relief") return "Relief";
  return "Custom";
}

export function roleLabel(role: "organizer" | "member"): string {
  return role === "organizer" ? "Organizer" : "Member";
}

export function transportLabel(transport: Transport): string {
  if (transport === "bike") return "Bike";
  if (transport === "car") return "Car";
  if (transport === "truck") return "Truck";
  return "No vehicle";
}

export function liftingLabel(lifting: Lifting): string {
  if (lifting === "light") return "Light lifting";
  if (lifting === "heavy") return "Heavy lifting";
  return "No lifting";
}

export function initials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

export function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Time not set";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatWindow(start: string, end: string): string {
  return `${formatStamp(start)} – ${formatStamp(end)}`;
}

export function formatTaskWhen(start: string, minutes: number): string {
  if (!start) return "Time not set";
  return `${formatStamp(start)} · ${minutes} min`;
}

export function formatLastSeen(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "time unknown";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 min ago" : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours === 1 ? "1 hr ago" : `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export function isStale(iso: string, now = Date.now()): boolean {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return true;
  return now - then > 2 * 60 * 1000;
}

export function currentTaskTitle(userId: string, tasks: Task[], assignments: Assignment[]): string | null {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const matches: Task[] = [];
  for (const assignment of assignments) {
    if (assignment.user_id !== userId || assignment.status === "declined") continue;
    const task = tasksById.get(assignment.task_id);
    if (!task || task.status === "cancelled" || task.status === "verified") continue;
    matches.push(task);
  }
  const rank = (status: TaskStatus) => {
    const index = TASK_RANK.indexOf(status);
    return index === -1 ? TASK_RANK.length : index;
  };
  matches.sort((a, b) => rank(a.status) - rank(b.status));
  return matches[0]?.title ?? null;
}

export function requirementText(
  requires: { transport: Transport; lifting: Lifting; certs: string[] },
  proofNeeded: boolean,
): string {
  const parts = [
    requires.transport === "none" ? "No vehicle required" : `Vehicle: ${transportLabel(requires.transport)}`,
    requires.lifting === "none" ? "No lifting required" : `Lifting: ${liftingLabel(requires.lifting)}`,
  ];
  if (requires.certs.length > 0) parts.push(`Certificates: ${requires.certs.join(", ")}`);
  parts.push(proofNeeded ? "Photo proof needed" : "No photo required");
  return parts.join(" · ");
}

export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
