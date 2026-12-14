import { fetchField, ROUTE_MODELS } from "./routing/fetch-field.ts";
import type { WeatherField } from "./routing/field.ts";
import type { BBox } from "./routing/land.ts";
import { loadActivePassage } from "./routing/passage-store.ts";
import { kvDel, kvGet, kvSet } from "./kv.ts";
import { viewGrid } from "./wx-map.ts";
import { stitchTiles, tileGrid, tileKey, viewTiles, type TileId } from "./wx-tiles.ts";

const FRESH_MS = 30 * 60_000;
const KEEP_MS = 3 * 24 * 3_600_000;
const mem = new Map<string, WeatherField>();

export type ViewField = { field: WeatherField; source: "live" | "saved" | "passage" };

const INDEX = "wx:view:index";
type IndexRow = { key: string; south: number; west: number; north: number; east: number; at: number };

async function remember(key: string, f: WeatherField) {
  const rows = ((await kvGet<IndexRow[]>(INDEX).catch(() => undefined)) ?? []).filter((r) => r.key !== key);
  rows.unshift({
    key,
    south: f.lat0,
    west: f.lng0,
    north: f.lat0 + (f.ny - 1) * f.dLat,
    east: f.lng0 + (f.nx - 1) * f.dLng,
    at: f.fetchedAt ?? Date.now(),
  });
  const keep = rows.slice(0, 24);
  for (const old of rows.slice(24)) void kvDel(old.key).catch(() => undefined);
  await kvSet(INDEX, keep);
}

/** Any saved grid (newest first) that covers the view. */
async function savedCovering(b: BBox, now: number): Promise<WeatherField | null> {
  const rows = (await kvGet<IndexRow[]>(INDEX).catch(() => undefined)) ?? [];
  for (const r of rows) {
    if (now - r.at > KEEP_MS) continue;
    if (r.south <= b.south && r.north >= b.north && r.west <= b.west && r.east >= b.east) {
      const f = await kvGet<WeatherField>(r.key).catch(() => undefined);
      if (f) return f;
    }
  }
  return null;
}

/** Download and keep the weather grid for an area (offline packs). */
export async function saveAreaWeather(b: BBox): Promise<boolean> {
  const grid = viewGrid(b);
  const key = `wx:view:${grid.key}`;
  try {
    const field = await fetchField(grid, ROUTE_MODELS[0]!, 3, { cloud: true });
    mem.set(key, field);
    await kvSet(key, field);
    await remember(key, field);
    return true;
  } catch {
    return false;
  }
}

function covers(f: WeatherField, b: BBox): boolean {
  const north = f.lat0 + (f.ny - 1) * f.dLat;
  const east = f.lng0 + (f.nx - 1) * f.dLng;
  return f.lat0 <= b.south && north >= b.north && f.lng0 <= b.west && east >= b.east;
}

/**
 * Weather grid for the chart view (14 days for ECMWF and GFS, 7 for ICON and UKMO; offline packs keep 3). Recent downloads are reused; each
 * download is kept on the phone so the layers still play offline. With no signal, falls back
 * to a saved download for the area, then to the saved passage's forecast.
 */
export async function loadViewField(b: BBox, modelId = "ecmwf"): Promise<ViewField | null> {
  const grid = viewGrid(b);
  const model = ROUTE_MODELS.find((m) => m.id === modelId) ?? ROUTE_MODELS[0]!;
  const key = `wx:view:${model.id === "ecmwf" ? "" : `${model.id}:`}${grid.key}`;
  const now = Date.now();
  const hit = mem.get(key);
  if (hit && now - (hit.fetchedAt ?? 0) < FRESH_MS) return { field: hit, source: "live" };
  try {
    const field = await fetchField(grid, model, Math.min(14, model.days), { cloud: true });
    mem.set(key, field);
    void kvSet(key, field)
      .then(() => remember(key, field))
      .catch(() => undefined);
    return { field, source: "live" };
  } catch {
    const saved = hit ?? (await kvGet<WeatherField>(key).catch(() => undefined)) ?? (await savedCovering(b, now));
    if (saved && now - (saved.fetchedAt ?? 0) < KEEP_MS) {
      mem.set(key, saved);
      return { field: saved, source: "saved" };
    }
    const passage = await loadActivePassage();
    const pf = passage?.fields[0];
    if (pf && covers(pf, b)) return { field: pf, source: "passage" };
    return null;
  }
}

// ---- Tiles: the weather map refreshes as you pan and zoom -------------------------------------

/** Tiles kept in memory (about 1 MB each for 14 days) and on the phone. */
const TILE_MEM_MAX = 30;
const TILE_KV_MAX = 60;
const TILE_INDEX = "wx:tile:index";
/** After the forecast service says "too many requests", wait this long before asking again. */
const BUSY_MS = 60_000;
/** Forecast runs come every 6 hours: a tile younger than this isn't fetched again. */
const TILE_FRESH_MS = 90 * 60_000;
const tileMem = new Map<string, WeatherField>();
const inflight = new Map<string, Promise<WeatherField>>();
let busyUntil = 0;

export type TileLoad = {
  field: WeatherField | null;
  /** Tiles still to come for this view (0 = complete). */
  missing: number;
  /** "live" = fresh downloads; "saved" = some kept from earlier; "busy" = service limit hit. */
  source: "live" | "saved" | "busy" | "failed";
};

function memPut(key: string, f: WeatherField) {
  tileMem.delete(key);
  tileMem.set(key, f);
  while (tileMem.size > TILE_MEM_MAX) tileMem.delete(tileMem.keys().next().value!);
}

async function keepTile(key: string, f: WeatherField) {
  await kvSet(key, f).catch(() => undefined);
  const list = ((await kvGet<string[]>(TILE_INDEX).catch(() => undefined)) ?? []).filter((k) => k !== key);
  list.unshift(key);
  for (const old of list.slice(TILE_KV_MAX)) void kvDel(old).catch(() => undefined);
  await kvSet(TILE_INDEX, list.slice(0, TILE_KV_MAX)).catch(() => undefined);
}

async function cachedTile(key: string): Promise<WeatherField | null> {
  const m = tileMem.get(key);
  if (m) return m;
  const k = await kvGet<WeatherField>(key).catch(() => undefined);
  if (k && Date.now() - (k.fetchedAt ?? 0) < KEEP_MS) {
    memPut(key, k);
    return k;
  }
  return null;
}

function fetchTile(key: string, id: TileId, modelId: string): Promise<WeatherField> {
  const running = inflight.get(key);
  if (running) return running;
  const base = ROUTE_MODELS.find((m) => m.id === modelId) ?? ROUTE_MODELS[0]!;
  // Zoomed out (grid ¼° or coarser) the 9 km run adds nothing you can see: ask the 25 km run
  // straight away, one request instead of two (the free forecast service limits requests a minute).
  const model = id.step >= 0.25 && base.fallback ? { ...base, param: base.fallback, fallback: undefined } : base;
  const p = fetchField(tileGrid(id), model, Math.min(14, model.days), { cloud: true })
    .then((f) => {
      memPut(key, f);
      void keepTile(key, f);
      return f;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/**
 * Weather for the whole view, tile by tile. Kept tiles show at once; missing or old ones are
 * fetched two at a time, middle of the screen first, and `onUpdate` redraws as each arrives.
 * `current()` turns false when the view has moved on: then no more downloads are started for it
 * (ones already running finish and are kept for later).
 */
export async function loadViewTiles(
  b: BBox,
  modelId: string,
  onUpdate: (r: TileLoad) => void,
  current: () => boolean,
): Promise<TileLoad> {
  const v = viewTiles(b);
  const range = { ix0: v.ix0, ix1: v.ix1, iy0: v.iy0, iy1: v.iy1 };
  const got = new Map<string, { id: TileId; field: WeatherField }>();
  const keys = v.tiles.map((id) => ({ id, key: tileKey(modelId, id) }));
  for (const t of keys) {
    const f = await cachedTile(t.key);
    if (f) got.set(t.key, { id: t.id, field: f });
  }
  const now = Date.now();
  const midX = (v.ix0 + v.ix1) / 2;
  const midY = (v.iy0 + v.iy1) / 2;
  const todo = keys
    .filter((t) => {
      const f = got.get(t.key)?.field;
      return !f || now - (f.fetchedAt ?? 0) > TILE_FRESH_MS;
    })
    .sort((a, c) => Math.hypot(a.id.ix - midX, a.id.iy - midY) - Math.hypot(c.id.ix - midX, c.id.iy - midY));
  const stitch = () => stitchTiles(modelId, v.step, range, [...got.values()]);
  const missing = () => keys.filter((t) => !got.has(t.key)).length;
  let source: TileLoad["source"] = todo.length ? "saved" : "live";
  if (got.size) onUpdate({ field: stitch(), missing: missing(), source: todo.length ? "saved" : "live" });

  let failed = 0;
  const worker = async () => {
    for (;;) {
      const t = todo.shift();
      if (!t || !current()) return;
      if (Date.now() < busyUntil) {
        source = "busy";
        return;
      }
      try {
        const f = await fetchTile(t.key, t.id, modelId);
        got.set(t.key, { id: t.id, field: f });
        if (current()) onUpdate({ field: stitch(), missing: missing() + todo.length, source: "live" });
      } catch (err) {
        if (/\(429\)/.test(String(err))) {
          busyUntil = Date.now() + BUSY_MS;
          source = "busy";
          return;
        }
        failed++;
      }
    }
  };
  if (todo.length) await Promise.all([worker(), worker()]);

  let field = got.size ? stitch() : null;
  if (!field) {
    // Nothing for this view yet (no signal): an offline pack's saved grid, then the passage forecast.
    const saved = await savedCovering(b, Date.now());
    if (saved) field = saved;
    else {
      const passage = await loadActivePassage().catch(() => null);
      const pf = passage?.fields[0];
      if (pf && covers(pf, b)) field = pf;
    }
  }
  if ((source as TileLoad["source"]) !== "busy") source = failed || missing() ? (got.size ? "saved" : "failed") : "live";
  const result: TileLoad = { field, missing: missing(), source };
  if (current()) onUpdate(result);
  return result;
}
