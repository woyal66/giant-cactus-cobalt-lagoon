/**
 * Skipper bar reports: "crossed at 6 am, 1 m, clean". Short-lived (shown for 3 days) notes in the
 * same Supabase project as the track library (SQL in docs/track-library.md). No sign-in; each
 * report keeps a secret on the phone to remove it; three flags hide one.
 */
import { libraryConfig, libraryRequest, randomSecret } from "./track-library.ts";

export const BAR_CONDITIONS = ["calm", "ok", "rough", "dangerous"] as const;
export type BarCondition = (typeof BAR_CONDITIONS)[number];
export const BAR_CONDITION_TEXT: Record<BarCondition, string> = {
  calm: "Calm",
  ok: "Fine with care",
  rough: "Rough",
  dangerous: "Breaking: don't cross",
};

export type BarReport = {
  id: string;
  barId: string;
  condition: BarCondition;
  swellM: number | null;
  comment: string;
  /** When the skipper crossed (or looked). */
  crossedAt: string;
  createdAt: string;
};

export const BAR_REPORT_LIMITS = { comment: 200, days: 3, perBar: 20 } as const;

export const barReportsOn = () => Boolean(libraryConfig());

export function reportsQuery(barId: string, now = Date.now()): string {
  const p = new URLSearchParams();
  p.set("select", "id,bar_id,condition,swell_m,comment,crossed_at,created_at");
  p.set("bar_id", `eq.${barId}`);
  p.set("crossed_at", `gte.${new Date(now - BAR_REPORT_LIMITS.days * 86_400_000).toISOString()}`);
  p.set("order", "crossed_at.desc");
  p.set("limit", String(BAR_REPORT_LIMITS.perBar));
  return p.toString();
}

export function rowToBarReport(r: Record<string, unknown>): BarReport | null {
  if (typeof r.id !== "string" || typeof r.bar_id !== "string") return null;
  const cond = (BAR_CONDITIONS as readonly string[]).includes(String(r.condition)) ? (r.condition as BarCondition) : null;
  if (!cond) return null;
  const s = Number(r.swell_m);
  return {
    id: r.id,
    barId: r.bar_id,
    condition: cond,
    swellM: r.swell_m != null && Number.isFinite(s) && s >= 0 && s < 15 ? s : null,
    comment: String(r.comment ?? "").slice(0, BAR_REPORT_LIMITS.comment),
    crossedAt: String(r.crossed_at ?? r.created_at ?? ""),
    createdAt: String(r.created_at ?? ""),
  };
}

export async function barReports(barId: string): Promise<BarReport[]> {
  const res = await libraryRequest(`bar_reports?${reportsQuery(barId)}`);
  const rows = (await res.json()) as unknown;
  return Array.isArray(rows) ? rows.map((r) => rowToBarReport(r as Record<string, unknown>)).filter((x): x is BarReport => x != null) : [];
}

export async function shareBarReport(r: { barId: string; condition: BarCondition; swellM: number | null; comment: string; crossedAt: number }): Promise<{ id: string; secret: string }> {
  const secret = randomSecret();
  const res = await libraryRequest("rpc/share_bar_report", {
    method: "POST",
    body: JSON.stringify({
      p_bar_id: r.barId,
      p_condition: r.condition,
      p_swell_m: r.swellM != null ? Math.round(r.swellM * 10) / 10 : null,
      p_comment: r.comment.trim().slice(0, BAR_REPORT_LIMITS.comment),
      p_crossed_at: new Date(r.crossedAt).toISOString(),
      p_secret: secret,
    }),
  });
  const id = (await res.json()) as unknown;
  if (typeof id !== "string") throw new Error("The library didn't return an id.");
  return { id, secret };
}

export async function removeBarReport(id: string, secret: string): Promise<void> {
  await libraryRequest("rpc/remove_bar_report", { method: "POST", body: JSON.stringify({ p_id: id, p_secret: secret }) });
}

export async function flagBarReport(id: string): Promise<void> {
  await libraryRequest("rpc/report_bar_report", { method: "POST", body: JSON.stringify({ p_id: id }) });
}
