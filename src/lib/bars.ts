/**
 * Coastal bar crossings: when the water over a bar is likely to be kindest.
 *
 * What the guidance agrees on (MSQ, Transport for NSW, US Coast Guard, NOAA): the dangerous case
 * is the run-out (ebb) against an incoming swell, which steepens the waves (an opposing current
 * can nearly triple their steepness); slack water or the flood, ideally the last of the flood to
 * high water, is the time to cross; big swell, short steep swell (period in seconds no more than
 * the height in feet) and strong wind make it worse. Every bar is different, so this is a guide,
 * never a "safe to cross". Pure, so it is tested.
 */
import { haversineMeters, type LatLng } from "./geo.ts";
import { isDaylight } from "./sun.ts";
import type { TideTurn } from "./tides.ts";

export type CoastalBar = {
  id: string;
  name: string;
  state: "QLD" | "NSW";
  lat: number;
  lng: number;
  desc: string;
  /** Where the position comes from: the regulation's own coordinates, the NSW dataset, or approximate. */
  from: "regulation" | "dataset" | "approx";
};

export type BarRating = "favourable" | "marginal" | "unfavourable";
export type TidePhase = "flood" | "ebb" | "slack-high" | "slack-low" | "unknown";

export type BarHour = {
  at: number;
  tide: TidePhase;
  /** Hours to the next high water (for "the last of the flood"). */
  toHighH: number | null;
  swellM: number | null;
  periodS: number | null;
  windKn: number | null;
  dark: boolean;
  rating: BarRating;
  reasons: string[];
};

export type BarWave = { at: number; heightM: number; periodS: number | null };
export type BarWind = { at: number; windKn: number; gustKn: number | null };

const MIN = 60_000;
const H = 60 * MIN;
/** Within this of a high or low water counts as slack. */
export const SLACK_MS = 45 * MIN;
/** A route within this of a bar crosses it. */
export const BAR_NEAR_M = 1500;

/** Tide phase at a time from the turns around it. */
export function tidePhase(turns: TideTurn[], at: number): { phase: TidePhase; toHighH: number | null } {
  const sorted = turns.slice().sort((a, b) => a.at - b.at);
  let prev: TideTurn | undefined;
  let next: TideTurn | undefined;
  for (const t of sorted) {
    if (t.at <= at) prev = t;
    else {
      next = t;
      break;
    }
  }
  const nextHigh = sorted.find((t) => t.kind === "high" && t.at > at);
  const toHighH = nextHigh ? (nextHigh.at - at) / H : null;
  const near = [prev, next].filter(Boolean).sort((a, b) => Math.abs(a!.at - at) - Math.abs(b!.at - at))[0];
  if (near && Math.abs(near.at - at) <= SLACK_MS) return { phase: near.kind === "high" ? "slack-high" : "slack-low", toHighH };
  if (!prev && !next) return { phase: "unknown", toHighH };
  if (prev) return { phase: prev.kind === "low" ? "flood" : "ebb", toHighH };
  return { phase: next!.kind === "high" ? "flood" : "ebb", toHighH };
}

function nearestValue<T extends { at: number }>(xs: T[], at: number, tolMs = 90 * MIN): T | null {
  let best: T | null = null;
  for (const x of xs) if (!best || Math.abs(x.at - at) < Math.abs(best.at - at)) best = x;
  return best && Math.abs(best.at - at) <= tolMs ? best : null;
}

/** How one hour at the bar looks, with the reasons in plain words. */
export function rateHour(o: {
  phase: TidePhase;
  toHighH: number | null;
  swellM: number | null;
  periodS: number | null;
  windKn: number | null;
  dark: boolean;
}): { rating: BarRating; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const s = o.swellM;
  if (s == null) {
    reasons.push("no swell forecast");
    score += 1;
  } else if (s >= 2.5) {
    reasons.push(`big swell ${s.toFixed(1)} m`);
    score += 3;
  } else if (s >= 1.5) {
    reasons.push(`swell ${s.toFixed(1)} m`);
    score += 2;
  } else if (s >= 1) {
    score += 1;
  }
  // Short, steep swell: the period in seconds no more than the height in feet.
  if (s != null && o.periodS != null && o.periodS > 0 && o.periodS <= s * 3.28) {
    reasons.push(`short, steep swell (${Math.round(o.periodS)} s)`);
    score += 1;
  }
  if (o.phase === "ebb") {
    if (s == null || s >= 1) {
      reasons.push("run-out tide against the swell");
      score += 2;
    } else {
      reasons.push("run-out tide");
      score += 1;
    }
  } else if (o.phase === "flood" && o.toHighH != null && o.toHighH <= 2) {
    reasons.push("last of the flood");
    score -= 1;
  } else if (o.phase === "slack-high") {
    reasons.push("high-water slack");
    score -= 1;
  } else if (o.phase === "slack-low") {
    reasons.push("low-water slack: least water over the bar");
  } else if (o.phase === "flood") {
    reasons.push("flood tide");
  } else {
    reasons.push("tide not known");
    score += 1;
  }
  if (o.windKn != null && o.windKn >= 25) {
    reasons.push(`strong wind ${Math.round(o.windKn)} kn`);
    score += 2;
  } else if (o.windKn != null && o.windKn >= 18) {
    reasons.push(`fresh wind ${Math.round(o.windKn)} kn`);
    score += 1;
  }
  // In the dark you can't see where it's breaking: never "favourable".
  if (o.dark) {
    reasons.push("in the dark: you can't see the breaks");
    score += 2;
  }
  const rating: BarRating =
    score >= 3 || (s != null && s >= 2.5) ? "unfavourable" : score <= 0 && (s == null || s < 1.5) ? "favourable" : "marginal";
  return { rating, reasons };
}

/** Hour by hour at the bar, from `from` for `hours`. */
export function barHours(o: {
  bar: LatLng;
  from: number;
  hours?: number;
  turns: TideTurn[];
  waves: BarWave[];
  wind: BarWind[];
}): BarHour[] {
  const out: BarHour[] = [];
  const start = Math.ceil(o.from / (30 * MIN)) * 30 * MIN;
  for (let at = start; at < o.from + (o.hours ?? 36) * H; at += 30 * MIN) {
    const { phase, toHighH } = o.turns.length ? tidePhase(o.turns, at) : { phase: "unknown" as TidePhase, toHighH: null };
    const w = nearestValue(o.waves, at);
    const wi = nearestValue(o.wind, at);
    const dark = !isDaylight(o.bar.lat, o.bar.lng, at);
    const windKn = wi ? Math.max(wi.windKn, (wi.gustKn ?? 0) * 0.8) : null;
    const r = rateHour({ phase, toHighH, swellM: w?.heightM ?? null, periodS: w?.periodS ?? null, windKn, dark });
    out.push({ at, tide: phase, toHighH, swellM: w?.heightM ?? null, periodS: w?.periodS ?? null, windKn, dark, ...r });
  }
  return out;
}

export type BarWindow = { start: number; end: number; rating: BarRating; reasons: string[] };

/** Runs of the same rating, for the card ("Best to cross 6:00–8:30 am"). */
export function barWindows(hours: BarHour[]): BarWindow[] {
  const out: BarWindow[] = [];
  for (const h of hours) {
    const last = out[out.length - 1];
    if (last && last.rating === h.rating && h.at - last.end <= 30 * MIN) {
      last.end = h.at + 30 * MIN;
      for (const r of h.reasons) if (!last.reasons.includes(r)) last.reasons.push(r);
    } else out.push({ start: h.at, end: h.at + 30 * MIN, rating: h.rating, reasons: h.reasons.slice() });
  }
  return out;
}

/** Bars a route passes within BAR_NEAR_M of, in route order, with the route point nearest each. */
export function barsAlong<P extends LatLng>(points: P[], bars: CoastalBar[]): Array<{ bar: CoastalBar; point: P; index: number; distM: number }> {
  const out: Array<{ bar: CoastalBar; point: P; index: number; distM: number }> = [];
  if (points.length < 1) return out;
  for (const bar of bars) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = haversineMeters(points[i]!, bar);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
      // Between points too: long legs straight across a bar.
      if (i > 0) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const seg = haversineMeters(a, b);
        if (seg > 300) {
          for (let k = 1; k < 10; k++) {
            const p = { lat: a.lat + ((b.lat - a.lat) * k) / 10, lng: a.lng + ((b.lng - a.lng) * k) / 10 };
            const dd = haversineMeters(p, bar);
            if (dd < bestD) {
              bestD = dd;
              best = k < 5 ? i - 1 : i;
            }
          }
        }
      }
    }
    if (best >= 0 && bestD <= BAR_NEAR_M) out.push({ bar, point: points[best]!, index: best, distM: bestD });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** The rating at a time, and the nearest better time within `searchH` hours, as a shift. */
export function crossingAdvice(hours: BarHour[], at: number, searchH = 8): { now: BarHour | null; better: BarHour | null; shiftH: number | null } {
  const now = nearestValue(hours, at, 45 * MIN);
  if (!now || now.rating === "favourable") return { now, better: null, shiftH: null };
  let better: BarHour | null = null;
  for (const h of hours) {
    if (h.rating !== "favourable" || Math.abs(h.at - at) > searchH * H) continue;
    if (!better || Math.abs(h.at - at) < Math.abs(better.at - at)) better = h;
  }
  return { now, better, shiftH: better ? Math.round(((better.at - at) / H) * 2) / 2 : null };
}

/** The lifejacket rule for the bar's state (as published; the card says to check the current rules). */
export function lifejacketRule(state: CoastalBar["state"]): string {
  return state === "NSW"
    ? "NSW: everyone on board must wear a lifejacket when crossing a coastal bar."
    : "Queensland: lifejackets must be worn crossing a designated coastal bar in an open boat under 4.8 m.";
}
