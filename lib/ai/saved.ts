// Saved copies of slow-changing lookups (places, routes, geocoding), kept on disk
// so a demo still has its map data if a public service goes down on stage.
// Each copy keeps the time it was fetched, and is shown as a saved copy.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Saved = Record<string, { fetched_at: string; data: unknown }>;

const file = () => process.env.RALLY_SAVED_DATA || path.join(process.cwd(), ".rally", "saved-lookups.json");
// Tests run offline on purpose; saved copies would hide "not checked" results.
const enabled = () =>
  process.env.RALLY_SAVED_DATA !== "off" && (!process.env.NODE_TEST_CONTEXT || Boolean(process.env.RALLY_SAVED_DATA));

const holder = globalThis as unknown as { __rallySaved?: Saved };

function load(): Saved {
  if (holder.__rallySaved) return holder.__rallySaved;
  try {
    holder.__rallySaved = existsSync(file()) ? (JSON.parse(readFileSync(file(), "utf8")) as Saved) : {};
  } catch {
    holder.__rallySaved = {};
  }
  return holder.__rallySaved;
}

export function loadSaved<T>(key: string): T | null {
  if (!enabled()) return null;
  return (load()[key] as T | undefined) ?? null;
}

let pending: ReturnType<typeof setTimeout> | undefined;
export function saveCopy(key: string, value: { fetched_at: string; data: unknown }) {
  if (!enabled()) return;
  load()[key] = { fetched_at: value.fetched_at, data: value.data };
  const target = file(); // decided now, not when the write runs
  clearTimeout(pending);
  pending = setTimeout(() => {
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, JSON.stringify(load(), null, 1));
    } catch {
      // Read-only hosting (e.g. Vercel): copies stay in memory only.
    }
  }, 500);
}

export function savedCount(): number {
  return enabled() ? Object.keys(load()).length : 0;
}
