import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { barsAlong, crossingAdvice, type CoastalBar } from "@/lib/bars";
import { COASTAL_BARS } from "@/lib/bars-data";
import type { LatLng } from "@/lib/geo";
import { useHelm } from "@/store/helm";
import { RATING_STYLE, useBarHours } from "./bar-hooks";

const dayTime = (at: number) => {
  const d = new Date(at);
  return `${d.toLocaleDateString([], { weekday: "short" })} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
};

/** One bar on the route: the outlook when the boat gets there, and a better time if there is one. */
function BarRow({ bar, eta }: { bar: CoastalBar; eta: number | null }) {
  const { wx, hours } = useBarHours(bar, 120);
  const adv = eta != null ? crossingAdvice(hours, eta) : null;
  const open = () => useHelm.setState({ barCard: bar.id, panel: null });
  return (
    <li className="rounded-md border border-border px-2.5 py-2 text-t14 leading-snug">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{bar.name}</p>
        {adv?.now ? <span className={`shrink-0 rounded-md px-2 py-0.5 text-t13 font-semibold ${RATING_STYLE[adv.now.rating].cls}`}>{RATING_STYLE[adv.now.rating].label}</span> : null}
      </div>
      {eta != null ? (
        adv?.now ? (
          <p>
            You reach it about <b>{dayTime(eta)}</b>: {adv.now.reasons.slice(0, 3).join(", ")}.
            {adv.better && adv.shiftH != null && adv.shiftH !== 0 ? (
              <>
                {" "}
                Leave about <b>{Math.abs(adv.shiftH)} h {adv.shiftH < 0 ? "earlier" : "later"}</b> to cross around {dayTime(adv.better.at)} ({adv.better.reasons.slice(0, 2).join(", ")}).
              </>
            ) : adv.now.rating !== "favourable" ? (
              " No better time within 8 hours."
            ) : null}
          </p>
        ) : (
          <p className="text-muted-foreground">{wx.isLoading ? "Working out the tide and swell at the bar…" : "No forecast for the bar at that time."}</p>
        )
      ) : (
        <p className="text-muted-foreground">This route crosses the bar: check the crossing times before you go.</p>
      )}
      <Button variant="outline" size="sm" className="mt-1.5" onClick={open}>
        Bar details and reports
      </Button>
    </li>
  );
}

/**
 * Coastal bars a route crosses. With times (a planned passage), the outlook at the ETA and a
 * departure shift to cross on a better tide; for a drawn route, just the bars to check.
 */
export function BarCheck({ points }: { points: Array<LatLng & { at?: number }> }) {
  const on = useHelm((s) => s.barsOn);
  const along = useMemo(() => barsAlong(points, COASTAL_BARS), [points]);
  if (!on || !along.length) return null;
  return (
    <div className="mt-2">
      <p className="text-t12 text-muted-foreground">Coastal bars on this route</p>
      <ul className="mt-1 grid gap-1.5">
        {along.map((b) => (
          <BarRow key={b.bar.id} bar={b.bar} eta={typeof b.point.at === "number" ? b.point.at : null} />
        ))}
      </ul>
    </div>
  );
}
