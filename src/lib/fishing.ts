/**
 * Fishing times: when the fish are most likely to feed, from what the research supports.
 *
 * - The turn of the tide and the first part of the run (moving water carries bait to fish
 *   waiting on reef edges; reef fish such as coral trout and cod often bite over the change).
 * - First and last light (many reef predators, e.g. snapper and groupers, feed most at dawn and dusk).
 * - The sea state, so the window is also one you can get out in.
 *
 * The moon is reported but not scored: tests of solunar tables found no reliable link with catch
 * rates. Pure, so it is tested.
 */
import SunCalc from "suncalc";
import type { TideTurn } from "./tides.ts";

const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;

/** A tide window runs from an hour before the turn to 90 minutes after (the first of the run). */
export const TURN_BEFORE_MS = 60 * MIN;
export const TURN_AFTER_MS = 90 * MIN;
/** Dawn: first light to an hour after sunrise. Dusk: an hour before sunset to last light. */
export const LIGHT_SUN_MS = 60 * MIN;
const JOIN_GAP_MS = 15 * MIN;

export type FishTag = "high-turn" | "low-turn" | "dawn" | "dusk";
export type FishRating = "best" | "good" | "fair";
export type SeaComfort = "calm" | "choppy" | "rough" | "unknown";

export type FishWindow = {
  start: number;
  end: number;
  tags: FishTag[];
  rating: FishRating;
  /** The tide turn inside the window, if any. */
  turn?: TideTurn;
  comfort: SeaComfort;
  /** Strongest wind (gust if known) and highest sea in the window, when forecast. */
  windKn: number | null;
  waveM: number | null;
  /** Wholly in the dark (between last light and first light). */
  night: boolean;
};

export type FishDay = {
  /** Local midnight. */
  day: number;
  windows: FishWindow[];
  /** Tidal range that day (high minus low), and how it compares with the week. */
  rangeM: number | null;
  tides: "big" | "small" | "average" | null;
  moon: { phase: number; illumination: number };
};

export type WindIn = { at: number; windKn: number; gustKn: number | null };
export type WaveIn = { at: number; heightM: number };

export type FishingInput = {
  lat: number;
  lng: number;
  from: number;
  days?: number;
  turns: TideTurn[];
  wind?: WindIn[];
  waves?: WaveIn[];
};

/** Sea comfort for a small boat from the strongest wind, gust and sea in a window. */
export function seaComfort(windKn: number | null, gustKn: number | null, waveM: number | null): SeaComfort {
  if (windKn == null && waveM == null) return "unknown";
  const w = windKn ?? 0;
  const g = gustKn ?? w;
  const s = waveM ?? 0;
  if (w < 15 && g < 20 && s < 1.25) return "calm";
  if (w < 20 && g < 28 && s < 2) return "choppy";
  return "rough";
}

function localMidnight(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

type Span = { start: number; end: number; tag: FishTag; turn?: TideTurn };

/** First and last light for each day touched by the range (civil twilight). */
function lightSpans(lat: number, lng: number, t0: number, t1: number): Span[] {
  const out: Span[] = [];
  for (let d = localMidnight(t0) - DAY; d <= t1 + DAY; d += DAY) {
    const t = SunCalc.getTimes(new Date(d + 12 * H), lat, lng);
    const rise = t.sunrise?.getTime();
    const set = t.sunset?.getTime();
    const dawn = t.dawn?.getTime();
    const dusk = t.dusk?.getTime();
    if (rise && Number.isFinite(rise)) out.push({ start: dawn && Number.isFinite(dawn) ? dawn : rise - 25 * MIN, end: rise + LIGHT_SUN_MS, tag: "dawn" });
    if (set && Number.isFinite(set)) out.push({ start: set - LIGHT_SUN_MS, end: dusk && Number.isFinite(dusk) ? dusk : set + 25 * MIN, tag: "dusk" });
  }
  return out;
}

function inDark(lat: number, lng: number, start: number, end: number): boolean {
  const alt = (at: number) => SunCalc.getPosition(new Date(at), lat, lng).altitude;
  // Civil twilight ends with the sun 6° below the horizon.
  const lim = (-6 * Math.PI) / 180;
  return alt(start) < lim && alt(end) < lim && alt((start + end) / 2) < lim;
}

function maxIn<T extends { at: number }>(xs: T[] | undefined, a: number, b: number, v: (x: T) => number | null): number | null {
  if (!xs?.length) return null;
  let m: number | null = null;
  // Hourly data: take the hours inside the window, plus the nearest one each side.
  for (const x of xs) {
    if (x.at < a - H || x.at > b + H) continue;
    const y = v(x);
    if (y != null && Number.isFinite(y)) m = m == null ? y : Math.max(m, y);
  }
  return m;
}

/** Fishing windows for the next few days (3 by default), grouped by local day. */
export function fishingDays(input: FishingInput): FishDay[] {
  const days = input.days ?? 3;
  const t0 = input.from;
  const t1 = localMidnight(t0) + days * DAY;
  const turns = input.turns.filter((t) => t.at >= t0 - TURN_AFTER_MS - H && t.at <= t1 + H);
  const spans: Span[] = [
    ...turns.map((t) => ({ start: t.at - TURN_BEFORE_MS, end: t.at + TURN_AFTER_MS, tag: (t.kind === "high" ? "high-turn" : "low-turn") as FishTag, turn: t })),
    ...lightSpans(input.lat, input.lng, t0, t1),
  ]
    .filter((s) => s.end > t0 && s.start < t1)
    .sort((a, b) => a.start - b.start);

  // Overlapping spans become one window: a turn at first light is the best of both.
  const merged: Array<{ start: number; end: number; parts: Span[] }> = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    // Windows less than 15 minutes apart count as one (a turn ending just before last light).
    if (last && s.start <= last.end + JOIN_GAP_MS) {
      last.end = Math.max(last.end, s.end);
      last.parts.push(s);
    } else merged.push({ start: s.start, end: s.end, parts: [s] });
  }

  const windows: FishWindow[] = merged.map((m) => {
    const tags = [...new Set(m.parts.map((p) => p.tag))];
    const tide = tags.some((t) => t === "high-turn" || t === "low-turn");
    const light = tags.some((t) => t === "dawn" || t === "dusk");
    const start = Math.max(m.start, t0);
    const windKn = maxIn(input.wind, start, m.end, (h) => h.windKn);
    const gustKn = maxIn(input.wind, start, m.end, (h) => h.gustKn);
    const waveM = maxIn(input.waves, start, m.end, (h) => h.heightM);
    return {
      start,
      end: m.end,
      tags,
      rating: tide && light ? "best" : tide ? "good" : "fair",
      turn: m.parts.find((p) => p.turn)?.turn,
      comfort: seaComfort(windKn, gustKn, waveM),
      windKn: gustKn ?? windKn,
      waveM,
      night: inDark(input.lat, input.lng, start, m.end),
    };
  });

  // Tidal range per day, compared with the average over the turns we have.
  const ranges: number[] = [];
  const dayRange = (d: number) => {
    const ts = input.turns.filter((t) => t.at >= d && t.at < d + DAY);
    const hi = ts.filter((t) => t.kind === "high").map((t) => t.m);
    const lo = ts.filter((t) => t.kind === "low").map((t) => t.m);
    return hi.length && lo.length ? Math.max(...hi) - Math.min(...lo) : null;
  };
  for (let d = localMidnight(t0) - 3 * DAY; d < localMidnight(t0) + 7 * DAY; d += DAY) {
    const r = dayRange(d);
    if (r != null) ranges.push(r);
  }
  const mean = ranges.length ? ranges.reduce((a, b) => a + b, 0) / ranges.length : null;

  const out: FishDay[] = [];
  for (let i = 0, d = localMidnight(t0); i < days; i++, d += DAY) {
    const rangeM = dayRange(d);
    const ill = SunCalc.getMoonIllumination(new Date(d + 12 * H));
    out.push({
      day: d,
      windows: windows.filter((w) => w.start >= d && w.start < d + DAY),
      rangeM,
      tides: rangeM == null || mean == null ? null : rangeM >= mean * 1.15 ? "big" : rangeM <= mean * 0.85 ? "small" : "average",
      moon: { phase: ill.phase, illumination: ill.fraction },
    });
  }
  return out;
}

/** The next window that is a good or best one from `at` (within `withinMs`), or null. */
export function nextGoodWindow(days: FishDay[], at: number, withinMs = 24 * H): FishWindow | null {
  for (const d of days)
    for (const w of d.windows) if (w.end > at && w.start <= at + withinMs && w.rating !== "fair") return w;
  return null;
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "the high-water turn (7:15 am) and first light" */
export function windowWhy(w: FishWindow): string {
  const parts: string[] = [];
  if (w.turn) parts.push(`the ${w.turn.kind === "high" ? "high" : "low"}-water turn (${time(w.turn.at)})${w.turn.kind === "high" ? ", then the run-out" : ", then the run-in"}`);
  if (w.tags.includes("dawn")) parts.push("first light");
  if (w.tags.includes("dusk")) parts.push("last light");
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

/** One line for the arrival card: is the ETA a good time to fish there? */
export function arrivalFishingLine(days: FishDay[], eta: number): string | null {
  const w = days.flatMap((d) => d.windows).find((x) => x.end > eta && x.start <= eta + 3 * H);
  if (!w) return null;
  const when = w.start <= eta ? "on arrival" : `from ${time(w.start)}`;
  const grade = w.rating === "best" ? "a very good time to fish" : w.rating === "good" ? "a good time to fish" : "a fair time to fish";
  return `Fishing ${when}: ${windowWhy(w)}, ${grade}.`;
}
