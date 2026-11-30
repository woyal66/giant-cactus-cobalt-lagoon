import { useMemo } from "react";
import { Fish, Moon, Sunrise, Sunset, Waves } from "lucide-react";
import { fishingDays, windowWhy, type FishDay, type FishWindow, type SeaComfort } from "@/lib/fishing";
import { phaseName } from "@/lib/moon";
import { formatDepth, formatLength } from "@/lib/units";
import type { WxForecast } from "@/lib/weather";
import { useUnitsKey } from "@/store/helm";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const RATING: Record<FishWindow["rating"], { label: string; cls: string }> = {
  best: { label: "Best", cls: "bg-emerald-600 text-white" },
  good: { label: "Good", cls: "bg-sky-700 text-white" },
  fair: { label: "Fair", cls: "bg-muted text-foreground" },
};

const COMFORT: Record<SeaComfort, { label: string; cls: string }> = {
  calm: { label: "Calm", cls: "text-emerald-300" },
  choppy: { label: "Choppy", cls: "text-amber-200" },
  rough: { label: "Rough", cls: "text-red-300" },
  unknown: { label: "No forecast yet", cls: "text-muted-foreground" },
};

function dayTitle(d: number): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d - today.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return new Date(d).toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
}

function tidesText(d: FishDay): string | null {
  if (d.rangeM == null) return null;
  const r = formatLength(d.rangeM);
  if (d.tides === "big") return `Big tides (${r} range): strong current, fish the turns.`;
  if (d.tides === "small") return `Small tides (${r} range): gentler current, longer windows.`;
  return `Tide range ${r}.`;
}

function WindowRow({ w }: { w: FishWindow }) {
  const r = RATING[w.rating];
  const c = COMFORT[w.comfort];
  return (
    <li className="flex items-start gap-2.5 rounded-lg border border-border bg-background px-2.5 py-2">
      <span className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 text-t13 font-semibold ${r.cls}`}>{r.label}</span>
      <div className="min-w-0 flex-1">
        <p className="text-t15 font-semibold tabular-nums">
          {time(w.start)} – {time(w.end)}
          {w.night ? <span className="ml-1.5 text-t13 font-normal text-muted-foreground">in the dark</span> : null}
        </p>
        <p className="text-t13 leading-snug text-muted-foreground">
          {w.tags.includes("dawn") ? <Sunrise className="mr-1 inline size-3.5 align-[-2px]" aria-hidden /> : null}
          {w.tags.includes("dusk") ? <Sunset className="mr-1 inline size-3.5 align-[-2px]" aria-hidden /> : null}
          {w.turn ? <Waves className="mr-1 inline size-3.5 align-[-2px]" aria-hidden /> : null}
          {windowWhy(w).replace(/^./, (x) => x.toUpperCase())}
        </p>
        <p className={`text-t13 ${c.cls}`}>
          {c.label}
          {w.windKn != null ? ` · wind up to ${Math.round(w.windKn)} kn` : ""}
          {w.waveM != null ? ` · seas ${formatDepth(w.waveM)}` : ""}
        </p>
      </div>
    </li>
  );
}

/**
 * Fishing times for the forecast spot (the boat, or the pin): the turns of the tide and first and
 * last light over the next three days, each with the sea state. Weather panel → Fishing.
 */
export function FishingView({ data, lat, lng }: { data: WxForecast; lat: number; lng: number }) {
  useUnitsKey();
  const turns = data.sea?.tideTurns ?? [];
  const days = useMemo(
    () =>
      fishingDays({
        lat,
        lng,
        from: Date.now(),
        turns,
        wind: data.hours.map((h) => ({ at: h.at, windKn: h.windKn, gustKn: h.gustKn })),
        waves: data.sea?.waveHours?.map((h) => ({ at: h.at, heightM: h.heightM })) ?? [],
      }),
    // Recomputed when the forecast or the spot changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, lat, lng],
  );

  return (
    <div className="mt-1 pb-2">
      <div className="flex items-start gap-2">
        <Fish className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <p className="text-t14 leading-snug">
          Best times to fish here: the <b>turn of the tide</b> and the first of the run, and <b>first and last light</b>. Best
          when they line up and the sea is calm.
        </p>
      </div>
      {!turns.length ? (
        <p className="mt-2 rounded-lg border border-border px-2.5 py-2 text-t13 text-muted-foreground">
          No tide times for this spot yet, so only first and last light are shown.
        </p>
      ) : null}

      {days.map((d) => (
        <section key={d.day} className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-base font-semibold">{dayTitle(d.day)}</h3>
            <span className="flex items-center gap-1 text-t13 text-muted-foreground">
              <Moon className="size-3.5" aria-hidden />
              {phaseName(d.moon.phase)}
            </span>
          </div>
          {tidesText(d) ? <p className="text-t13 text-muted-foreground">{tidesText(d)}</p> : null}
          {d.windows.length ? (
            <ul className="mt-1.5 grid gap-1.5">
              {d.windows.map((w) => (
                <WindowRow key={w.start} w={w} />
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-t13 text-muted-foreground">No more windows today.</p>
          )}
        </section>
      ))}

      <div className="mt-3 rounded-lg border border-border px-2.5 py-2 text-t13 leading-snug text-muted-foreground">
        <p>
          <b className="text-foreground">How this works.</b> Moving water carries bait past fish waiting on reef edges, so
          the hour or so either side of the tide change is often the bite; many reef fish also feed most at dawn and dusk.
          The moon is shown for interest only: studies of solunar tables have found no reliable link with catches.
          Fish differ by species and place, so your own catches are the best guide.
        </p>
        <p className="mt-1.5">
          Check the marine park zone (Map → park zones) and the size, bag limits and closed seasons in the Queensland
          Government's <b className="text-foreground">Qld Fishing 2.0</b> app before you fish.
        </p>
      </div>
    </div>
  );
}
