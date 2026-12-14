import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WeatherField } from "./routing/field.ts";
import { MAX_TILES, TILE_STEPS, stitchTiles, tileGrid, viewTiles, wrapLng, type TileId } from "./wx-tiles.ts";

function fakeTile(id: TileId, times: number[], value: (lat: number, lng: number) => number, fetchedAt = 1): WeatherField {
  const g = tileGrid(id);
  const n = g.lats.length * g.lngs.length;
  const layer = () => times.map(() => {
    const a = new Float32Array(n);
    g.lats.forEach((la, y) => g.lngs.forEach((lo, x) => (a[y * g.lngs.length + x] = value(la, lo))));
    return a;
  });
  return {
    model: "ecmwf",
    lat0: g.lats[0]!,
    lng0: g.lngs[0]!,
    dLat: id.step,
    dLng: id.step,
    ny: g.lats.length,
    nx: g.lngs.length,
    times,
    windKn: layer(),
    windDir: layer(),
    gustKn: layer(),
    waveM: layer(),
    waveDir: layer(),
    curKn: layer(),
    curDir: layer(),
    fetchedAt,
  };
}

describe("weather map tiles", () => {
  it("Australia to Fiji zoomed out: a coarse step, few tiles, the whole view covered", () => {
    const view = { south: -45, west: 110, north: -5, east: 185 };
    const v = viewTiles(view);
    assert.ok(v.tiles.length <= MAX_TILES, `${v.tiles.length} tiles`);
    const T = v.step * TILE_STEPS;
    assert.ok(v.ix0 * T <= view.west && (v.ix1 + 1) * T >= view.east);
    assert.ok(v.iy0 * T <= view.south && (v.iy1 + 1) * T >= view.north);
  });

  it("a reef view gets fine detail", () => {
    const v = viewTiles({ south: -16.95, west: 145.8, north: -16.75, east: 145.95 });
    assert.equal(v.step, 0.05);
  });

  it("panning reuses the same tiles (fixed squares, not per view)", () => {
    const a = viewTiles({ south: -25, west: 150, north: -15, east: 160 });
    const b = viewTiles({ south: -24.5, west: 150.5, north: -14.5, east: 160.5 });
    assert.equal(a.step, b.step);
    const keys = (x: typeof a) => new Set(x.tiles.map((t) => `${t.ix},${t.iy}`));
    const shared = [...keys(b)].filter((k) => keys(a).has(k)).length;
    assert.ok(shared >= b.tiles.length / 2);
  });

  it("stitches tiles into one field, values in the right places, missing tiles empty", () => {
    const step = 1;
    const times = [0, 3_600_000];
    const f = (la: number, lo: number) => la * 1000 + lo;
    const t1 = { step, ix: 25, iy: -4 };
    const t2 = { step, ix: 26, iy: -4 };
    const out = stitchTiles("ecmwf", step, { ix0: 25, ix1: 27, iy0: -4, iy1: -4 }, [
      { id: t1, field: fakeTile(t1, times, f) },
      { id: t2, field: fakeTile(t2, times, f) },
    ])!;
    assert.equal(out.nx, 3 * TILE_STEPS + 1);
    assert.equal(out.lng0, 150);
    const at = (la: number, lo: number) => out.windKn[1]![Math.round((la - out.lat0) / step) * out.nx + Math.round((lo - out.lng0) / step)];
    assert.equal(at(-20, 155), f(-20, 155));
    assert.equal(at(-22, 160), f(-22, 160));
    assert.ok(Number.isNaN(at(-20, 165)), "the tile not loaded yet is empty");
  });

  it("older tiles line up hour by hour with the newest", () => {
    const step = 1;
    const id1 = { step, ix: 25, iy: -4 };
    const id2 = { step, ix: 26, iy: -4 };
    const out = stitchTiles("ecmwf", step, { ix0: 25, ix1: 26, iy0: -4, iy1: -4 }, [
      { id: id1, field: fakeTile(id1, [0, 3_600_000, 7_200_000], () => 1, 1) },
      { id: id2, field: fakeTile(id2, [3_600_000, 7_200_000], () => 2, 2) },
    ])!;
    assert.deepEqual(out.times, [3_600_000, 7_200_000]);
    assert.equal(out.windKn[0]![0], 1);
    assert.equal(out.windKn[0]![out.nx - 1], 2);
  });

  it("longitudes past the date line wrap for the forecast service", () => {
    assert.equal(wrapLng(182), -178);
    assert.equal(wrapLng(-181), 179);
    assert.equal(wrapLng(150), 150);
  });
});
