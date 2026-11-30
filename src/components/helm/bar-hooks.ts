import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { barHours, type BarHour, type BarRating, type CoastalBar } from "@/lib/bars";
import { COASTAL_BARS } from "@/lib/bars-data";
import { fetchWeather } from "@/lib/weather";

export const RATING_STYLE: Record<BarRating, { label: string; cls: string }> = {
  favourable: { label: "Favourable", cls: "bg-emerald-600 text-white" },
  marginal: { label: "Marginal", cls: "bg-amber-500 text-black" },
  unfavourable: { label: "Unfavourable", cls: "bg-red-600 text-white" },
};


export function barById(id: string | null): CoastalBar | null {
  return id ? (COASTAL_BARS.find((b) => b.id === id) ?? null) : null;
}

/** The forecast at a bar, hour by hour (shared by the card and the planner). */
export function useBarHours(bar: CoastalBar | null, hours = 36) {
  const wx = useQuery({
    queryKey: ["bar-wx", bar?.id],
    queryFn: () => fetchWeather(bar!.lat, bar!.lng),
    enabled: Boolean(bar),
    staleTime: 30 * 60_000,
    retry: 1,
  });
  const data = wx.data;
  const list = useMemo<BarHour[]>(
    () =>
      bar && data
        ? barHours({
            bar,
            from: Date.now() - 30 * 60_000,
            hours,
            turns: data.sea?.tideTurns ?? [],
            waves: (data.sea?.waveHours ?? []).map((w) => ({ at: w.at, heightM: w.heightM, periodS: w.periodS })),
            wind: data.hours.map((h) => ({ at: h.at, windKn: h.windKn, gustKn: h.gustKn })),
          })
        : [],
    [bar, data, hours],
  );
  return { wx, hours: list };
}

