import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { resetCache } from "./cache";
import { cached, limited } from "./cache";
import { describeExternal, geocode, getAlerts, getRoute, getWeather, USER_AGENT } from "./external";

type Call = { url: string; init?: RequestInit; at: number };
const realFetch = globalThis.fetch;
let calls: Call[] = [];

function stub(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init, at: Date.now() });
    return handler(url, init);
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => resetCache());
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("weather parses hours inside the window and summarizes them", async () => {
  stub(() =>
    json({
      hourly: {
        time: ["2026-12-05T14:00", "2026-12-05T15:00", "2026-12-05T16:00", "2026-12-05T19:00"],
        temperature_2m: [8.2, 9.4, 11.6, 5],
        precipitation_probability: [10, 40, 20, 90],
        precipitation: [0, 0.2, 0, 3],
        wind_speed_10m: [12, 22.4, 15, 40],
        weather_code: [1, 61, 2, 63],
      },
    }),
  );
  const r = await getWeather({ lat: 40.728, lng: -73.994, start: "2026-12-05T15:00:00Z", end: "2026-12-05T17:00:00Z" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.source, "Open-Meteo");
  assert.deepEqual(r.data.hours.map((h) => h.time), ["2026-12-05T15:00:00.000Z", "2026-12-05T16:00:00.000Z"]);
  assert.equal(r.data.summary, "9–12°C, rain chance up to 40%, wind up to 22 km/h");
  assert.match(describeExternal(r), /^Checked weather \(Open-Meteo\): 9–12°C/);
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers["User-Agent"], USER_AGENT);
  assert.ok(calls[0].init?.signal, "request carries a timeout signal");
});

test("route parses distance, minutes and flips coordinates to [lat, lng]", async () => {
  stub(() =>
    json({
      code: "Ok",
      routes: [{ distance: 4321, duration: 600, geometry: { coordinates: [[-73.99, 40.72], [-73.98, 40.73]] } }],
    }),
  );
  const r = await getRoute({ from: { lat: 40.72, lng: -73.99 }, to: { lat: 40.73, lng: -73.98 }, mode: "driving" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.data, { distance_km: 4.3, minutes: 10, path: [[40.72, -73.99], [40.73, -73.98]] });
  assert.match(calls[0].url, /route\/v1\/driving\/-73\.99,40\.72;-73\.98,40\.73/);
});

test("HTTP errors become 'not checked' and are not cached", async () => {
  stub(() => json({ error: "busy" }, 503));
  const from = { lat: 1, lng: 1 };
  const to = { lat: 1.01, lng: 1.01 };
  const r = await getRoute({ from, to, mode: "driving" });
  assert.deepEqual(r, { ok: false, source: "OSRM", note: "not checked: HTTP 503" });
  assert.equal(describeExternal(r), "Route not checked: HTTP 503");
  await getRoute({ from, to, mode: "driving" });
  assert.equal(calls.length, 2, "failure was retried, not served from cache");
});

test("timeouts become 'not checked: timeout'", async () => {
  stub(() => {
    throw new DOMException("The operation timed out.", "TimeoutError");
  });
  const r = await getWeather({ lat: 1, lng: 1, start: "2026-12-05T15:00:00Z", end: "2026-12-05T16:00:00Z" });
  assert.deepEqual(r, { ok: false, source: "Open-Meteo", note: "not checked: timeout" });
});

test("alerts outside the US say so", async () => {
  stub(() => json({ title: "Invalid Parameter" }, 400));
  const r = await getAlerts({ lat: 51.5, lng: -0.12 });
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.equal(r.note, "not checked: alerts only cover the US");
});

test("cache hit avoids a second fetch, and concurrent calls share one request", async () => {
  stub(() => json({ code: "Ok", routes: [{ distance: 1000, duration: 120, geometry: { coordinates: [] } }] }));
  const args = { from: { lat: 2, lng: 2 }, to: { lat: 2.01, lng: 2.01 }, mode: "driving" as const };
  const [a, b] = await Promise.all([getRoute(args), getRoute(args)]);
  const c = await getRoute(args);
  assert.equal(calls.length, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
});

test("Nominatim requests are spaced at least 1.1 s apart", async () => {
  stub(() => json([{ display_name: "Somewhere", lat: "40.7", lon: "-74.0" }]));
  const [first, second] = await Promise.all([geocode("food bank A"), geocode("food bank B")]);
  assert.equal(first.ok && second.ok, true);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].at - calls[0].at >= 1050, `gap was ${calls[1].at - calls[0].at} ms`);
});

test("cached() does not store thrown errors", async () => {
  let n = 0;
  const fail = async () => {
    n += 1;
    throw new Error("boom");
  };
  await assert.rejects(cached("k", 1000, fail));
  await assert.rejects(cached("k", 1000, fail));
  assert.equal(n, 2);
});

test("limited() keeps running after a failed call", async () => {
  await assert.rejects(limited("router.project-osrm.org", async () => { throw new Error("x"); }));
  assert.equal(await limited("router.project-osrm.org", async () => 7), 7);
});

test("places: a busy main Overpass server falls through to a backup", async () => {
  const { findPlaces, OVERPASS_SERVERS } = await import("./external");
  const { resetCache } = await import("./cache");
  resetCache();
  const hosts: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    hosts.push(new URL(u).host);
    if (u === OVERPASS_SERVERS[0]) return new Response("busy", { status: 502 });
    return Response.json({ elements: [{ type: "node", id: 1, lat: 40.7201, lon: -73.9871, tags: { amenity: "social_facility", social_facility: "shelter", name: "Test Shelter" } }] });
  }) as typeof fetch;
  try {
    const r = await findPlaces({ lat: 40.72, lng: -73.987, radius_m: 1000, kinds: ["shelter"] });
    assert.ok(r.ok);
    assert.equal(r.ok && r.data[0].name, "Test Shelter");
    assert.deepEqual(hosts, ["overpass-api.de", "overpass.kumi.systems"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("saved copies: a later outage returns the last good answer, clearly marked", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  process.env.RALLY_SAVED_DATA = path.join(mkdtempSync(path.join(tmpdir(), "rally-")), "saved.json");
  const { findPlaces, getWeather, describeExternal } = await import("./external");
  const { resetCache } = await import("./cache");
  const realFetch = globalThis.fetch;
  try {
    resetCache();
    globalThis.fetch = (async () => Response.json({ elements: [{ type: "node", id: 2, lat: 40.58, lon: -73.81, tags: { amenity: "toilets" } }] })) as typeof fetch;
    const live = await findPlaces({ lat: 40.5834, lng: -73.8159, radius_m: 2000, kinds: ["toilets"] });
    assert.ok(live.ok && !live.saved_copy);

    resetCache(); // new server process, all services down
    globalThis.fetch = (async () => new Response("down", { status: 503 })) as typeof fetch;
    const saved = await findPlaces({ lat: 40.5834, lng: -73.8159, radius_m: 2000, kinds: ["toilets"] });
    assert.ok(saved.ok && saved.saved_copy);
    assert.equal(saved.ok && saved.fetched_at, live.ok && live.fetched_at);
    assert.match(describeExternal(saved), /live service down; saved copy from/);

    // Weather never uses saved copies.
    const weather = await getWeather({ lat: 40.58, lng: -73.81, start: "2026-12-06T14:00:00Z", end: "2026-12-06T17:00:00Z" });
    assert.equal(weather.ok, false);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.RALLY_SAVED_DATA;
  }
});

test("places: when every Overpass server sends an error page, Nominatim search is the backup", async () => {
  const { findPlaces, describeExternal } = await import("./external");
  const { resetCache } = await import("./cache");
  resetCache();
  const realFetch = globalThis.fetch;
  const errorPage = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN"><html><body><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::rate_limited. Please check /api/status for the quota of your IP address.</p></body></html>';
  globalThis.fetch = (async (url: string | URL) => {
    const u = new URL(String(url));
    if (u.host !== "nominatim.openstreetmap.org") return new Response(errorPage, { status: 200 });
    const q = u.searchParams.get("q");
    if (q === "homeless shelter") return Response.json([
      { lat: "40.7221", lon: "-73.9920", type: "social_facility", name: "Bowery Mission", osm_type: "way", osm_id: 9 },
      { lat: "40.7210", lon: "-73.9880", type: "shelter", name: "Bus shelter", osm_type: "node", osm_id: 8 },
    ]);
    return Response.json([]);
  }) as typeof fetch;
  try {
    const r = await findPlaces({ lat: 40.7205, lng: -73.9876, radius_m: 3000, kinds: ["shelter", "food_bank"] });
    assert.ok(r.ok, r.ok ? "" : r.note);
    assert.deepEqual(r.ok && r.data.map((p) => p.name), ["Bowery Mission"], "bus shelters are not homeless shelters");
    assert.match(describeExternal(r), /found with Nominatim search instead/);

    resetCache();
    globalThis.fetch = (async () => new Response(errorPage, { status: 200 })) as typeof fetch;
    const failed = await findPlaces({ lat: 1, lng: 1, radius_m: 1000, kinds: ["toilets"] });
    assert.ok(!failed.ok && /rate_limited/.test(failed.note), failed.ok ? "" : failed.note);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("disasters: FEMA declarations for the county and NASA events nearby, parsed and described", async () => {
  const { getDeclarations, getNaturalEvents, describeExternal } = await import("./external");
  const { resetCache } = await import("./cache");
  resetCache();
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const u = new URL(String(url));
    urls.push(u.host + u.pathname);
    if (u.pathname === "/reverse") return Response.json({ address: { county: "Kings County", "ISO3166-2-lvl4": "US-NY" } });
    if (u.host === "www.fema.gov") {
      assert.match(u.searchParams.get("$filter") ?? "", /^state eq 'NY' and declarationDate ge '/);
      return Response.json({ DisasterDeclarationsSummaries: [
        { disasterNumber: 9001, declarationTitle: "SEVERE STORMS AND FLOODING", incidentType: "Flood", declarationType: "DR", declarationDate: "2026-09-02T00:00:00.000Z", incidentEndDate: null, designatedArea: "Kings (County)" },
        { disasterNumber: 9001, declarationTitle: "SEVERE STORMS AND FLOODING", incidentType: "Flood", declarationType: "DR", declarationDate: "2026-09-02T00:00:00.000Z", incidentEndDate: null, designatedArea: "Kings (County)" },
        { disasterNumber: 9002, declarationTitle: "WINTER STORM", incidentType: "Snowstorm", declarationType: "EM", declarationDate: "2026-02-01T00:00:00.000Z", incidentEndDate: "2026-02-03T00:00:00.000Z", designatedArea: "Erie (County)" },
      ] });
    }
    if (u.host === "eonet.gsfc.nasa.gov") {
      const [minLon, maxLat, maxLon, minLat] = (u.searchParams.get("bbox") ?? "").split(",").map(Number);
      assert.ok(minLon < maxLon && maxLat > minLat, "bbox is upper-left then lower-right");
      return Response.json({ events: [
        { title: "Tropical Storm Test", link: "https://eonet.gsfc.nasa.gov/api/v3/events/X", categories: [{ title: "Severe Storms" }],
          geometry: [{ date: "2026-12-04T12:00:00Z", type: "Point", coordinates: [-73.5, 40.2] }] },
      ] });
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  try {
    const fema = await getDeclarations({ lat: 40.6763, lng: -74.0106 });
    assert.ok(fema.ok);
    assert.deepEqual(fema.ok && fema.data.declarations.map((d) => d.disaster_number), [9001], "deduped, Erie County left out");
    assert.match(describeExternal(fema), /1 federal declaration for Kings County, NY .*SEVERE STORMS AND FLOODING \(2026-09-02\)/);
    const nasa = await getNaturalEvents({ lat: 40.6763, lng: -74.0106 });
    assert.ok(nasa.ok && nasa.data[0].lat === 40.2 && nasa.data[0].lng === -73.5);
    assert.match(describeExternal(nasa), /closest: Tropical Storm Test \(\d+ km\)/);

    resetCache();
    globalThis.fetch = (async () => Response.json({ address: { county: "Somewhere", "ISO3166-2-lvl4": "CA-ON" } })) as typeof fetch;
    const abroad = await getDeclarations({ lat: 43.65, lng: -79.38 });
    assert.ok(!abroad.ok && /only cover the US/.test(abroad.note));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("places: at most 4 of each kind, so shelters aren't crowded out by fountains", async () => {
  const { findPlaces } = await import("./external");
  const { resetCache } = await import("./cache");
  resetCache();
  const realFetch = globalThis.fetch;
  const fountains = Array.from({ length: 20 }, (_, i) => ({ type: "node", id: i, lat: 40.6763 + i * 0.0001, lon: -74.0106, tags: { amenity: "drinking_water" } }));
  const centre = { type: "node", id: 99, lat: 40.69, lon: -74.0106, tags: { amenity: "community_centre", name: "Red Hook Center" } };
  globalThis.fetch = (async () => Response.json({ elements: [...fountains, centre] })) as typeof fetch;
  try {
    const r = await findPlaces({ lat: 40.6763, lng: -74.0106, radius_m: 3000, kinds: ["drinking_water", "community_centre"] });
    assert.ok(r.ok);
    const kinds = r.ok ? r.data.map((p) => p.kind) : [];
    assert.equal(kinds.filter((k) => k === "drinking_water").length, 4);
    assert.ok(kinds.includes("community_centre"));
  } finally {
    globalThis.fetch = realFetch;
  }
});
