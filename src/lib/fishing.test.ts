import assert from "node:assert/strict";
import { describe, it } from "node:test";
import SunCalc from "suncalc";
import { arrivalFishingLine, fishingDays, nextGoodWindow, seaComfort, windowWhy } from "./fishing.ts";
import type { TideTurn } from "./tides.ts";

// Airlie Beach area.
const lat = -20.27;
const lng = 148.72;
const H = 3_600_000;

function noonLocal(d: Date) {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  return x.getTime();
}

describe("fishing times", () => {
  const base = new Date(2026, 11, 2);
  const day0 = (() => {
    const d = new Date(base);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  })();
  const sunrise = SunCalc.getTimes(new Date(noonLocal(base)), lat, lng).sunrise.getTime();
  // A high water 20 minutes after sunrise, a low mid-morning... roughly 6 h apart, big tides on day 0.
  const turns: TideTurn[] = [];
  for (let i = -2; i < 14; i++) {
    const at = sunrise + 20 * 60_000 + i * 6.2 * H;
    const big = at < day0 + 24 * 3_600_000;
    turns.push({ kind: i % 2 === 0 ? "high" : "low", at, m: i % 2 === 0 ? (big ? 3.4 : 2.6) : big ? 0.2 : 0.9 });
  }
  const from = sunrise - 2 * H;
  const days = fishingDays({ lat, lng, from, turns, wind: [], waves: [] });

  it("a turn of the tide at first light is the best window", () => {
    const w = days[0]!.windows.find((x) => x.tags.includes("dawn"))!;
    assert.ok(w.tags.includes("high-turn"));
    assert.equal(w.rating, "best");
    assert.match(windowWhy(w), /high-water turn .*then the run-out and first light/);
  });

  it("other turns are good, light alone is fair", () => {
    const ratings = new Set(days.flatMap((d) => d.windows.map((w) => w.rating)));
    assert.ok(ratings.has("good"));
    assert.ok(days.flatMap((d) => d.windows).every((w) => (w.turn ? w.rating !== "fair" : w.rating === "fair")));
  });

  it("three days, windows inside their day, nothing already over", () => {
    assert.equal(days.length, 3);
    for (const d of days) for (const w of d.windows) {
      assert.ok(w.start >= d.day && w.start < d.day + 24 * H);
      assert.ok(w.end > from);
    }
  });

  it("big and small tides against the week", () => {
    assert.equal(days[0]!.tides, "big");
    assert.ok(days[2]!.tides === "small" || days[2]!.tides === "average");
  });

  it("sea comfort for a small boat", () => {
    assert.equal(seaComfort(10, 14, 0.6), "calm");
    assert.equal(seaComfort(17, 24, 1.2), "choppy");
    assert.equal(seaComfort(22, 30, 1), "rough");
    assert.equal(seaComfort(8, 10, 2.4), "rough");
    assert.equal(seaComfort(null, null, null), "unknown");
  });

  it("sea state comes from the forecast in the window", () => {
    const wind = Array.from({ length: 72 }, (_, i) => ({ at: from - 2 * H + i * H, windKn: 12, gustKn: 25 }));
    const d = fishingDays({ lat, lng, from, turns, wind, waves: [] });
    assert.equal(d[0]!.windows[0]!.comfort, "choppy");
    assert.equal(d[0]!.windows[0]!.windKn, 25);
  });

  it("next good window and the arrival line", () => {
    const w = nextGoodWindow(days, from)!;
    assert.ok(w && w.rating !== "fair");
    const line = arrivalFishingLine(days, sunrise - 30 * 60_000)!;
    assert.match(line, /very good time to fish/);
  });

  it("moon is reported, not scored", () => {
    assert.ok(days[0]!.moon.illumination >= 0 && days[0]!.moon.illumination <= 1);
  });
});
