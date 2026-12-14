import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { COASTAL_BARS } from "@/lib/bars-data";
import { useHelm } from "@/store/helm";

type LeafletNS = typeof import("leaflet");

/** Shown from this zoom in (a stretch of coast). */
export const BAR_MIN_ZOOM = 8;

/** A breaking-wave glyph on an amber disc: a coastal bar. */
const ICON =
  `<div style="width:26px;height:26px;border-radius:13px;background:#b45309;border:2px solid #fff;display:grid;place-items:center;box-shadow:0 1px 3px rgba(0,0,0,.55)">` +
  `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M2 20c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2"/><path d="M8 10c0-3 3-5 6-4"/></svg></div>`;

/**
 * Coastal bars (Queensland designated bars and the NSW dataset), bundled so they work offline.
 * Tap one for its card: crossing times, buoy, reports.
 */
export function createBarsLayer(L: LeafletNS, map: LeafletMap) {
  const group: LayerGroup = L.layerGroup();
  for (const b of COASTAL_BARS) {
    L.marker([b.lat, b.lng], {
      icon: L.divIcon({ className: "rp-divicon", html: ICON, iconSize: [26, 26], iconAnchor: [13, 13] }),
      keyboard: false,
      zIndexOffset: 160,
      title: b.name,
    })
      .on("click", (ev) => {
        L.DomEvent.stop(ev);
        useHelm.setState({ barCard: b.id });
      })
      .addTo(group);
  }
  let on = false;
  const update = () => {
    const show = on && map.getZoom() >= BAR_MIN_ZOOM;
    if (show && !map.hasLayer(group)) group.addTo(map);
    else if (!show && map.hasLayer(group)) map.removeLayer(group);
  };
  map.on("zoomend", update);
  return {
    set(next: boolean) {
      if (next === on) return;
      on = next;
      update();
    },
    destroy() {
      map.off("zoomend", update);
      group.remove();
    },
  };
}
