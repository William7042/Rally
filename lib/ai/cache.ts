// In-memory TTL cache and per-host rate limiter for external data calls.
// Stored on globalThis so Next.js dev hot reloads keep the cache warm.

type Entry = { value: unknown; expires: number };

type Store = {
  entries: Map<string, Entry>;
  inflight: Map<string, Promise<unknown>>;
  queues: Map<string, Promise<void>>;
  last: Map<string, number>;
};

const KEY = "__rallyAiCache";
const holder = globalThis as unknown as Record<string, Store | undefined>;
const store: Store = holder[KEY] ?? (holder[KEY] = {
  entries: new Map(),
  inflight: new Map(),
  queues: new Map(),
  last: new Map(),
});

/** Minimum milliseconds between requests to each host. */
export const MIN_INTERVAL_MS: Record<string, number> = {
  "nominatim.openstreetmap.org": 1100,
  "overpass-api.de": 1000,
  "overpass.kumi.systems": 1000,
  "overpass.private.coffee": 1000,
  "router.project-osrm.org": 500,
};

/**
 * Returns a cached value or runs fn. Concurrent calls with the same key share one
 * promise. Only successful results are cached: return `{ cache: false }` semantics
 * are handled by `shouldCache`, and thrown errors are never cached.
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
  shouldCache: (value: T) => boolean = () => true,
): Promise<T> {
  const hit = store.entries.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  if (hit) store.entries.delete(key);

  const pending = store.inflight.get(key);
  if (pending) return pending as Promise<T>;

  const run = (async () => {
    try {
      const value = await fn();
      if (shouldCache(value)) store.entries.set(key, { value, expires: Date.now() + ttlMs });
      return value;
    } finally {
      store.inflight.delete(key);
    }
  })();
  store.inflight.set(key, run);
  return run;
}

/** Runs fn after waiting so requests to `host` stay at least its minimum interval apart. */
export function limited<T>(host: string, fn: () => Promise<T>): Promise<T> {
  const gap = MIN_INTERVAL_MS[host] ?? 0;
  if (gap === 0) return fn();

  const previous = store.queues.get(host) ?? Promise.resolve();
  const turn = previous.then(async () => {
    const wait = (store.last.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    store.last.set(host, Date.now());
  });
  // Keep the queue alive even if a caller's fn fails.
  store.queues.set(host, turn.catch(() => undefined));
  return turn.then(fn);
}

/** Clears all cached values and rate-limit state. For tests. */
export function resetCache(): void {
  store.entries.clear();
  store.inflight.clear();
  store.queues.clear();
  store.last.clear();
}
