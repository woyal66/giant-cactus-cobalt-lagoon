import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { barWindows, crossingAdvice, lifejacketRule, type BarRating, type CoastalBar } from "@/lib/bars";
import { RATING_STYLE, barById, useBarHours } from "./bar-hooks";
import {
  BAR_CONDITIONS,
  BAR_CONDITION_TEXT,
  BAR_REPORT_LIMITS,
  barReports,
  barReportsOn,
  flagBarReport,
  removeBarReport,
  shareBarReport,
  type BarCondition,
} from "@/lib/bar-reports";
import { formatHeading, formatMeters, haversineMeters } from "@/lib/geo";
import { rescueText } from "@/lib/rescue";
import { formatDepth } from "@/lib/units";
import { windCardinal } from "@/lib/weather";
import { loadBuoys, nearestBuoy } from "@/lib/wave-buoys";
import { useHelm, useUnitsKey } from "@/store/helm";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayTime = (at: number) => {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return today ? time(at) : `${d.toLocaleDateString([], { weekday: "short" })} ${time(at)}`;
};

const NSW_WEBCAMS = "https://www.nsw.gov.au/driving-boating-and-transport/using-waterways/conditions-weather-and-tides/webcams";
const MSQ_BARS = "https://www.msq.qld.gov.au/Safety/Crossing-a-bar";

function Rating({ r, small }: { r: BarRating; small?: boolean }) {
  const s = RATING_STYLE[r];
  return <span className={`shrink-0 rounded-md px-2 ${small ? "py-0" : "py-0.5"} text-t13 font-semibold ${s.cls}`}>{s.label}</span>;
}

/**
 * A coastal bar: what the regulation or dataset says, the crossing outlook for the next day and a
 * half (tide, swell, wind, light), the nearest wave buoy, the lifejacket rule, the marine rescue
 * log-on, and recent skipper reports. A guide only: never says a bar is safe.
 */
export function BarCard() {
  useUnitsKey();
  const id = useHelm((s) => s.barCard);
  const panel = useHelm((s) => s.panel);
  const boat = useHelm((s) => s.boat);
  const rescue = useHelm((s) => s.rescue);
  const bar = barById(id);
  const { wx, hours } = useBarHours(bar);
  const buoys = useQuery({ queryKey: ["wave-buoys"], queryFn: loadBuoys, enabled: Boolean(bar && bar.state === "QLD"), staleTime: 20 * 60_000, retry: 1 });
  if (!bar || panel) return null;
  const close = () => useHelm.setState({ barCard: null });
  const now = crossingAdvice(hours, Date.now());
  const windows = barWindows(hours).filter((w) => w.end > Date.now());
  const buoy = buoys.data ? nearestBuoy(buoys.data, bar) : null;
  const turns = (wx.data?.sea?.tideTurns ?? []).filter((t) => t.at > Date.now() - 30 * 60_000).slice(0, 4);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(max(0.5rem,var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))+4.4rem)] z-30 flex justify-center px-2">
      <div className="rp-glass pointer-events-auto max-h-[68dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-border)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-t16 font-semibold">{bar.name}</p>
            <p className="text-t13 text-muted-foreground">
              {bar.state === "QLD" ? "Queensland designated coastal bar" : "NSW coastal bar"}
              {boat ? ` · ${formatMeters(haversineMeters(boat, bar))} from you` : ""}
            </p>
          </div>
          <Button variant="outline" className="h-10 shrink-0" onClick={close}>
            Close
          </Button>
        </div>
        <p className="mt-1.5 text-t13 leading-snug text-muted-foreground">
          {bar.desc}
          {bar.from === "approx" ? " · The symbol's position is approximate." : ""}
        </p>

        <div className="mt-2 rounded-lg border border-border bg-background px-2.5 py-2">
          <p className="text-t12 text-muted-foreground">Crossing outlook now</p>
          {wx.isLoading ? <p className="text-t14 text-muted-foreground">Loading the tide and swell…</p> : null}
          {wx.isError && !wx.data ? <p className="text-t14 text-muted-foreground">No forecast here: no signal.</p> : null}
          {now.now ? (
            <>
              <div className="mt-0.5 flex items-center gap-2">
                <Rating r={now.now.rating} />
                <p className="text-t14 leading-snug">{now.now.reasons.join(" · ")}</p>
              </div>
              <p className="mt-1 text-t13 text-muted-foreground">
                {now.now.swellM != null ? `Swell ${formatDepth(now.now.swellM)}${now.now.periodS ? `, ${Math.round(now.now.periodS)} s` : ""} offshore` : "No swell forecast"}
                {now.now.windKn != null ? ` · wind ${Math.round(now.now.windKn)} kn` : ""}
              </p>
              {now.better && now.shiftH != null ? (
                <p className="mt-1 text-t14">
                  Better at <b>{dayTime(now.better.at)}</b> ({now.better.reasons.slice(0, 2).join(", ")}).
                </p>
              ) : null}
            </>
          ) : null}
          {turns.length ? (
            <p className="mt-1 text-t13 text-muted-foreground tabular-nums">
              {turns.map((t) => `${t.kind === "high" ? "High" : "Low"} ${dayTime(t.at)}`).join(" · ")}
            </p>
          ) : null}
        </div>

        {windows.length ? (
          <div className="mt-2">
            <p className="text-t12 text-muted-foreground">Next day and a half</p>
            <ul className="mt-1 grid gap-1">
              {windows.slice(0, 10).map((w) => (
                <li key={w.start} className="flex items-start gap-2 text-t13">
                  <Rating r={w.rating} small />
                  <span className="tabular-nums">
                    <b>
                      {dayTime(Math.max(w.start, Date.now()))}–{time(w.end)}
                    </b>{" "}
                    <span className="text-muted-foreground">{w.reasons.slice(0, 3).join(", ")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {bar.state === "QLD" ? (
          <p className="mt-2 text-t13 leading-snug">
            {buoy
              ? `Wave buoy ${buoy.reading.site} (${formatMeters(buoy.distM)} away), ${time(buoy.reading.at)}: ${
                  buoy.reading.hsM != null ? formatDepth(buoy.reading.hsM) : "—"
                }${buoy.reading.tpS != null ? `, ${Math.round(buoy.reading.tpS)} s` : ""}${
                  buoy.reading.dirDeg != null ? ` from ${windCardinal(buoy.reading.dirDeg)} (${formatHeading(buoy.reading.dirDeg)})` : ""
                }. Measured offshore, not on the bar.`
              : buoys.isLoading
                ? "Reading the nearest wave buoy…"
                : buoys.isError
                  ? "Wave buoys: no signal."
                  : "No wave buoy near this bar."}
          </p>
        ) : (
          <a className="mt-2 block text-t14 font-semibold text-primary underline-offset-2 hover:underline" href={NSW_WEBCAMS} target="_blank" rel="noopener noreferrer">
            Live bar webcams (Transport for NSW)
          </a>
        )}

        <div className="mt-2 rounded-lg border border-border px-2.5 py-2 text-t13 leading-snug">
          <p>{lifejacketRule(bar.state)}</p>
          <p className="mt-1">{rescueText(rescue, "on")} Tell them you're about to cross, and log off once over.</p>
          {bar.state === "QLD" ? (
            <a className="mt-1 block font-semibold text-primary underline-offset-2 hover:underline" href={MSQ_BARS} target="_blank" rel="noopener noreferrer">
              MSQ bar crossing advice and notices
            </a>
          ) : null}
        </div>

        <BarReports bar={bar} />

        <p className="mt-2 text-t12 leading-snug text-muted-foreground">
          A guide from the tide, forecast swell and wind, not a judgement that the bar is safe. Bars shift and every bar is
          different: watch it before you cross, ask local marine rescue, and if in doubt, don't go out.
        </p>
        <p className="mt-1 text-t11 leading-snug text-muted-foreground">
          {bar.state === "NSW"
            ? "Bar position: Maritime NSW Coastal Bar data, © Transport for NSW, CC BY."
            : "Bar list: Transport Operations (Marine Safety) Regulation 2016, Schedule 1. Wave buoys: © State of Queensland, CC BY 4.0."}{" "}
          Tide and swell: EOT20 / BOM and Open-Meteo.
        </p>
      </div>
    </div>
  );
}

function BarReports({ bar }: { bar: CoastalBar }) {
  const qc = useQueryClient();
  const mine = useHelm((s) => s.myBarReports);
  const on = barReportsOn();
  const list = useQuery({ queryKey: ["bar-reports", bar.id], queryFn: () => barReports(bar.id), enabled: on, staleTime: 5 * 60_000, retry: 1 });
  const [cond, setCond] = useState<BarCondition | null>(null);
  const [swell, setSwell] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  if (!on) return null;

  const send = async () => {
    if (!cond) return;
    setBusy(true);
    try {
      const s = Number(swell.replace(",", "."));
      const r = await shareBarReport({ barId: bar.id, condition: cond, swellM: swell.trim() && Number.isFinite(s) ? s : null, comment, crossedAt: Date.now() });
      useHelm.setState({ myBarReports: [{ id: r.id, secret: r.secret, barId: bar.id }, ...useHelm.getState().myBarReports].slice(0, 100) });
      setCond(null);
      setSwell("");
      setComment("");
      toast.success("Thanks: your bar report is shared for 3 days.");
      void qc.invalidateQueries({ queryKey: ["bar-reports", bar.id] });
    } catch {
      toast.error("Couldn't share the report: no signal?");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2">
      <p className="text-t12 text-muted-foreground">Skipper reports (last 3 days)</p>
      {list.isLoading ? <p className="text-t13 text-muted-foreground">Loading…</p> : null}
      {list.data && !list.data.length ? <p className="text-t13 text-muted-foreground">None yet.</p> : null}
      <ul className="mt-1 grid gap-1">
        {(list.data ?? []).map((r) => {
          const own = mine.find((m) => m.id === r.id);
          return (
            <li key={r.id} className="rounded-md border border-border px-2 py-1.5 text-t13 leading-snug">
              <b>{BAR_CONDITION_TEXT[r.condition]}</b>
              {r.swellM != null ? ` · swell ${formatDepth(r.swellM)}` : ""} · {r.crossedAt ? dayTime(Date.parse(r.crossedAt)) : ""}
              {r.comment ? <span className="block">“{r.comment}”</span> : null}
              <button
                type="button"
                className="mt-0.5 text-t12 text-muted-foreground underline"
                onClick={async () => {
                  try {
                    if (own) {
                      await removeBarReport(r.id, own.secret);
                      useHelm.setState({ myBarReports: useHelm.getState().myBarReports.filter((m) => m.id !== r.id) });
                    } else await flagBarReport(r.id);
                    void qc.invalidateQueries({ queryKey: ["bar-reports", bar.id] });
                    toast(own ? "Removed." : "Flagged. Three flags hide a report.");
                  } catch {
                    toast.error("No signal.");
                  }
                }}
              >
                {own ? "Remove mine" : "Flag as wrong"}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 rounded-lg border border-border bg-background px-2.5 py-2">
        <p className="text-t13 font-semibold">Report this bar</p>
        <div className="mt-1 grid grid-cols-2 gap-1.5">
          {BAR_CONDITIONS.map((c) => (
            <Button key={c} size="sm" variant={cond === c ? "default" : "outline"} onClick={() => setCond(c)}>
              {BAR_CONDITION_TEXT[c]}
            </Button>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-[6rem_1fr] gap-1.5">
          <input
            inputMode="decimal"
            placeholder="Swell, m"
            aria-label="Swell height in metres (optional)"
            value={swell}
            onChange={(e) => setSwell(e.target.value.slice(0, 4))}
            className="h-10 rounded-md border border-border bg-card px-2 text-t14"
          />
          <input
            placeholder="Comment (optional)"
            aria-label="Comment"
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, BAR_REPORT_LIMITS.comment))}
            className="h-10 rounded-md border border-border bg-card px-2 text-t14"
          />
        </div>
        <Button className="mt-1.5 w-full" disabled={!cond || busy} onClick={() => void send()}>
          {busy ? "Sharing…" : "Share report (crossed or looked just now)"}
        </Button>
      </div>
    </div>
  );
}
