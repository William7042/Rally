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
