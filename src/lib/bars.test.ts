import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { barHours, barWindows, barsAlong, crossingAdvice, rateHour, tidePhase, type CoastalBar } from "./bars.ts";
import { COASTAL_BARS } from "./bars-data.ts";
import { rowToBarReport, reportsQuery } from "./bar-reports.ts";
import { nearestBuoy, parseBuoyCsv, qldTime } from "./wave-buoys.ts";
import type { TideTurn } from "./tides.ts";

const H = 3_600_000;
const t0 = Date.UTC(2026, 11, 2, 0, 0); // 10 am in Queensland
const turns: TideTurn[] = [
  { kind: "low", at: t0 - 4 * H, m: 0.3 },
  { kind: "high", at: t0 + 2 * H, m: 2.1 },
  { kind: "low", at: t0 + 8.2 * H, m: 0.4 },
  { kind: "high", at: t0 + 14.4 * H, m: 2.0 },
];

describe("bar crossings", () => {
  it("tide phase from the turns", () => {
    assert.equal(tidePhase(turns, t0).phase, "flood");
    assert.equal(tidePhase(turns, t0 + 2 * H + 20 * 60_000).phase, "slack-high");
    assert.equal(tidePhase(turns, t0 + 5 * H).phase, "ebb");
    assert.equal(tidePhase(turns, t0 + 8 * H).phase, "slack-low");
    assert.ok(Math.abs(tidePhase(turns, t0).toHighH! - 2) < 0.01);
  });

  it("run-out against a metre of swell is unfavourable; last of the flood in small swell is favourable", () => {
    assert.equal(rateHour({ phase: "ebb", toHighH: 8, swellM: 1.4, periodS: 9, windKn: 10, dark: false }).rating, "unfavourable");
    const good = rateHour({ phase: "flood", toHighH: 1.5, swellM: 0.8, periodS: 10, windKn: 8, dark: false });
    assert.equal(good.rating, "favourable");
    assert.ok(good.reasons.includes("last of the flood"));
  });

  it("big swell is unfavourable on any tide, steep short swell and the dark count against", () => {
    assert.equal(rateHour({ phase: "slack-high", toHighH: 0, swellM: 2.8, periodS: 12, windKn: 5, dark: false }).rating, "unfavourable");
    const steep = rateHour({ phase: "flood", toHighH: 1, swellM: 1.2, periodS: 3.5, windKn: 5, dark: false });
    assert.ok(steep.reasons.some((r) => /steep/.test(r)));
    assert.notEqual(steep.rating, "favourable");
    assert.notEqual(rateHour({ phase: "flood", toHighH: 1, swellM: 0.6, periodS: 10, windKn: 5, dark: true }).rating, "favourable");
  });

  it("hours, windows and the advice to wait", () => {
    const waves = Array.from({ length: 40 }, (_, i) => ({ at: t0 + i * H, heightM: 1.2, periodS: 10 }));
    const wind = Array.from({ length: 40 }, (_, i) => ({ at: t0 + i * H, windKn: 10, gustKn: 14 }));
    // Brisbane-ish bar, midday to night.
    const hours = barHours({ bar: { lat: -27.74, lng: 153.45 }, from: t0, hours: 12, turns, waves, wind });
    const w = barWindows(hours);
    assert.ok(w.some((x) => x.rating === "favourable"));
    assert.ok(w.some((x) => x.rating === "unfavourable"));
    const adv = crossingAdvice(hours, t0 + 5 * H);
    assert.equal(adv.now?.rating, "unfavourable");
    assert.ok(adv.shiftH != null && adv.shiftH < 0, "earlier, on the flood");
  });

  it("finds the bars a route crosses, in order", () => {
    const bars: CoastalBar[] = [
      { id: "a", name: "A Bar", state: "QLD", lat: -27.0, lng: 153.0, desc: "", from: "approx" },
      { id: "b", name: "B Bar", state: "QLD", lat: -27.2, lng: 153.0, desc: "", from: "approx" },
      { id: "c", name: "C Bar", state: "QLD", lat: -27.1, lng: 153.3, desc: "", from: "approx" },
    ];
    const route = [{ lat: -26.95, lng: 153.0 }, { lat: -27.25, lng: 153.0 }];
    assert.deepEqual(barsAlong(route, bars).map((x) => x.bar.id), ["a", "b"]);
  });

  it("the bundled list: 13 Queensland designated bars and the NSW dataset", () => {
    assert.equal(COASTAL_BARS.filter((b) => b.state === "QLD").length, 13);
    assert.ok(COASTAL_BARS.filter((b) => b.state === "NSW").length >= 40);
    assert.ok(COASTAL_BARS.every((b) => b.lat < -10 && b.lat > -38 && b.lng > 148 && b.lng < 154));
    assert.equal(new Set(COASTAL_BARS.map((b) => b.id)).size, COASTAL_BARS.length);
  });
});

describe("wave buoys and bar reports", () => {
  const csv = `Wave Data provided @ 08:10hrs on 01-12-2026
Site, SiteNumber, Seconds, DateTime, Latitude, Longitude, Hs, Hmax, Tp, Tz, SST, Direction, Current Speed, Current Direction
Gold Coast Mk4,1,0,2026-12-01T06:00:00,-27.96494,153.44170,1.4,2.2,9.5,6.1,24.1,90.0,-99.90,-99.90
Gold Coast Mk4,1,0,2026-12-01T06:30:00,-27.96494,153.44170,1.56,2.4,10.0,6.2,24.2,87.64,-99.90,-99.90
Hay Point TriAxys,2,0,2026-12-01 06:40:00,-21.28180,149.32310,0.25,-99.9,2.0,1.8,26.0,164.22,-99.90,-99.90`;

  it("latest reading per site, Queensland time, missing values", () => {
    const r = parseBuoyCsv(csv);
    assert.equal(r.length, 2);
    const gc = r.find((x) => x.site === "Gold Coast Mk4")!;
    assert.equal(gc.hsM, 1.56);
    assert.equal(gc.at, qldTime("2026-12-01T06:30:00"));
    assert.equal(new Date(gc.at).toISOString(), "2026-11-30T20:30:00.000Z");
    assert.equal(r.find((x) => x.site === "Hay Point TriAxys")!.hmaxM, null);
  });

  it("nearest buoy within range", () => {
    const r = parseBuoyCsv(csv);
    assert.equal(nearestBuoy(r, { lat: -27.933, lng: 153.451 })?.reading.site, "Gold Coast Mk4");
    assert.equal(nearestBuoy(r, { lat: -12, lng: 142 }), null);
  });

  it("bar report rows and the query", () => {
    assert.equal(rowToBarReport({ id: "x", bar_id: "qld-noosa-bar", condition: "rough", swell_m: 1.5, comment: "breaking on the ebb", crossed_at: "2026-12-01T20:00:00Z" })?.condition, "rough");
    assert.equal(rowToBarReport({ id: "x", bar_id: "b", condition: "lovely" }), null);
    assert.match(reportsQuery("qld-noosa-bar"), /bar_id=eq.qld-noosa-bar/);
  });
});
