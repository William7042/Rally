// Wrappers for the public data services the AI agents use.
// Every call times out after 8 s, sends a User-Agent, is cached and rate limited,
// and returns { ok: false, note: "not checked: ..." } on any failure. Values are
// only ever copied from responses, never invented.

import { cached, limited } from "./cache";
import { loadSaved, saveCopy } from "./saved";

/** saved_copy: true means the live service failed and this is the last good answer, from fetched_at. */
export type External<T> =
  | { ok: true; source: string; fetched_at: string; data: T; saved_copy?: true }
  | { ok: false; source: string; note: string };

export type LatLng = { lat: number; lng: number };

export const USER_AGENT =
  "Rally-hackathon/0.1 (volunteer coordination demo; contact via github.com/William7042/Rally)";
export const TIMEOUT_MS = 8000;

export const SOURCES = {
  geocode: "OpenStreetMap Nominatim",
  places: "OpenStreetMap Overpass",
  weather: "Open-Meteo",
  alerts: "National Weather Service",
  tides: "NOAA CO-OPS",
  route: "OSRM",
  declarations: "OpenFEMA",
  events: "NASA EONET",
} as const;

const HOUR = 60 * 60 * 1000;

class NotChecked extends Error {}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const key = (p: LatLng) => `${r4(p.lat)},${r4(p.lng)}`;

export function distanceM(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function getJson(url: string, init: RequestInit = {}, okStatuses: number[] = [], timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const host = new URL(url).host;
  return limited(host, async () => {
    const response = await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok && !okStatuses.includes(response.status)) {
      throw new NotChecked(`HTTP ${response.status}`);
    }
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      // Show the start of the reply so a blocked network (login page, HTML error) is easy to spot.
      // Overpass error pages carry the reason in "<strong>Error</strong>: …".
      const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const reason = plain.match(/Error\s*:\s*(.{1,120})/)?.[1] ?? plain.slice(0, 60);
      throw new NotChecked(`unreadable response from ${host}${reason ? `: "${reason}"` : " (empty)"}`);
    }
  });
}

function failure(error: unknown): string {
  if (error instanceof NotChecked) return error.message;
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  return "request failed";
}

/**
 * Runs a lookup with caching. With `keepCopy`, a good answer is also saved to disk,
 * and if the live service fails later the saved answer is returned, marked as a
 * saved copy with its original time. Only slow-changing data (places, routes,
 * geocoding) keeps copies; weather and alerts are always live or "not checked".
 */
async function run<T>(source: string, cacheKey: string, ttlMs: number, fn: () => Promise<T>, keepCopy = false): Promise<External<T>> {
  return cached<External<T>>(
    cacheKey,
    ttlMs,
    async () => {
      try {
        const data = await fn();
        const result = { ok: true as const, source, fetched_at: new Date().toISOString(), data };
        if (keepCopy) saveCopy(cacheKey, result);
        return result;
      } catch (error) {
        const saved = keepCopy ? loadSaved<{ fetched_at: string; data: T }>(cacheKey) : null;
        if (saved) return { ok: true, source, fetched_at: saved.fetched_at, data: saved.data, saved_copy: true };
        return { ok: false, source, note: `not checked: ${failure(error)}` };
      }
    },
    (result) => result.ok && !result.saved_copy,
  );
}

const num = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

// ---------------------------------------------------------------- geocode

export type GeocodeResult = { name: string; lat: number; lng: number };

export function geocode(query: string, near?: LatLng): Promise<External<GeocodeResult[]>> {
  const q = query.trim().slice(0, 300);
  const cacheKey = `geocode:${q.toLowerCase()}:${near ? key(near) : ""}`;
  return run(SOURCES.geocode, cacheKey, 24 * HOUR, async () => {
    const params = new URLSearchParams({ q, format: "jsonv2", limit: "5" });
    if (near) {
      const d = 0.3;
      params.set("viewbox", [near.lng - d, near.lat + d, near.lng + d, near.lat - d].map(r4).join(","));
      params.set("bounded", "0");
    }
    const body = await getJson(`https://nominatim.openstreetmap.org/search?${params}`);
    if (!Array.isArray(body)) throw new NotChecked("unreadable response");
    const results: GeocodeResult[] = [];
    for (const item of body as Record<string, unknown>[]) {
      const lat = num(item.lat);
      const lng = num(item.lon);
      if (lat === null || lng === null) continue;
      results.push({ name: String(item.display_name ?? item.name ?? q), lat, lng });
    }
    return results;
  }, true);
}

// ---------------------------------------------------------------- places

export type PlaceKind =
  | "shelter" | "food_bank" | "toilets" | "parking" | "waste_bins" | "recycling"
  | "drinking_water" | "beach" | "community_centre" | "hospital";

export const PLACE_KINDS: PlaceKind[] = [
  "shelter", "food_bank", "toilets", "parking", "waste_bins", "recycling",
  "drinking_water", "beach", "community_centre", "hospital",
];

const PLACE_FILTERS: Record<PlaceKind, string[]> = {
  shelter: ['["amenity"="social_facility"]["social_facility"="shelter"]'],
  food_bank: ['["amenity"="social_facility"]["social_facility"="food_bank"]', '["amenity"="food_bank"]'],
  toilets: ['["amenity"="toilets"]'],
  parking: ['["amenity"="parking"]'],
  waste_bins: ['["amenity"~"^(waste_basket|waste_disposal)$"]'],
  recycling: ['["amenity"="recycling"]'],
  drinking_water: ['["amenity"="drinking_water"]'],
  beach: ['["natural"="beach"]'],
  community_centre: ['["amenity"="community_centre"]'],
  hospital: ['["amenity"="hospital"]'],
};

function classify(tags: Record<string, string>, wanted: PlaceKind[]): PlaceKind | null {
  const a = tags.amenity;
  const sf = tags.social_facility;
  const match: Record<PlaceKind, boolean> = {
    shelter: a === "social_facility" && sf === "shelter",
    food_bank: a === "food_bank" || (a === "social_facility" && sf === "food_bank"),
    toilets: a === "toilets",
    parking: a === "parking",
    waste_bins: a === "waste_basket" || a === "waste_disposal",
    recycling: a === "recycling",
    drinking_water: a === "drinking_water",
    beach: tags.natural === "beach",
    community_centre: a === "community_centre",
    hospital: a === "hospital",
  };
  return wanted.find((kind) => match[kind]) ?? null;
}

const NOMINATIM_SEARCH: Partial<Record<PlaceKind, { q: string; types: string[]; name?: RegExp }>> = {
  // amenity=shelter in OSM is a bus or weather shelter, so only social facilities named like a shelter count.
  shelter: { q: "homeless shelter", types: ["social_facility"], name: /shelter|mission|refuge|housing|haven/i },
  food_bank: { q: "food bank", types: ["food_bank", "social_facility"], name: /food|pantry|bank|kitchen/i },
  community_centre: { q: "community centre", types: ["community_centre"] },
  toilets: { q: "toilets", types: ["toilets"] },
  parking: { q: "parking", types: ["parking"] },
  recycling: { q: "recycling", types: ["recycling"] },
  drinking_water: { q: "drinking water", types: ["drinking_water"] },
  beach: { q: "beach", types: ["beach"] },
  hospital: { q: "hospital", types: ["hospital"] },
};

async function nominatimPlaces(center: LatLng, kinds: PlaceKind[], radius: number): Promise<Place[] | null> {
  const dLat = radius / 111_000;
  const dLng = radius / (111_000 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  const viewbox = [center.lng - dLng, center.lat + dLat, center.lng + dLng, center.lat - dLat].map(r4).join(",");
  const places: Place[] = [];
  let answered = false;
  for (const kind of kinds.filter((k) => NOMINATIM_SEARCH[k]).slice(0, 4)) {
    const spec = NOMINATIM_SEARCH[kind]!;
    const params = new URLSearchParams({ q: spec.q, format: "jsonv2", limit: "8", viewbox, bounded: "1" });
    const body = await getJson(`https://nominatim.openstreetmap.org/search?${params}`, {}, [], 4000).catch(() => null);
    if (!Array.isArray(body)) continue;
    answered = true;
    for (const item of body as Record<string, unknown>[]) {
      const lat = num(item.lat);
      const lng = num(item.lon);
      const type = String(item.type ?? "");
      const name = typeof item.name === "string" && item.name ? item.name : null;
      if (lat === null || lng === null || !spec.types.includes(type)) continue;
      if (spec.name && !(name && spec.name.test(name))) continue;
      const distance_m = Math.round(distanceM(center, { lat, lng }));
      if (distance_m > radius) continue;
      places.push({ kind, name, lat, lng, osm_id: `${item.osm_type ?? "osm"}/${item.osm_id ?? ""}`, distance_m, via: "Nominatim search" });
    }
  }
  return answered ? mixKinds(places) : null;
}

/** Nearest first, at most 4 of each kind, so common things (fountains, bins) can't crowd out shelters. */
function mixKinds(places: Place[]): Place[] {
  const perKind = new Map<string, number>();
  return places
    .sort((a, b) => a.distance_m - b.distance_m)
    .filter((p) => {
      const n = perKind.get(p.kind) ?? 0;
      perKind.set(p.kind, n + 1);
      return n < 4;
    })
    .slice(0, 15);
}

export const OVERPASS_SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** via is set when the backup search (Nominatim) found the place because every Overpass server failed. */
export type Place = { kind: PlaceKind; name: string | null; lat: number; lng: number; osm_id: string; distance_m: number; via?: "Nominatim search" };

export function findPlaces(input: LatLng & { radius_m: number; kinds: PlaceKind[] }): Promise<External<Place[]>> {
  const kinds = [...new Set(input.kinds)].filter((k) => k in PLACE_FILTERS).sort();
  const radius = Math.round(Math.min(5000, Math.max(50, input.radius_m || 1000)));
  const cacheKey = `places:${key(input)}:${radius}:${kinds.join(",")}`;
  return run(SOURCES.places, cacheKey, HOUR, async () => {
    if (kinds.length === 0) throw new NotChecked("no place kinds requested");
    const around = `(around:${radius},${r4(input.lat)},${r4(input.lng)})`;
    const parts = kinds.flatMap((kind) => PLACE_FILTERS[kind].map((f) => `nwr${f}${around};`));
    const query = `[out:json][timeout:7];(${parts.join("")});out center 40;`;
    // The main Overpass server is often busy, so try the backups in turn (4 s each).
    let body: { elements?: unknown } | undefined;
    let lastError: unknown;
    for (const server of OVERPASS_SERVERS) {
      try {
        body = (await getJson(server, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ data: query }).toString(),
        }, [], 4000)) as { elements?: unknown };
        if (Array.isArray(body?.elements)) break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!body) {
      // Last resort: Nominatim's search, one kind at a time, inside the search circle.
      const backup = await nominatimPlaces(input, kinds, radius).catch(() => null);
      if (backup) return backup;
      throw lastError instanceof NotChecked
        ? new NotChecked(`all ${OVERPASS_SERVERS.length} map servers and the backup search failed; last: ${lastError.message}`)
        : lastError;
    }
    if (!Array.isArray(body?.elements)) throw new NotChecked("unreadable response");

    const places: Place[] = [];
    for (const el of body.elements as Record<string, unknown>[]) {
      const tags = (el.tags ?? {}) as Record<string, string>;
      const kind = classify(tags, kinds);
      if (!kind) continue;
      const center = (el.center ?? {}) as Record<string, unknown>;
      const lat = num(el.lat) ?? num(center.lat);
      const lng = num(el.lon) ?? num(center.lon);
      if (lat === null || lng === null) continue;
      places.push({
        kind,
        name: tags.name ?? null,
        lat,
        lng,
        osm_id: `${el.type}/${el.id}`,
        distance_m: Math.round(distanceM(input, { lat, lng })),
      });
    }
    return mixKinds(places);
  }, true);
}

// ---------------------------------------------------------------- weather

export type WeatherHour = {
  time: string;
  temp_c: number | null;
  precip_prob: number | null;
  precip_mm: number | null;
  wind_kmh: number | null;
  code: number | null;
};
export type Weather = { hours: WeatherHour[]; summary: string };

function summarizeWeather(hours: WeatherHour[]): string {
  const vals = (pick: (h: WeatherHour) => number | null) =>
    hours.map(pick).filter((v): v is number => v !== null);
  const temps = vals((h) => h.temp_c);
  const probs = vals((h) => h.precip_prob);
  const winds = vals((h) => h.wind_kmh);
  const parts: string[] = [];
  if (temps.length) {
    const lo = Math.round(Math.min(...temps));
    const hi = Math.round(Math.max(...temps));
    parts.push(lo === hi ? `${lo}°C` : `${lo}–${hi}°C`);
  }
  if (probs.length) parts.push(`rain chance up to ${Math.round(Math.max(...probs))}%`);
  if (winds.length) parts.push(`wind up to ${Math.round(Math.max(...winds))} km/h`);
  return parts.join(", ") || "no hourly values returned";
}

export function getWeather(input: LatLng & { start: string; end: string }): Promise<External<Weather>> {
  const start = new Date(input.start);
  const end = new Date(input.end);
  const hourKey = (d: Date) => (Number.isNaN(d.getTime()) ? "x" : d.toISOString().slice(0, 13));
  const cacheKey = `weather:${key(input)}:${hourKey(start)}:${hourKey(end)}`;
  return run(SOURCES.weather, cacheKey, 30 * 60 * 1000, async () => {
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      throw new NotChecked("invalid time window");
    }
    const params = new URLSearchParams({
      latitude: String(r4(input.lat)),
      longitude: String(r4(input.lng)),
      hourly: "temperature_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code",
      timezone: "UTC",
      start_date: start.toISOString().slice(0, 10),
      end_date: end.toISOString().slice(0, 10),
    });
    const body = (await getJson(`https://api.open-meteo.com/v1/forecast?${params}`)) as {
      hourly?: Record<string, unknown[]>;
    };
    const h = body?.hourly;
    if (!h || !Array.isArray(h.time)) throw new NotChecked("unreadable response");

    const from = Math.floor(start.getTime() / HOUR) * HOUR;
    const hours: WeatherHour[] = [];
    h.time.forEach((t, i) => {
      const time = new Date(`${String(t)}Z`);
      if (Number.isNaN(time.getTime()) || time.getTime() < from || time > end) return;
      hours.push({
        time: time.toISOString(),
        temp_c: num(h.temperature_2m?.[i]),
        precip_prob: num(h.precipitation_probability?.[i]),
        precip_mm: num(h.precipitation?.[i]),
        wind_kmh: num(h.wind_speed_10m?.[i]),
        code: num(h.weather_code?.[i]),
      });
    });
    if (hours.length === 0) throw new NotChecked("no forecast for that time");
    const kept = hours.slice(0, 24);
    return { hours: kept, summary: summarizeWeather(kept) };
  });
}

// ---------------------------------------------------------------- alerts

export type Alert = { event: string; severity: string; headline: string | null; ends: string | null };

export function getAlerts(input: LatLng): Promise<External<Alert[]>> {
  return run(SOURCES.alerts, `alerts:${key(input)}`, 10 * 60 * 1000, async () => {
    let body: { features?: unknown };
    try {
      body = (await getJson(`https://api.weather.gov/alerts/active?point=${r4(input.lat)},${r4(input.lng)}`, {
        headers: { Accept: "application/geo+json" },
      })) as { features?: unknown };
    } catch (error) {
      if (error instanceof NotChecked && /HTTP (400|404)/.test(error.message)) {
        throw new NotChecked("alerts only cover the US");
      }
      throw error;
    }
    if (!Array.isArray(body?.features)) throw new NotChecked("unreadable response");
    return (body.features as { properties?: Record<string, unknown> }[]).map(({ properties: p = {} }) => ({
      event: String(p.event ?? "Unknown alert"),
      severity: String(p.severity ?? "Unknown"),
      headline: typeof p.headline === "string" ? p.headline : null,
      ends: typeof p.ends === "string" ? p.ends : typeof p.expires === "string" ? p.expires : null,
    }));
  });
}

// ---------------------------------------------------------------- tides

export type TideEvent = { time: string; type: "H" | "L"; height_m: number };
export type Tides = { station: string; station_name: string; distance_km: number; highs_lows: TideEvent[] };
type Station = { id: string; name: string; lat: number; lng: number };

function tideStations(): Promise<External<Station[]>> {
  return run(SOURCES.tides, "tides:stations", 24 * HOUR, async () => {
    const body = (await getJson(
      "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions",
    )) as { stations?: unknown };
    if (!Array.isArray(body?.stations)) throw new NotChecked("unreadable response");
    const stations: Station[] = [];
    for (const s of body.stations as Record<string, unknown>[]) {
      const lat = num(s.lat);
      const lng = num(s.lng);
      if (lat === null || lng === null || s.id == null) continue;
      stations.push({ id: String(s.id), name: String(s.name ?? s.id), lat, lng });
    }
    return stations;
  });
}

const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

export function getTides(input: LatLng & { date: string }): Promise<External<Tides>> {
  const day = new Date(input.date);
  const cacheKey = `tides:${key(input)}:${Number.isNaN(day.getTime()) ? "x" : ymd(day)}`;
  return run(SOURCES.tides, cacheKey, 6 * HOUR, async () => {
    if (Number.isNaN(day.getTime())) throw new NotChecked("invalid date");
    const list = await tideStations();
    if (!list.ok) throw new NotChecked(list.note.replace(/^not checked: /, "station list "));
    let best: Station | null = null;
    let bestM = Infinity;
    for (const s of list.data) {
      const d = distanceM(input, s);
      if (d < bestM) {
        bestM = d;
        best = s;
      }
    }
    if (!best || bestM > 50_000) throw new NotChecked("no tide station within 50 km");

    const next = new Date(day.getTime() + 24 * HOUR);
    const params = new URLSearchParams({
      product: "predictions",
      interval: "hilo",
      datum: "MLLW",
      units: "metric",
      time_zone: "gmt",
      format: "json",
      station: best.id,
      begin_date: ymd(day),
      end_date: ymd(next),
      application: "Rally-hackathon",
    });
    const body = (await getJson(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${params}`)) as {
      predictions?: unknown;
      error?: unknown;
    };
    if (!Array.isArray(body?.predictions)) throw new NotChecked("no tide predictions returned");
    const highs_lows: TideEvent[] = [];
    for (const p of body.predictions as Record<string, unknown>[]) {
      const height = num(p.v);
      const time = new Date(`${String(p.t).replace(" ", "T")}:00Z`);
      if (height === null || Number.isNaN(time.getTime()) || (p.type !== "H" && p.type !== "L")) continue;
      highs_lows.push({ time: time.toISOString(), type: p.type, height_m: height });
    }
    return {
      station: best.id,
      station_name: best.name,
      distance_km: Math.round(bestM / 100) / 10,
      highs_lows,
    };
  });
}

// ---------------------------------------------------------------- disasters

export type Declaration = {
  disaster_number: number; title: string; incident_type: string; declaration_type: string;
  declared: string; incident_end: string | null; area: string;
};
export type Declarations = { state: string; county: string | null; declarations: Declaration[] };

/** Federal disaster declarations from the last 12 months for the point's county (or statewide). */
export function getDeclarations(input: LatLng): Promise<External<Declarations>> {
  return run(SOURCES.declarations, `fema:${key(input)}`, 6 * HOUR, async () => {
    // FEMA lists declarations by state and county, so find those first (Nominatim reverse).
    const where = (await getJson(`https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({
      lat: String(r4(input.lat)), lon: String(r4(input.lng)), format: "jsonv2", zoom: "10",
    })}`)) as { address?: Record<string, string> };
    const code = where?.address?.["ISO3166-2-lvl4"] ?? "";
    if (!/^US-[A-Z]{2}$/.test(code)) throw new NotChecked("FEMA declarations only cover the US");
    const state = code.slice(3);
    const county = where.address?.county?.replace(/\s+(County|Parish|Borough|Census Area)$/i, "") ?? null;
    const since = new Date(Date.now() - 365 * 24 * HOUR).toISOString();
    const params = new URLSearchParams({
      $filter: `state eq '${state}' and declarationDate ge '${since}'`,
      $orderby: "declarationDate desc",
      $top: "200",
      $select: "disasterNumber,declarationTitle,incidentType,declarationType,declarationDate,incidentEndDate,designatedArea",
    });
    const body = (await getJson(`https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?${params}`)) as {
      DisasterDeclarationsSummaries?: Record<string, unknown>[];
    };
    if (!Array.isArray(body?.DisasterDeclarationsSummaries)) throw new NotChecked("unreadable response");
    const seen = new Set<number>();
    const declarations: Declaration[] = [];
    for (const d of body.DisasterDeclarationsSummaries) {
      const area = String(d.designatedArea ?? "");
      const here = area === "Statewide" || (county !== null && area.toLowerCase().startsWith(`${county.toLowerCase()} (`));
      const number = Number(d.disasterNumber);
      if (!here || seen.has(number)) continue;
      seen.add(number);
      declarations.push({
        disaster_number: number, title: String(d.declarationTitle ?? ""), incident_type: String(d.incidentType ?? ""),
        declaration_type: String(d.declarationType ?? ""), declared: String(d.declarationDate ?? ""),
        incident_end: d.incidentEndDate ? String(d.incidentEndDate) : null, area,
      });
    }
    return { state, county, declarations: declarations.slice(0, 5) };
  });
}

export type NaturalEvent = { title: string; category: string; date: string; lat: number; lng: number; distance_km: number; link: string };

/** Open natural events (storms, floods, wildfires…) tracked by NASA EONET within radius_km in the last 30 days. */
export function getNaturalEvents(input: LatLng & { radius_km?: number }): Promise<External<NaturalEvent[]>> {
  const radius = Math.min(1000, Math.max(25, input.radius_km ?? 300));
  return run(SOURCES.events, `eonet:${key(input)}:${radius}`, HOUR, async () => {
    const dLat = radius / 111;
    const dLng = radius / (111 * Math.max(0.2, Math.cos((input.lat * Math.PI) / 180)));
    // bbox is the upper-left corner then the lower-right corner: min lon, max lat, max lon, min lat.
    const bbox = [input.lng - dLng, input.lat + dLat, input.lng + dLng, input.lat - dLat].map(r4).join(",");
    const body = (await getJson(`https://eonet.gsfc.nasa.gov/api/v3/events?${new URLSearchParams({ status: "open", days: "30", bbox })}`)) as {
      events?: Record<string, unknown>[];
    };
    if (!Array.isArray(body?.events)) throw new NotChecked("unreadable response");
    const events: NaturalEvent[] = [];
    for (const e of body.events) {
      const geometry = Array.isArray(e.geometry) ? (e.geometry as Record<string, unknown>[]) : [];
      const latest = geometry.at(-1);
      const coords = latest?.coordinates as unknown;
      // Points are [lon, lat]; for polygons use the first vertex.
      const point = Array.isArray(coords) && typeof coords[0] === "number" ? coords
        : Array.isArray(coords) && Array.isArray(coords[0]) && Array.isArray((coords[0] as unknown[])[0]) ? (coords[0] as unknown[][])[0]
        : null;
      const lng = num(point?.[0]);
      const lat = num(point?.[1]);
      if (lat === null || lng === null) continue;
      const categories = Array.isArray(e.categories) ? (e.categories as { title?: string }[]) : [];
      events.push({
        title: String(e.title ?? ""), category: categories.map((c) => c.title).filter(Boolean).join(", "),
        date: String(latest?.date ?? ""), lat, lng, distance_km: Math.round(distanceM(input, { lat, lng }) / 1000),
        link: String(e.link ?? ""),
      });
    }
    return events.sort((a, b) => a.distance_km - b.distance_km).slice(0, 8);
  });
}

// ---------------------------------------------------------------- route

export type RouteMode = "driving" | "cycling" | "walking";
export type Route = { distance_km: number; minutes: number; path: [number, number][] };

export function getRoute(input: { from: LatLng; to: LatLng; mode: RouteMode }): Promise<External<Route>> {
  const mode: RouteMode = ["driving", "cycling", "walking"].includes(input.mode) ? input.mode : "driving";
  const cacheKey = `route:${mode}:${key(input.from)}:${key(input.to)}`;
  return run(SOURCES.route, cacheKey, HOUR, async () => {
    const coords = `${r4(input.from.lng)},${r4(input.from.lat)};${r4(input.to.lng)},${r4(input.to.lat)}`;
    const body = (await getJson(
      `https://router.project-osrm.org/route/v1/${mode}/${coords}?overview=simplified&geometries=geojson`,
    )) as { code?: string; routes?: { distance?: unknown; duration?: unknown; geometry?: { coordinates?: unknown } }[] };
    const route = body?.routes?.[0];
    const distance = num(route?.distance);
    const duration = num(route?.duration);
    if (body?.code !== "Ok" || !route || distance === null || duration === null) {
      throw new NotChecked(body?.code && body.code !== "Ok" ? `no route (${body.code})` : "unreadable response");
    }
    const raw = Array.isArray(route.geometry?.coordinates) ? (route.geometry.coordinates as unknown[]) : [];
    const pts = raw
      .filter((c): c is [number, number] => Array.isArray(c) && num(c[0]) !== null && num(c[1]) !== null)
      .map(([lng, lat]) => [lat, lng] as [number, number]);
    const step = Math.max(1, Math.ceil(pts.length / 100));
    const path = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).slice(0, 100);
    return {
      distance_km: Math.round(distance / 100) / 10,
      minutes: Math.round(duration / 60),
      path,
    };
  }, true);
}

// ---------------------------------------------------------------- log text

const LABELS: Record<string, string> = {
  [SOURCES.geocode]: "Place search",
  [SOURCES.places]: "Nearby places",
  [SOURCES.weather]: "Weather",
  [SOURCES.alerts]: "Weather alerts",
  [SOURCES.tides]: "Tides",
  [SOURCES.route]: "Route",
  [SOURCES.declarations]: "Disaster declarations",
  [SOURCES.events]: "Natural events",
};

/** One plain-English line for the activity log. */
export function describeExternal(r: External<unknown>): string {
  const label = LABELS[r.source] ?? "Data";
  if (!r.ok) return `${label} not checked: ${r.note.replace(/^not checked: /, "")}`;
  if (r.saved_copy) {
    const when = new Date(r.fetched_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: process.env.RALLY_TIMEZONE || "America/New_York" });
    return `${describeExternal({ ...r, saved_copy: undefined })} (live service down; saved copy from ${when})`;
  }
  const data = r.data as unknown;
  let detail = "";
  switch (r.source) {
    case SOURCES.geocode: {
      const list = data as GeocodeResult[];
      detail = list.length ? `found ${list[0].name}` : "no matches";
      break;
    }
    case SOURCES.places: {
      const list = data as Place[];
      const counts = new Map<string, number>();
      for (const p of list) counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
      detail = list.length
        ? `found ${[...counts].map(([k, n]) => `${n} ${k.replaceAll("_", " ")}`).join(", ")}`
        : "nothing found nearby";
      if (list.some((p) => p.via)) detail += " (map servers busy; found with Nominatim search instead)";
      break;
    }
    case SOURCES.weather:
      detail = (data as Weather).summary;
      break;
    case SOURCES.declarations: {
      const d = data as Declarations;
      const where = d.county ? `${d.county} County, ${d.state}` : d.state;
      detail = d.declarations.length
        ? `${d.declarations.length} federal declaration${d.declarations.length > 1 ? "s" : ""} for ${where} in the last 12 months; latest: ${d.declarations[0].title} (${d.declarations[0].declared.slice(0, 10)})`
        : `no federal disaster declarations for ${where} in the last 12 months`;
      break;
    }
    case SOURCES.events: {
      const list = data as NaturalEvent[];
      detail = list.length
        ? `${list.length} open event${list.length > 1 ? "s" : ""} nearby; closest: ${list[0].title} (${list[0].distance_km} km)`
        : "no open natural events nearby";
      break;
    }
    case SOURCES.alerts: {
      const list = data as Alert[];
      detail = list.length ? `${list.length} active: ${list.map((a) => a.event).join(", ")}` : "no active alerts";
      break;
    }
    case SOURCES.tides: {
      const t = data as Tides;
      detail = `${t.station_name} (${t.distance_km} km away), ${t.highs_lows.length} highs and lows`;
      break;
    }
    case SOURCES.route: {
      const route = data as Route;
      detail = `${route.distance_km} km, about ${route.minutes} min`;
      break;
    }
  }
  return `Checked ${label.toLowerCase()} (${r.source}): ${detail}`;
}
