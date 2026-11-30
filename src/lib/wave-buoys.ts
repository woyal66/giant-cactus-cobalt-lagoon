/**
 * Queensland wave buoys (Coastal Data System, near real time; Queensland Government, CC BY 4.0):
 * significant wave height, max height, peak and mean period, direction and sea temperature,
 * every half hour for the last 7 days, at about 27 sites. Read for the nearest buoy on a bar card.
 * The CSV is open to apps (CORS *). Parsing is pure and tested.
 */
import { haversineMeters, type LatLng } from "./geo.ts";

export const WAVE_BUOYS_URL = "https://apps.des.qld.gov.au/data-sets/waves/wave-7dayopdata.csv";
/** A buoy further away than this says little about a bar. */
export const BUOY_NEAR_M = 80_000;

export type BuoyReading = {
  site: string;
  lat: number;
  lng: number;
  /** Epoch ms (the feed gives Queensland time, UTC+10, no daylight saving). */
  at: number;
  hsM: number | null;
  hmaxM: number | null;
  tpS: number | null;
  tzS: number | null;
  dirDeg: number | null;
  sstC: number | null;
};

const num = (s: string | undefined) => {
  const v = Number(s);
  return s != null && s.trim() !== "" && Number.isFinite(v) && v > -90 ? v : null;
};

/** Queensland local time "2026-12-01T06:30:00" or "2026-12-01 06:40:00" → epoch ms. */
export function qldTime(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s.trim());
  if (!m) return null;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]! - 10, +m[5]!, +(m[6] ?? 0));
}

/** The latest reading at each site. */
export function parseBuoyCsv(text: string): BuoyReading[] {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => /^\s*Site\s*,/i.test(l));
  if (head < 0) return [];
  const cols = lines[head]!.split(",").map((c) => c.trim().toLowerCase());
  const ix = (n: string) => cols.indexOf(n);
  const c = {
    site: ix("site"),
    dt: ix("datetime"),
    lat: ix("latitude"),
    lng: ix("longitude"),
    hs: ix("hs"),
    hmax: ix("hmax"),
    tp: ix("tp"),
    tz: ix("tz"),
    sst: ix("sst"),
    dir: ix("direction"),
  };
  const latest = new Map<string, BuoyReading>();
  for (const line of lines.slice(head + 1)) {
    const p = line.split(",").map((x) => x.trim());
    if (p.length < cols.length - 2) continue;
    const site = p[c.site];
    const at = qldTime(p[c.dt] ?? "");
    const lat = num(p[c.lat]);
    const lng = num(p[c.lng]);
    if (!site || at == null || lat == null || lng == null) continue;
    const r: BuoyReading = {
      site,
      lat,
      lng,
      at,
      hsM: num(p[c.hs]),
      hmaxM: num(p[c.hmax]),
      tpS: num(p[c.tp]),
      tzS: num(p[c.tz]),
      dirDeg: num(p[c.dir]),
      sstC: num(p[c.sst]),
    };
    const prev = latest.get(site);
    if (!prev || r.at > prev.at) latest.set(site, r);
  }
  return [...latest.values()];
}

/** The nearest buoy within BUOY_NEAR_M, with its distance. */
export function nearestBuoy(readings: BuoyReading[], at: LatLng): { reading: BuoyReading; distM: number } | null {
  let best: { reading: BuoyReading; distM: number } | null = null;
  for (const r of readings) {
    const d = haversineMeters(r, at);
    if (d <= BUOY_NEAR_M && (!best || d < best.distM)) best = { reading: r, distM: d };
  }
  return best;
}

let cache: { at: number; list: BuoyReading[] } | null = null;
let running: Promise<BuoyReading[]> | null = null;

/** Latest buoy readings, fetched at most every 20 minutes (the feed updates hourly). */
export function loadBuoys(): Promise<BuoyReading[]> {
  if (cache && Date.now() - cache.at < 20 * 60_000) return Promise.resolve(cache.list);
  running ??= fetch(WAVE_BUOYS_URL, { signal: AbortSignal.timeout(30_000) })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`buoys ${r.status}`))))
    .then((t) => {
      const list = parseBuoyCsv(t);
      cache = { at: Date.now(), list };
      return list;
    })
    .finally(() => {
      running = null;
    });
  return running;
}
