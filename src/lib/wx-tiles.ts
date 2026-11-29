/**
 * Weather map tiles. The world is cut into fixed squares at a few detail levels (grid steps); each
 * square is one small forecast download (7 × 7 points) that is kept and reused, so panning and
 * zooming only fetch squares not seen yet, and the view always has weather right across it.
 * Tiles are stitched into one field for drawing. Pure, so it is tested.
 */
import type { WeatherField } from "./routing/field.ts";
import type { CorridorGrid } from "./routing/fetch-field.ts";

export type BBox = { south: number; west: number; north: number; east: number };

/** Grid spacings, degrees, finest first. */
export const STEP_LADDER = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8] as const;
/** Steps per tile side (so 7 × 7 points, edges shared with the next tile). */
export const TILE_STEPS = 6;
/** About this many grid steps across the view. */
const STEPS_PER_VIEW = 10;
/** Never fetch more tiles than this for one view (zoomed far out goes coarser instead). */
export const MAX_TILES = 9;

export type TileId = { step: number; ix: number; iy: number };

export const tileKey = (model: string, t: TileId) => `wx:tile:${model}:${t.step}:${t.ix}:${t.iy}`;

const round = (v: number) => Math.round(v * 1e6) / 1e6;

function pad(b: BBox, f = 0.1): BBox {
  const dLat = (b.north - b.south) * f;
  const dLng = (b.east - b.west) * f;
  return { south: Math.max(-89, b.south - dLat), north: Math.min(89, b.north + dLat), west: b.west - dLng, east: b.east + dLng };
}

function cover(b: BBox, step: number): { ix0: number; ix1: number; iy0: number; iy1: number } {
  const T = step * TILE_STEPS;
  return {
    ix0: Math.floor(b.west / T),
    ix1: Math.floor(b.east / T - 1e-9),
    iy0: Math.floor(b.south / T),
    iy1: Math.floor(b.north / T - 1e-9),
  };
}

/** The tiles for a view: about 10 grid steps across, at most MAX_TILES tiles. */
export function viewTiles(view: BBox): { step: number; tiles: TileId[]; ix0: number; iy0: number; ix1: number; iy1: number } {
  const b = pad(view);
  const span = Math.max(b.north - b.south, b.east - b.west);
  let li = STEP_LADDER.findIndex((s) => s >= span / STEPS_PER_VIEW);
  if (li < 0) li = STEP_LADDER.length - 1;
  for (;;) {
    const step = STEP_LADDER[li]!;
    const c = cover(b, step);
    const n = (c.ix1 - c.ix0 + 1) * (c.iy1 - c.iy0 + 1);
    if (n <= MAX_TILES || li === STEP_LADDER.length - 1) {
      const tiles: TileId[] = [];
      for (let iy = c.iy0; iy <= c.iy1; iy++) for (let ix = c.ix0; ix <= c.ix1; ix++) tiles.push({ step, ix, iy });
      return { step, tiles, ...c };
    }
    li++;
  }
}

/** The 7 × 7 forecast points of one tile (longitudes as on the map, may run past ±180). */
export function tileGrid(t: TileId): CorridorGrid {
  const T = t.step * TILE_STEPS;
  const lats = Array.from({ length: TILE_STEPS + 1 }, (_, k) => round(t.iy * T + k * t.step)).filter((v) => v >= -89.9 && v <= 89.9);
  const lngs = Array.from({ length: TILE_STEPS + 1 }, (_, k) => round(t.ix * T + k * t.step));
  return { south: lats[0]!, north: lats[lats.length - 1]!, west: lngs[0]!, east: lngs[lngs.length - 1]!, lats, lngs };
}

const LAYERS = [
  "windKn",
  "windDir",
  "gustKn",
  "waveM",
  "waveDir",
  "wavePer",
  "curKn",
  "curDir",
  "capeJkg",
  "liftedIndex",
  "cinJkg",
  "precipMm",
  "code",
  "tempC",
  "pressureHpa",
  "cloudPct",
  "lowCloudPct",
] as const;

/**
 * One field over the given tile range from the tiles to hand (missing tiles stay empty, NaN).
 * Hours come from the newest tile; older tiles are matched hour by hour.
 */
export function stitchTiles(
  model: string,
  step: number,
  range: { ix0: number; ix1: number; iy0: number; iy1: number },
  tiles: Array<{ id: TileId; field: WeatherField }>,
): WeatherField | null {
  const have = tiles.filter((t) => t.field.times.length >= 2);
  if (!have.length) return null;
  const ref = have.reduce((a, b) => ((b.field.fetchedAt ?? 0) > (a.field.fetchedAt ?? 0) ? b : a));
  const times = ref.field.times;
  const T = step * TILE_STEPS;
  const nx = (range.ix1 - range.ix0 + 1) * TILE_STEPS + 1;
  const ny = (range.iy1 - range.iy0 + 1) * TILE_STEPS + 1;
  const n = nx * ny;
  const out: WeatherField = {
    model,
    lat0: round(range.iy0 * T),
    lng0: round(range.ix0 * T),
    dLat: step,
    dLng: step,
    nx,
    ny,
    times,
    windKn: [],
    windDir: [],
    gustKn: [],
    waveM: [],
    waveDir: [],
    curKn: [],
    curDir: [],
    fetchedAt: Math.min(...have.map((t) => t.field.fetchedAt ?? Date.now())),
  };
  const o = out as unknown as Record<string, Float32Array[] | undefined>;
  for (const name of LAYERS) {
    if (!have.some((t) => (t.field as unknown as Record<string, unknown>)[name])) continue;
    o[name] = times.map(() => new Float32Array(n).fill(NaN));
  }
  for (const { id, field } of have) {
    const f = field as unknown as Record<string, Float32Array[] | undefined>;
    const idx = new Map(field.times.map((t, i) => [t, i] as const));
    const tmap = times.map((t) => idx.get(t));
    // Tile row 0 sits at this tile's south edge, which may be clipped near the poles.
    const gy0 = (id.iy - range.iy0) * TILE_STEPS + Math.round((field.lat0 - id.iy * T) / step);
    const gx0 = (id.ix - range.ix0) * TILE_STEPS;
    if (id.ix < range.ix0 || id.ix > range.ix1 || id.iy < range.iy0 || id.iy > range.iy1) continue;
    for (const name of LAYERS) {
      const dst = o[name];
      const src = f[name];
      if (!dst || !src) continue;
      for (let ti = 0; ti < times.length; ti++) {
        const si = tmap[ti];
        if (si == null) continue;
        const s = src[si];
        const d = dst[ti]!;
        if (!s) continue;
        for (let ky = 0; ky < field.ny; ky++) {
          const gy = gy0 + ky;
          if (gy < 0 || gy >= ny) continue;
          for (let kx = 0; kx < field.nx; kx++) {
            const v = s[ky * field.nx + kx]!;
            if (Number.isFinite(v)) d[gy * nx + gx0 + kx] = v;
          }
        }
      }
    }
  }
  return out;
}

/** Longitude as the forecast service wants it (−180…180), for maps panned past the date line. */
export const wrapLng = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
