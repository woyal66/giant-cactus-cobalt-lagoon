import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Passage, PassageKind, Waypoint } from "@/lib/passages";
import { DEFAULT_REEF_ID, getReef } from "@/lib/reefs";
import { paceFactor } from "@/lib/trip";
import { isChartUp, type ChartUp, type LatLng, appendTrail, reverseCourse, reverseWaypoints, simplifyTrack, fitTrackView, haversineMeters, type TrackClean } from "@/lib/geo";
import { HELM_ZOOM, availableImagery, isImageryId, usableImagery, type ImageryId } from "@/lib/imagery";
import {
  isDepthUnit,
  isLengthUnit,
  setUnits,
  type DepthUnit,
  type LengthUnit,
} from "@/lib/units";
import { isTopic } from "@/lib/remote-watch";
import type { DriftPoint } from "@/lib/mob";
import type { CellTrend } from "@/lib/radar";
import { WX_MAP_LAYERS, type WxMapLayer } from "@/lib/wx-map";
import { PLACE_KINDS, type PlaceKind } from "@/lib/place-library";
import { readBoatType, type BoatPerf, type BoatType, type PolarTune } from "@/lib/routing/polar";
import { EMPTY_LEARNED, readLearned, type LearnedPolar, type PerfLive } from "@/lib/routing/learned";
import { DEFAULT_LIMITS, DEFAULT_RULES, type Limits, type RouteRules } from "@/lib/routing/router";
import { isTreat } from "@/lib/routing/storm";
import { DEFAULT_SAILS, readSails, type SailDef } from "@/lib/routing/sails";
import { boxShortM, squareFromCorners, type BBox, type OfflinePack } from "@/lib/offline-tiles";
import {
  clampAlarmRadius,
  clampRode,
  DEFAULT_RODE,
  hookAstern,
  rodeMath,
  appendSwingTrail,
  type RodeSetup,
} from "@/lib/anchor";
import { isAlarmSound, type AlarmSoundId } from "@/lib/alarm";
import {
  isSteerSense,
  type SteerSense,
} from "@/lib/steer";
import { clampWxHorizon } from "@/lib/weather";
import {
  bowFromGps,
  clampBoat,
  DEFAULT_BOAT,
  gpsReachM,
  type BoatSetup,
} from "@/lib/boat";

export type { ImageryId };
export type FixSource = "gps" | "last" | "demo" | "placed" | "none";
export type PanelId =
  | null
  | "route"
  | "atlas"
  | "passages"
  | "anchor"
  | "legend"
  | "save"
  | "rename"
  | "trip"
  | "layers"
  | "settings"
  | "weather"
  | "boat";
export type DrawMode = "idle" | "record" | "draw";
export type LookMode = "normal" | "sunlight" | "night";

export type MobMark = { lat: number; lng: number; at: number };

export function isLookMode(v: unknown): v is LookMode {
  return v === "normal" || v === "sunlight" || v === "night";
}

export function nextLook(v: LookMode): LookMode {
  if (v === "normal") return "sunlight";
  if (v === "sunlight") return "night";
  return "normal";
}

export type BoatFix = {
  lat: number;
  lng: number;
  heading: number | null;
  speedMs: number;
  accuracy: number | null;
  source: FixSource;
  at: number;
};

export type AnchorWatch = {
  lat: number;
  lng: number;
  radiusM: number;
  droppedAt: number;
  radiusLocked: boolean;
  fence: LatLng[] | null;
  /** Temporary anchor for the first-run alarm demo. Never saved. */
  demo?: boolean;
};

export type LocalDraft = {
  localId: string;
  title: string;
  region: string;
  notes: string;
  kind: PassageKind;
  waypoints: Waypoint[];
  savedAt: string;
  /** Waypoints tapped on the chart: followed exactly, never simplified. */
  tapped?: boolean;
  /** Shared to the online library: its id there and the secret that lets this phone remove it. */
  libraryId?: string;
  librarySecret?: string;
  /** Saved from the online library (someone else's track). */
  fromLibrary?: boolean;
};

/** Tracks kept on the phone. */
export const MAX_TRACKS = 150;

/** What the weather map's live strip has: radar (past frames, then the outlook) or satellite. */
export type WxLiveInfo = {
  kind: "radar" | "sat";
  status: "loading" | "ok" | "none";
  /** Frame times, oldest first. Radar frames at or after `outlookFrom` are the outlook. */
  frames: number[];
  latestAt: number | null;
  outlookFrom: number | null;
  /** "Rain moving NE at 18 kn", when the radar shows it. */
  motion: string | null;
  /** The next hour at the boat (or the chart centre). */
  here: string | null;
  note: string | null;
};

export type TripRecord = {
  id: string;
  title: string;
  stats: import("@/lib/trip").TripStats;
  plan?: import("@/lib/trip").TripPlan;
  /** The recorded track this trip belongs to (My tracks). */
  trackId?: string;
  /** Where the anchor went down at the end, if it did. */
  anchoredAt?: LatLng;
};

export const MAX_TRIPS = 100;

/** "Track 1", "Track 2", … the next free number among the saved tracks. */
export function nextTrackName(drafts: Array<{ title: string }>): string {
  let n = 0;
  for (const d of drafts) {
    const m = /^Track (\d+)$/.exec(d.title.trim());
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `Track ${n + 1}`;
}

export type WxLayers = {
  wind: boolean;
  tide: boolean;
  current: boolean;
  waves: boolean;
};

export type WxModels = {
  ecmwf: boolean;
  gfs: boolean;
  ukmo: boolean;
  icon: boolean;
};

const DEFAULT_WX_LAYERS: WxLayers = { wind: true, tide: true, current: true, waves: true };
const DEFAULT_WX_MODELS: WxModels = { ecmwf: true, gfs: true, ukmo: false, icon: false };

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readWxLayers(value: unknown, fallback: WxLayers): WxLayers {
  const row = value && typeof value === "object" ? (value as Partial<WxLayers>) : {};
  const next = {
    wind: flag(row.wind, fallback.wind),
    tide: flag(row.tide, fallback.tide),
    current: flag(row.current, fallback.current),
    waves: flag(row.waves, fallback.waves),
  };
  return next.wind || next.tide || next.current || next.waves ? next : { ...DEFAULT_WX_LAYERS };
}

function readWxModels(value: unknown, fallback: WxModels): WxModels {
  const row = value && typeof value === "object" ? (value as Partial<WxModels>) : {};
  const next = {
    ecmwf: flag(row.ecmwf, fallback.ecmwf),
    gfs: flag(row.gfs, fallback.gfs),
    ukmo: flag(row.ukmo, fallback.ukmo),
    icon: flag(row.icon, fallback.icon),
  };
  return next.ecmwf || next.gfs || next.ukmo || next.icon ? next : { ...DEFAULT_WX_MODELS };
}

export type TextSize = "standard" | "large" | "xl";

export type HelmState = {
  reefId: string;
  flyTo: { lat: number; lng: number; zoom: number; nonce: number; fit?: "track" } | null;
  boat: BoatFix | null;
  lastFix: BoatFix | null;
  followBoat: boolean;
  /** While following, hold the boat just below screen centre. */
  boatLow: boolean;
  chartUp: ChartUp;
  imagery: ImageryId;
  /** The source before the current one, for the quick compare button. */
  prevImagery: ImageryId | null;
  labels: boolean;
  /** Latitude and longitude grid. */
  graticule: boolean;
  seamarks: boolean;
  depths: boolean;
  /** GBRMPA reef / cay / rock outlines overlay. */
  reefOutlines: boolean;
  /** Free official charts (NOAA in the USA) as an overlay where they exist. */
  officialCharts: boolean;
  /** GBR Marine Park zoning overlay. */
  parkZones: boolean;
  /** Live speed against the polar while underway (not saved). */
  perfLive: PerfLive | null;
  /** Rain radar overlay with loop. */
  radar: boolean;
  /** Radar frame on screen, and the nearest heavy-rain cell if it is closing on the boat. */
  radarInfo: { frameAt: number; latestAt: number; playing: boolean; cell: CellTrend | null } | null;
  panel: PanelId;
  /** Forecast pin. Null means the forecast is for the boat. */
  wxPin: LatLng | null;
  /** The press-and-hold card for the pin is showing (not saved). */
  pinCard: boolean;
  drawMode: DrawMode;
  draft: Waypoint[];
  activePassage: Passage | LocalDraft | null;
  anchor: AnchorWatch | null;
  alarmOn: boolean;
  alarmMuted: boolean;
  trackAlarm: boolean;
  gpsLost: boolean;
  /** False means a dead fix does not alarm. Remembered. */
  gpsAlarmOn: boolean;
  /** This GPS-lost warning was closed. Clears when a good fix returns. */
  gpsLostAck: boolean;
  steerSense: SteerSense;
  xteAlarmM: number;
  /** Soft tick on the line. Side cue past 2 m. */
  steerEar: boolean;
  /** Spoken prompts while following a track (next mark, turns, off the line). */
  voiceOn: boolean;
  /** Big steering view: course to steer and arrow only, for bright sun. */
  steerBig: boolean;
  /** A bend this sharp is kept when a track is cleaned. */
  trackTurnDeg: number;
  /** A point this far off a straight is kept when a track is cleaned. */
  trackChordM: number;
  demoPlaying: boolean;
  introOpen: boolean;
  drafts: LocalDraft[];
  /** The just-recorded track the rename sheet is naming. */
  renameTrackId: string | null;
  /** A library track shown on the chart before it is saved. */
  libraryPreview: LatLng[] | null;
  /** Show other skippers' shared anchorages on the chart (needs signal and the library). */
  sharedAnchorages: boolean;
  /** Land heights on the chart: hill shading and height lines. */
  landHeights: boolean;
  /** The trip being logged now (fixes go to the kv store as `trip:fixes:<id>`). */
  activeTrip: { id: string; startedAt: number; by: "record" | "follow"; plan?: import("@/lib/trip").TripPlan; passageId?: string } | null;
  /** Finished trips with their stats, newest first. */
  trips: TripRecord[];
  /** The trip open in the summary sheet. */
  tripView: string | null;
  /** A finished trip drawn on the chart coloured by speed, and the graph's cursor on it. */
  tripTrack: { id: string; topKn: number; series: Array<{ at: number; kn: number; lat: number; lng: number }> } | null;
  tripCursor: LatLng | null;
  /** Plan with this boat's real pace from past trips (`paceFactor`). */
  usePace: boolean;
  /** Keep the screen on while following or recording a route. */
  keepScreenOn: boolean;
  /** Phone low and not charging: animations step down (see useBatterySaver). Not persisted. */
  lowBattery: boolean;
  /** The shared anchorage tapped on the chart. */
  /**
   * AIS: where targets come from (off, aisstream.io with the skipper's own key, or a Signal K
   * server on the boat's Wi-Fi), and the close-approach alarm. The key stays on the phone and is
   * left out of backup files.
   */
  aisSource: "off" | "online" | "signalk";
  aisKey: string;
  aisHost: string;
  aisAlarm: { on: boolean; cpaNm: number; tcpaMin: number };
  /** Live targets and connection state (not saved). */
  aisTargets: import("@/lib/ais").AisTarget[];
  aisStatus: { state: "off" | "connecting" | "live" | "error"; note: string | null; at: number };
  aisCard: string | null;
  /** Weather panel tab (not saved), and Compare's hidden / pinned models (saved). */
  wxView: "forecast" | "compare" | "fishing";
  /** Fishing times in Weather, the pin card, arrivals and at anchor (off hides them all). */
  fishingOn: boolean;
  /** Coastal bars on the chart (Map → On the map). */
  barsOn: boolean;
  /** The bar card open (bar id), or null. */
  barCard: string | null;
  /** Bar reports this phone shared, with the secret to remove them. */
  myBarReports: Array<{ id: string; secret: string; barId: string }>;
  compareHidden: string[];
  comparePinned: string | null;
  /** Marine rescue log on / log off: the skipper's base and whether to remind them. */
  rescue: { on: boolean; name: string; vhf: string; phone: string; returnBy: number | null };
  /** Places on the chart (moorings, ramps, marinas...): on, and which kinds. */
  places: boolean;
  placeKinds: import("@/lib/place-library").PlaceKind[];
  /** Tapped place, and where "Add a place" was started (not saved). */
  placeCard: import("@/lib/place-library").SharedPlace | null;
  addPlaceAt: LatLng | null;
  /** Places this phone shared, with the secret that removes them. */
  myPlaces: Array<{ id: string; secret: string; lat: number; lng: number }>;
  anchorageCard: import("@/lib/anchorage-library").SharedAnchorage | null;
  /** Anchorages shared from this phone, with the secret that removes each. */
  mySharedAnchorages: Array<{ id: string; secret: string; lat: number; lng: number }>;
  gpsDenied: boolean;
  tapMode:
    | "none"
    | "place-boat"
    | "drop-anchor"
    | "resize-swing"
    | "draw-fence"
    | "draw-pack"
    | "route-start"
    | "route-finish";
  /** Measuring tool: the two draggable pins, or empty when off (not saved). */
  measurePts: LatLng[];
  /** Passage planner: start and finish taps, and the route shown on the chart. Not persisted. */
  routeStart: LatLng | null;
  routeFinish: LatLng | null;
  /** The skipper's turning points between start and finish (while picking: every tap so far). */
  routeVia: LatLng[];
  routePreview: LatLng[] | null;
  /** Predicted man-overboard drift (5/10/20 min) and where the inputs came from. Not persisted. */
  mobDrift: { points: DriftPoint[]; source: string } | null;
  /** Point on the route the timeline is scrubbed to. Not persisted. */
  routeCursor: LatLng | null;
  /** Planner choices, remembered between trips. */
  routePrefs: RoutePrefs;
  hookPreview: LatLng | null;
  /** Tap the chart to place the boat, then drop the hook. Not persisted. */
  hookArmed: boolean;
  /** Set-anchor wizard. Not persisted. Alarm stays off until the last confirm. */
  anchorStep: "place" | "depth" | "chain" | "scope" | "circle" | "watch" | null;
  /** Circle being dragged, before the alarm is armed. Not persisted. */
  circleDraft: { lat: number; lng: number; radiusM: number } | null;
  /** Swing area while setting the hook. Not persisted. */
  swingShape: "circle" | "draw";
  fenceDraft: LatLng[];
  chartZoom: number;
  sunlight: boolean;
  look: LookMode;
  /** Switch to night (red) view at sunset and back at sunrise. */
  autoNight: boolean;
  depthUnit: DepthUnit;
  lengthUnit: LengthUnit;
  /** First-run guide finished or skipped. */
  guideDone: boolean;
  /** Second phone pairing for remote watch (ntfy topic). */
  remoteWatch: { topic: string; boatName: string } | null;
  sunPunch: 1 | 2 | 3;
  /** Fetch the next zoom level and show it at half size, so photos are sharp on high-density screens. */
  sharpTiles: boolean;
  /** Seabed overlay: off, depth shading, or "too shallow for my draft at this tide". */
  depthLayer: "off" | "depth" | "lines" | "shallow";
  /** Weather drawn on the chart, its style, and the hour shown (hour not saved). */
  wxMapLayer: WxMapLayer | "off";
  wxMapStyle: "particles" | "arrows";
  /** Isobars over any weather layer (always shown on Pressure). */
  wxIsobars: boolean;
  /** Weather map model (ECMWF, GFS, ICON, UKMO); waves and current always from the marine model. */
  wxMapModel: string;
  wxMapAt: number;
  wxMapPlaying: boolean;
  wxMapInfo: { source: "live" | "saved" | "passage" | "none" | "loading" | "kept" | "busy"; fetchedAt: number | null; times: number[] } | null;
  /** Weather map: the point tapped for a readout (Windy-style), not saved. */
  wxProbe: LatLng | null;
  /**
   * Live view on the weather map (not saved): the radar frame (Rain, Storms) or satellite frame
   * (Cloud) shown, by time; null = the model forecast on the hourly slider.
   */
  wxLiveAt: number | null;
  wxLiveInfo: WxLiveInfo | null;
  /** Base map: satellite photo, vector chart, or chart lines over the photo. */
  baseMap: "photo" | "chart" | "lines";
  /** 3D reef view open (not saved). */
  reef3d: boolean;
  /** Tide height above mean sea level now (m), for the shallow-water overlay. Not saved. */
  tideNowMsl: number | null;
  /** Allen Coral Atlas sand / coral / seagrass overlay (needs VITE_BENTHIC_WMS). */
  benthic: boolean;
  /** Reader text size: Standard, Large (default) or Extra large. */
  textSize: TextSize;
  /** Extra contrast and colour on the satellite photo for reading water depth. */
  reefClarity: boolean;
  /** Photo filter that stretches the blues and greens to separate shallow from deep (real pixels only). */
  reefDepthLook: boolean;
  rode: RodeSetup;
  hull: BoatSetup;
  alarmSound: AlarmSoundId;
  wxHorizonH: number;
  /** Forecast chips the sailor last left on. Kept across close, pin and reload. */
  wxLayers: WxLayers;
  wxModels: WxModels;
  swingTrail: LatLng[];
  swingTrailOn: boolean;
  crumb: LatLng[];
  crumbOn: boolean;
  packDraft: LatLng[];
  packBox: BBox | null;
  offlinePacks: OfflinePack[];
  pinnedMark: number | null;
  /** Furthest course mark reached. Only moves forward until the track is reloaded or reversed. */
  courseMark: number;
  mob: MobMark | null;
  mobMuted: boolean;
};

type HelmActions = {
  setReef: (id: string) => void;
  fly: (lat: number, lng: number, zoom: number) => void;
  setBoat: (fix: BoatFix | null) => void;
  setFollowBoat: (v: boolean) => void;
  setBoatLow: (v: boolean) => void;
  cycleChartLock: () => void;
  /** One control: boat low, heading-up, ear on. Tap again to let the chart go. */
  followCourse: () => void;
  setChartUp: (v: ChartUp) => void;
  setImagery: (imagery: ImageryId) => void;
  /** Swap to the previous source (or the next one available) at the same spot. Returns the new source. */
  flipImagery: (shown?: string | null) => ImageryId;
  setLabels: (v: boolean) => void;
  setGraticule: (v: boolean) => void;
  setSeamarks: (v: boolean) => void;
  setDepths: (v: boolean) => void;
  setReefOutlines: (v: boolean) => void;
  setOfficialCharts: (v: boolean) => void;
  setParkZones: (v: boolean) => void;
  setRadar: (v: boolean) => void;
  setPerfLive: (v: PerfLive | null) => void;
  setRadarInfo: (v: HelmState["radarInfo"]) => void;
  setPanel: (panel: PanelId) => void;
  setWxPin: (p: LatLng | null) => void;
  setDrawMode: (mode: DrawMode) => void;
  finishRecording: () => boolean;
  setDraft: (wps: Waypoint[]) => void;
  appendDraft: (wp: Waypoint) => void;
  popDraft: () => void;
  setActivePassage: (p: Passage | LocalDraft | null) => void;
  dropAnchor: (lat: number, lng: number, radiusM?: number) => void;
  moveAnchor: (lat: number, lng: number) => void;
  startPlaceHook: () => void;
  setHookNow: () => void;
  beginAnchorSet: () => void;
  cancelAnchorSet: () => void;
  setAnchorStep: (step: HelmState["anchorStep"]) => void;
  setCircleDraft: (p: { lat: number; lng: number; radiusM?: number } | null) => void;
  setSwingShape: (shape: "circle" | "draw") => void;
  setFenceDraft: (pts: LatLng[]) => void;
  undoCircle: () => void;
  acceptCircle: () => void;
  confirmAnchorAlarm: () => void;
  cancelPlaceHook: () => void;
  setHookPreview: (p: LatLng | null) => void;
  setAnchorRadius: (radiusM: number, locked?: boolean) => void;
  startResizeSwing: () => void;
  startDrawFence: () => void;
  appendFencePoint: (p: LatLng) => void;
  popFencePoint: () => void;
  commitFence: () => void;
  clearFence: () => void;
  weighAnchor: () => void;
  setAlarmOn: (v: boolean) => void;
  setAlarmMuted: (v: boolean) => void;
  setTrackAlarm: (v: boolean) => void;
  setGpsLost: (v: boolean) => void;
  setGpsAlarmOn: (v: boolean) => void;
  ackGpsLost: () => void;
  clearGpsLostAck: () => void;
  setSteerSense: (v: SteerSense) => void;
  setXteAlarmM: (m: number) => void;
  setSteerEar: (v: boolean) => void;
  setVoiceOn: (on: boolean) => void;
  setSteerBig: (on: boolean) => void;
  setTrackTurnDeg: (deg: number) => void;
  setTrackChordM: (m: number) => void;
  setDemoPlaying: (v: boolean) => void;
  dismissIntro: () => void;
  saveDraft: (draft: Omit<LocalDraft, "localId" | "savedAt">) => LocalDraft;
  updateDraft: (localId: string, patch: Partial<Omit<LocalDraft, "localId">>) => void;
  removeDraft: (localId: string) => void;
  setGpsDenied: (v: boolean) => void;
  setTapMode: (mode: HelmState["tapMode"]) => void;
  setChartZoom: (z: number) => void;
  setSunlight: (v: boolean) => void;
  setLook: (v: LookMode) => void;
  setAutoNight: (v: boolean) => void;
  setDepthUnit: (v: DepthUnit) => void;
  setGuideDone: (v: boolean) => void;
  setRemoteWatch: (v: { topic: string; boatName: string } | null) => void;
  /** Start a new passage plan: tap the start, then the finish. */
  beginRoutePlan: () => void;
  setRouteStart: (p: LatLng | null) => void;
  setRouteFinish: (p: LatLng | null) => void;
  addRouteWaypoint: (p: LatLng) => void;
  undoRouteWaypoint: () => void;
  finishRouteHere: () => void;
  editRouteWaypoints: () => void;
  setRoutePreview: (pts: LatLng[] | null) => void;
  setRouteCursor: (p: LatLng | null) => void;
  setMobDrift: (d: { points: DriftPoint[]; source: string } | null) => void;
  setRoutePrefs: (p: Partial<RoutePrefs>) => void;
  endRoutePlan: () => void;
  setLengthUnit: (v: LengthUnit) => void;
  cycleLook: () => void;
  setSunPunch: (n: 1 | 2 | 3) => void;
  setSharpTiles: (v: boolean) => void;
  setDepthLayer: (v: "off" | "depth" | "lines" | "shallow") => void;
  setWxMap: (
    p: Partial<Pick<HelmState, "wxMapLayer" | "wxMapStyle" | "wxMapAt" | "wxMapInfo" | "wxMapPlaying" | "wxProbe" | "wxMapModel" | "wxLiveAt" | "wxLiveInfo" | "wxIsobars">>,
  ) => void;
  setTideNowMsl: (v: number | null) => void;
  setBenthic: (v: boolean) => void;
  /** Put the two measuring pins on the chart (default: across the middle of the view). */
  startMeasure: (a?: LatLng, b?: LatLng) => void;
  endMeasure: () => void;
  setTextSize: (v: TextSize) => void;
  setReefClarity: (v: boolean) => void;
  setReefDepthLook: (v: boolean) => void;
  setRode: (partial: Partial<RodeSetup>) => void;
  setHull: (partial: Partial<BoatSetup>) => void;
  setAlarmSound: (id: AlarmSoundId) => void;
  setWxHorizonH: (h: number) => void;
  setWxLayers: (layers: WxLayers) => void;
  setWxModels: (models: WxModels) => void;
  setSwingTrailOn: (v: boolean) => void;
  setCrumbOn: (v: boolean) => void;
  clearCrumb: () => void;
  reverseTrack: () => boolean;
  startDrawPack: () => void;
  appendPackCorner: (p: LatLng) => void;
  setPackDrag: (a: LatLng, b: LatLng | null) => void;
  commitPackBox: () => boolean;
  popPackCorner: () => void;
  clearPackBox: () => void;
  setPackBox: (b: BBox | null) => void;
  setOfflinePacks: (packs: OfflinePack[]) => void;
  setPinnedMark: (i: number | null) => void;
  setCourseMark: (n: number) => void;
  dropMob: () => boolean;
  clearMob: () => void;
  setMobMuted: (v: boolean) => void;
};

function isBoatFix(v: unknown): v is BoatFix {
  if (!v || typeof v !== "object") return false;
  const f = v as BoatFix;
  return Number.isFinite(f.lat) && Number.isFinite(f.lng);
}

function isMobMark(v: unknown): v is MobMark {
  if (!v || typeof v !== "object") return false;
  const m = v as MobMark;
  return Number.isFinite(m.lat) && Number.isFinite(m.lng);
}

function asLastKnown(fix: BoatFix): BoatFix {
  return {
    ...fix,
    source: "last",
    speedMs: 0,
  };
}

function bowOf(fix: BoatFix | null, hull: BoatSetup): LatLng | null {
  if (!fix) return null;
  return bowFromGps(fix, fix.heading, hull);
}

function watchRadius(rode: RodeSetup, hull: BoatSetup): number {
  return rodeMath(rode, gpsReachM(hull)).radiusM;
}

function reefOpen(id: string) {
  const reef = getReef(id);
  return { lat: reef.lat, lng: reef.lng, zoom: reef.zoom, nonce: 1 };
}

function ghostHook(fix: BoatFix | null, hull: BoatSetup, rode: RodeSetup): LatLng | null {
  const bow = bowOf(fix, hull);
  if (!bow || !fix) return null;
  return hookAstern({ ...bow, heading: fix.heading }, rode);
}

const FIX_KEEP_M = 50;
const FIX_KEEP_MS = 60_000;

function keepSavedFix(prev: BoatFix | null, next: BoatFix): boolean {
  if (next.source === "placed") return true;
  if (next.source !== "gps") return false;
  if (!prev) return true;
  if (haversineMeters(prev, next) >= FIX_KEEP_M) return true;
  const at = Number.isFinite(next.at) ? next.at : Date.now();
  const prevAt = Number.isFinite(prev.at) ? prev.at : 0;
  return at - prevAt >= FIX_KEEP_MS;
}

const persistIds = new WeakMap<object, number>();
let persistSeq = 1;
function persistId(v: unknown): number {
  if (!v || typeof v !== "object") return 0;
  let id = persistIds.get(v);
  if (!id) {
    id = persistSeq++;
    persistIds.set(v, id);
  }
  return id;
}

function persistSig(state: Record<string, unknown>): string {
  const fix = state.lastFix as BoatFix | null;
  return [
    state.imagery,
    state.labels,
    state.graticule,
    state.seamarks,
    state.depths,
    state.reefOutlines,
    state.officialCharts,
    state.parkZones,
    state.radar,
    state.sunlight,
    state.sharpTiles,
    state.depthLayer,
    state.wxMapLayer,
    state.baseMap,
    state.wxMapModel,
    state.wxIsobars,
    state.benthic,
    state.textSize,
    state.reefClarity,
    state.reefDepthLook,
    state.sharedAnchorages,
    state.landHeights,
    state.activeTrip,
    persistId(state.trips),
    state.usePace,
    state.keepScreenOn,
    state.fishingOn,
    state.barsOn,
    persistId(state.myBarReports),
    state.mySharedAnchorages,
    state.places,
    state.placeKinds,
    state.rescue,
    state.compareHidden,
    state.comparePinned,
    state.aisSource,
    state.aisKey,
    state.aisHost,
    state.aisAlarm,
    state.myPlaces,
    state.look,
    state.autoNight,
    state.depthUnit,
    state.guideDone,
    persistId(state.remoteWatch),
    persistId(state.routePrefs),
    state.lengthUnit,
    state.sunPunch,
    state.chartUp,
    state.boatLow,
    state.steerSense,
    state.xteAlarmM,
    state.steerEar,
    state.voiceOn,
    state.steerBig,
    state.trackTurnDeg,
    state.trackChordM,
    state.alarmSound,
    state.gpsAlarmOn,
    state.wxHorizonH,
    state.swingTrailOn,
    state.crumbOn,
    persistId(state.drafts),
    persistId(state.lastFix),
    fix?.lat,
    fix?.lng,
    fix?.at,
    persistId(state.rode),
    persistId(state.hull),
    persistId(state.wxLayers),
    persistId(state.wxModels),
    persistId(state.crumb),
    persistId(state.mob),
    persistId(state.anchor),
  ].join("|");
}

let savedPersistSig = "";
let savedAnchorId = -1;
let pendingWrite: { name: string; value: { state: unknown; version?: number } } | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
/** Settings and tracks are saved at most this often; the anchor is saved at once. */
const PERSIST_DEBOUNCE_MS = 4_000;

export function flushHelmWrite() {
  if (writeTimer != null) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  const w = pendingWrite;
  pendingWrite = null;
  if (!w || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(w.name, JSON.stringify(w.value));
  } catch {
    /* quota exceeded or storage blocked: keep running, the watch is in memory */
  }
}

if (typeof document !== "undefined") {
  // The OS may kill a backgrounded app without warning: write before that can happen.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushHelmWrite();
  });
  window.addEventListener("pagehide", flushHelmWrite);
}

export function isAnchorWatch(v: unknown): v is AnchorWatch {
  if (!v || typeof v !== "object") return false;
  const a = v as AnchorWatch;
  const okFence =
    a.fence === null ||
    (Array.isArray(a.fence) &&
      a.fence.every((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)));
  return (
    Number.isFinite(a.lat) &&
    Number.isFinite(a.lng) &&
    Number.isFinite(a.radiusM) &&
    a.radiusM > 0 &&
    Number.isFinite(a.droppedAt) &&
    typeof a.radiusLocked === "boolean" &&
    okFence
  );
}

const helmStorage = {
  getItem: (name: string) => {
    if (typeof localStorage === "undefined") return null;
    try {
      const raw = localStorage.getItem(name);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { state: unknown; version?: number };
      if (!parsed || typeof parsed !== "object" || !("state" in parsed)) return null;
      if (parsed.state && typeof parsed.state === "object") {
        savedPersistSig = persistSig(parsed.state as Record<string, unknown>);
      }
      return parsed;
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: { state: unknown; version?: number }) => {
    if (typeof localStorage === "undefined") return;
    const state = value.state;
    if (!state || typeof state !== "object") return;
    const sig = persistSig(state as Record<string, unknown>);
    if (sig === savedPersistSig) return;
    savedPersistSig = sig;
    pendingWrite = { name, value };
    const anchorId = persistId((state as { anchor?: unknown }).anchor);
    if (anchorId !== savedAnchorId) {
      savedAnchorId = anchorId;
      flushHelmWrite();
      return;
    }
    writeTimer ??= setTimeout(flushHelmWrite, PERSIST_DEBOUNCE_MS);
  },
  removeItem: (name: string) => {
    savedPersistSig = "";
    pendingWrite = null;
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(name);
  },
};

/** Restore a saved unit and make the formatters use it. */
function applyDepthUnit(v: unknown, fallback: DepthUnit): DepthUnit {
  const u = isDepthUnit(v) ? v : fallback;
  setUnits({ depth: u });
  return u;
}

function applyLengthUnit(v: unknown, fallback: LengthUnit): LengthUnit {
  const u = isLengthUnit(v) ? v : fallback;
  setUnits({ length: u });
  return u;
}

export type RoutePrefs = {
  boatType: BoatType;
  /** Motor when predicted sailing speed is below this (0 = off). */
  motorBelowKn: number;
  /** Motor when the wind is below this (0 = off). */
  motorWindBelowKn: number;
  /** Wind on the nose: motor straight into it instead of tacking. */
  motorOnNose: boolean;
  motorKn: number;
  limits: Limits;
  preset: RoutePreset;
  rules: RouteRules;
  /** Weather models to route on; the first is the main one. */
  models: string[];
  sails: SailDef[];
  /** This boat's own speed against the polar, learned while sailing. */
  learned: LearnedPolar;
  /** Route with the learned polar instead of the built-in one. */
  useLearned: boolean;
  /** Engine running: pauses learning (GPS can't tell). */
  engineOn: boolean;
  /** Fuel burn at cruising speed, litres per hour (0 = don't show fuel). */
  fuelLph: number;
  /** The skipper's own polar numbers (15 kn true wind) and pointing angle; null = built-in. */
  tune: PolarTune | null;
  /** Keep routes out of water shallower than this, metres (null = draft + 1 m). */
  minDepthM: number | null;
  /** Measure that depth at mean sea level or at the lowest tide (safer). */
  depthAt: "msl" | "low";
};

/** Boat profile for the router from the route settings. */
export function boatPerfOf(prefs: RoutePrefs, loaM: number): BoatPerf {
  return {
    type: prefs.boatType,
    loaM,
    motorBelowKn: prefs.motorBelowKn,
    motorWindBelowKn: prefs.motorWindBelowKn,
    motorOnNose: prefs.motorOnNose,
    motorKn: prefs.motorKn,
    ...(prefs.useLearned ? { learned: prefs.learned } : {}),
    ...(prefs.tune && prefs.boatType !== "motor" ? { tune: prefs.tune } : {}),
    ...paceNow(),
  };
}

/** The boat's real pace from finished trips, when the skipper has turned it on. */
function paceNow(): { pace?: number } {
  const st = useHelm.getState?.();
  if (!st?.usePace) return {};
  const k = paceFactor(st.trips);
  return k ? { pace: k } : {};
}

export type RoutePreset = "family" | "delivery" | "racing" | "custom";

/** Starting points; any change afterwards makes the preset "custom". */
export const ROUTE_PRESETS: Record<Exclude<RoutePreset, "custom">, { label: string; detail: string; motorDetail: string; prefs: Partial<RoutePrefs> }> = {
  family: {
    label: "Family cruising",
    detail: "Cautious limits, keeps clear of storms, squalls and wind over tide, daylight arrivals.",
    motorDetail: "Cautious limits, keeps clear of storms, squalls and wind over tide, daylight arrivals.",
    prefs: {
      limits: { maxWindKn: 20, maxGustKn: 28, maxWaveM: 2 },
      motorBelowKn: 4,
      motorWindBelowKn: 6,
      rules: { thunder: "avoid", squall: "avoid", windOverTide: "avoid", night: "avoid", comfortWeight: 0.85 },
    },
  },
  delivery: {
    label: "Delivery",
    detail: "Efficient and tolerant, prefers to avoid hazards, motors through calms.",
    motorDetail: "Efficient and tolerant, prefers to avoid hazards.",
    prefs: {
      limits: { maxWindKn: 28, maxGustKn: 38, maxWaveM: 3 },
      motorBelowKn: 4,
      motorWindBelowKn: 0,
      rules: { thunder: "penalise", squall: "penalise", windOverTide: "penalise", night: "warn", comfortWeight: 0.3 },
    },
  },
  racing: {
    label: "Racing",
    detail: "Fastest route, wide limits, hazards shown as warnings only, no engine.",
    motorDetail: "Fastest route, wide limits, hazards shown as warnings only.",
    prefs: {
      limits: { maxWindKn: 35, maxGustKn: 45, maxWaveM: 4 },
      motorBelowKn: 0,
      motorWindBelowKn: 0,
      rules: { thunder: "warn", squall: "warn", windOverTide: "warn", night: "ignore", comfortWeight: 0 },
    },
  },
};

export const DEFAULT_ROUTE_PREFS: RoutePrefs = {
  boatType: "mono",
  motorBelowKn: 3,
  motorWindBelowKn: 0,
  motorOnNose: false,
  motorKn: 6,
  limits: DEFAULT_LIMITS,
  preset: "custom",
  rules: DEFAULT_RULES,
  models: ["ecmwf", "gfs"],
  sails: DEFAULT_SAILS,
  learned: EMPTY_LEARNED,
  useLearned: false,
  engineOn: false,
  fuelLph: 0,
  tune: null,
  minDepthM: null,
  depthAt: "low",
};

function readTune(v: unknown, num: (x: unknown, d: number, lo: number, hi: number) => number): PolarTune | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Partial<PolarTune>;
  return {
    pointingDeg: Math.round(num(t.pointingDeg, 40, 20, 60)),
    closeHauledKn: num(t.closeHauledKn, 5.5, 0.5, 40),
    closeReachKn: num(t.closeReachKn, 6.5, 0.5, 40),
    beamKn: num(t.beamKn, 7, 0.5, 40),
    runKn: num(t.runKn, 6, 0.5, 40),
  };
}

function readRoutePrefs(v: unknown): RoutePrefs {
  const p = (v ?? {}) as Partial<RoutePrefs>;
  const num = (x: unknown, d: number, lo: number, hi: number) =>
    typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
  const l = (p.limits ?? {}) as Partial<Limits>;
  return {
    boatType: readBoatType(p.boatType),
    motorBelowKn: num(p.motorBelowKn, 3, 0, 10),
    motorWindBelowKn: num(p.motorWindBelowKn, 0, 0, 20),
    motorOnNose: typeof p.motorOnNose === "boolean" ? p.motorOnNose : false,
    motorKn: num(p.motorKn, 6, 2, 45),
    limits: {
      maxWindKn: num(l.maxWindKn, DEFAULT_LIMITS.maxWindKn, 8, 50),
      maxGustKn: num(l.maxGustKn, DEFAULT_LIMITS.maxGustKn, 10, 60),
      maxWaveM: num(l.maxWaveM, DEFAULT_LIMITS.maxWaveM, 0.5, 8),
    },
    preset: p.preset === "family" || p.preset === "delivery" || p.preset === "racing" ? p.preset : "custom",
    rules: readRules(p.rules),
    models: Array.isArray(p.models) && p.models.length && p.models.every((m) => typeof m === "string")
      ? p.models.slice(0, 4)
      : DEFAULT_ROUTE_PREFS.models,
    sails: readSails(p.sails),
    learned: readLearned(p.learned),
    useLearned: p.useLearned === true,
    engineOn: p.engineOn === true,
    fuelLph: Math.round(num(p.fuelLph, 0, 0, 500) * 10) / 10,
    tune: readTune(p.tune, num),
    minDepthM: typeof p.minDepthM === "number" && Number.isFinite(p.minDepthM) ? Math.round(Math.min(50, Math.max(0.5, p.minDepthM)) * 10) / 10 : null,
    depthAt: p.depthAt === "msl" ? "msl" : "low",
  };
}

function readRules(v: unknown): RouteRules {
  const r = (v ?? {}) as Partial<RouteRules>;
  return {
    thunder: isTreat(r.thunder) ? r.thunder : DEFAULT_RULES.thunder,
    squall: isTreat(r.squall) ? r.squall : DEFAULT_RULES.squall,
    windOverTide: isTreat(r.windOverTide) ? r.windOverTide : DEFAULT_RULES.windOverTide,
    night: isTreat(r.night) ? r.night : DEFAULT_RULES.night,
    comfortWeight:
      typeof r.comfortWeight === "number" && Number.isFinite(r.comfortWeight)
        ? Math.min(1, Math.max(0, r.comfortWeight))
        : DEFAULT_RULES.comfortWeight,
  };
}

export const useHelm = create<HelmState & HelmActions>()(
  persist(
    (set, get) => ({
      reefId: DEFAULT_REEF_ID,
      flyTo: reefOpen(DEFAULT_REEF_ID),
      boat: null,
      lastFix: null,
      followBoat: false,
      boatLow: false,
      chartUp: "north",
      imagery: "auto",
      prevImagery: null,
      labels: true,
      graticule: false,
      seamarks: false,
      depths: false,
      reefOutlines: false,
      officialCharts: false,
      parkZones: false,
      radar: false,
      radarInfo: null,
      perfLive: null,
      panel: null,
      drawMode: "idle",
      draft: [],
      activePassage: null,
      anchor: null,
      alarmOn: false,
      alarmMuted: false,
      trackAlarm: false,
      gpsLost: false,
      gpsAlarmOn: true,
      gpsLostAck: false,
      steerSense: "cut",
      xteAlarmM: 1,
      steerEar: true,
      voiceOn: true,
      steerBig: false,
      trackTurnDeg: 30,
      trackChordM: 8,
      demoPlaying: false,
      introOpen: false,
      drafts: [],
      renameTrackId: null,
      libraryPreview: null,
      sharedAnchorages: true,
      landHeights: false,
      activeTrip: null,
      trips: [],
      tripView: null,
      tripTrack: null,
      tripCursor: null,
      usePace: false,
      keepScreenOn: true,
      lowBattery: false,
      anchorageCard: null,
      rescue: { on: true, name: "", vhf: "", phone: "", returnBy: null },
      wxView: "forecast",
      fishingOn: true,
      barsOn: true,
      barCard: null,
      myBarReports: [],
      compareHidden: [],
      comparePinned: null,
      aisSource: "off",
      aisKey: "",
      aisHost: "",
      aisAlarm: { on: true, cpaNm: 0.5, tcpaMin: 15 },
      aisTargets: [],
      aisStatus: { state: "off", note: null, at: 0 },
      aisCard: null,
      places: true,
      placeKinds: [...PLACE_KINDS],
      placeCard: null,
      addPlaceAt: null,
      myPlaces: [],
      mySharedAnchorages: [],
      gpsDenied: false,
      tapMode: "none",
      measurePts: [],
      wxPin: null,
      pinCard: false,
      hookPreview: null,
      hookArmed: false,
      anchorStep: null,
      circleDraft: null,
      swingShape: "circle",
      fenceDraft: [],
      chartZoom: 3,
      sunlight: false,
      look: "normal",
      autoNight: false,
      depthUnit: "m",
      guideDone: false,
      remoteWatch: null,
      routeStart: null,
      routeFinish: null,
      routeVia: [],
      routePreview: null,
      routeCursor: null,
      mobDrift: null,
      routePrefs: DEFAULT_ROUTE_PREFS,
      lengthUnit: "m",
      sunPunch: 2,
      textSize: "large",
      depthLayer: "off",
      baseMap: "photo",
      wxMapLayer: "off",
      wxMapStyle: "particles",
      wxIsobars: false,
      wxMapModel: "ecmwf",
      wxMapAt: Date.now(),
      wxMapPlaying: false,
      wxMapInfo: null,
      wxProbe: null,
      wxLiveAt: null,
      wxLiveInfo: null,
      reef3d: false,
      tideNowMsl: null,
      benthic: false,
      sharpTiles: typeof window !== "undefined" && (window.devicePixelRatio ?? 1) >= 2,
      reefClarity: false,
      reefDepthLook: false,
      rode: DEFAULT_RODE,
      hull: DEFAULT_BOAT,
      alarmSound: "klaxon",
      wxHorizonH: 48,
      wxLayers: { ...DEFAULT_WX_LAYERS },
      wxModels: { ...DEFAULT_WX_MODELS },
      swingTrail: [],
      swingTrailOn: true,
      crumb: [],
      crumbOn: true,
      packDraft: [],
      packBox: null,
      offlinePacks: [],
      pinnedMark: null,
      courseMark: 0,
      mob: null,
      mobMuted: false,

      setReef: (id) => {
        const reef = getReef(id);
        set({
          reefId: id,
          flyTo: { lat: reef.lat, lng: reef.lng, zoom: reef.zoom, nonce: Date.now() },
          followBoat: false,
          panel: null,
        });
      },
      fly: (lat, lng, zoom) =>
        set({ flyTo: { lat, lng, zoom, nonce: Date.now() } }),
      setBoat: (fix) => {
        const s = get();
        const lastFix = fix && keepSavedFix(s.lastFix, fix) ? fix : s.lastFix;
        let swingTrail = s.swingTrail;
        if (fix && s.anchor?.radiusLocked && s.swingTrailOn) {
          swingTrail = appendSwingTrail(swingTrail, fix);
        }
        let crumb = s.crumb;
        if (
          fix &&
          s.drawMode === "record" &&
          s.crumbOn &&
          (fix.source === "gps" || fix.source === "demo") &&
          // Poor fixes and drift while stopped are what made recorded tracks jagged.
          (fix.accuracy == null || fix.accuracy <= 15) &&
          !(fix.speedMs < 0.25 && crumb.length > 0)
        ) {
          crumb = appendTrail(crumb, fix, 3);
        }
        if (
          fix === s.boat &&
          lastFix === s.lastFix &&
          swingTrail === s.swingTrail &&
          crumb === s.crumb
        ) {
          return;
        }
        set({ boat: fix, lastFix, swingTrail, crumb });
      },
      setFollowBoat: (v) => set({ followBoat: v }),
      setBoatLow: (boatLow) =>
        set({ boatLow, followBoat: boatLow ? true : get().followBoat }),
      cycleChartLock: () => {
        const s = get();
        if (!s.followBoat) {
          set({ followBoat: true });
          return;
        }
        if (s.chartUp !== "heading") {
          set({ followBoat: true, chartUp: "heading", boatLow: true });
          return;
        }
        set({ followBoat: true, chartUp: "north", boatLow: false });
      },
      followCourse: () => {
        const s = get();
        const tracking = Boolean(s.activePassage && s.activePassage.waypoints.length >= 2);
        const engaged =
          s.followBoat && s.chartUp === "heading" && (!tracking || s.boatLow);
        if (engaged) {
          set({ followBoat: false });
          return;
        }
        set({
          followBoat: true,
          chartUp: "heading",
          boatLow: tracking ? true : s.boatLow,
          steerEar: tracking ? true : s.steerEar,
          panel: null,
        });
      },
      setChartUp: (chartUp) => set({ chartUp }),
      setImagery: (imagery) => {
        const cur = get().imagery;
        set(imagery === cur ? { imagery } : { imagery, prevImagery: cur });
      },
      flipImagery: (shown) => {
        const cur = get().imagery;
        const prev = get().prevImagery;
        // Always compare two real sources: Auto may already be showing the one we'd flip to.
        const list = availableImagery().map((im) => im.id).filter((id) => id !== "auto");
        const now = cur === "auto" ? (shown ?? list[0]) : cur;
        const next = list[(list.indexOf(now as (typeof list)[number]) + 1) % Math.max(1, list.length)] ?? cur;
        const target = prev && prev !== "auto" && prev !== now && usableImagery(prev) === prev ? prev : next;
        // From Auto, "back" means the photo Auto was showing.
        set({ imagery: target, prevImagery: cur === "auto" && now && isImageryId(now) ? now : cur });
        return target;
      },
      setLabels: (labels) => set({ labels }),
      setGraticule: (graticule) => set({ graticule }),
      setSeamarks: (v) => set({ seamarks: v }),
      setDepths: (v) => set({ depths: v }),
      setReefOutlines: (v) => set({ reefOutlines: v }),
      setOfficialCharts: (v) => set({ officialCharts: v }),
      setParkZones: (v) => set({ parkZones: v }),
      setRadar: (v) => set(v ? { radar: true } : { radar: false, radarInfo: null }),
      setRadarInfo: (v) => set({ radarInfo: v }),
      setPerfLive: (v) => set({ perfLive: v }),
      setPanel: (panel) => set({ panel }),
      setWxPin: (wxPin) => set({ wxPin }),
      setDrawMode: (drawMode) => {
        const s = get();
        const seed =
          drawMode === "record" && s.draft.length === 0 && s.boat
            ? [{ lat: s.boat.lat, lng: s.boat.lng, label: "Start" } as Waypoint]
            : s.draft;
        set({
          drawMode,
          draft: seed,
          tapMode: drawMode === "draw" ? "none" : s.tapMode,
          followBoat: drawMode === "record" ? true : s.followBoat,
        });
      },
      finishRecording: () => {
        const s = get();
        if (s.drawMode !== "record") return false;
        const pts = [...s.draft];
        const boat = s.boat;
        const last = pts[pts.length - 1];
        if (boat && (!last || haversineMeters(last, boat) >= 2)) {
          pts.push({ lat: boat.lat, lng: boat.lng });
        }
        if (pts.length < 2) {
          set({ drawMode: "idle", draft: [] });
          return false;
        }
        const clean = simplifyTrack(pts, {
          turnDeg: s.trackTurnDeg,
          chordM: s.trackChordM,
        });
        const waypoints = clean.map((w, i) => ({
          lat: w.lat,
          lng: w.lng,
          label: i === 0 ? "Start" : i === clean.length - 1 ? "Stop" : `WP ${i + 1}`,
        }));
        const recorded: LocalDraft = {
          localId: `rec-${Date.now()}`,
          title: nextTrackName(s.drafts),
          region: "",
          notes: "",
          kind: "passage",
          waypoints,
          savedAt: new Date().toISOString(),
        };
        set({
          drafts: [recorded, ...s.drafts].slice(0, MAX_TRACKS),
          activePassage: recorded,
          draft: [],
          drawMode: "idle",
          // Ask for a name and a comment straight away (both optional).
          panel: "rename",
          renameTrackId: recorded.localId,
          courseMark: 0,
          pinnedMark: null,
          followBoat: true,
        });
        return true;
      },
      setDraft: (draft) => set({ draft }),
      appendDraft: (wp) => set({ draft: [...get().draft, wp] }),
      popDraft: () => set({ draft: get().draft.slice(0, -1) }),
      setActivePassage: (activePassage) => {
        const pts = activePassage?.waypoints ?? [];
        const fit = pts.length >= 2 ? fitTrackView(pts) : null;
        const point = pts[0];
        set({
          activePassage,
          pinnedMark: null,
          courseMark: 0,
          panel: null,
          followBoat: pts.length >= 2 ? false : get().followBoat,
          flyTo: fit
            ? { ...fit, fit: "track", nonce: Date.now() }
            : point
              ? { lat: point.lat, lng: point.lng, zoom: 17, nonce: Date.now() }
              : get().flyTo,
        });
      },
      dropAnchor: (lat, lng, radiusM) => {
        const radius = radiusM ?? watchRadius(get().rode, get().hull);
        const boat = get().boat;
        set({
          anchor: {
            lat,
            lng,
            radiusM: radius,
            droppedAt: Date.now(),
            radiusLocked: false,
            fence: null,
          },
          alarmOn: false,
          alarmMuted: false,
          panel: null,
          tapMode: "none",
          hookPreview: null,
          fenceDraft: [],
          swingTrail: boat ? [{ lat: boat.lat, lng: boat.lng }] : [],
          swingTrailOn: get().swingTrailOn,
        });
      },
      moveAnchor: (lat, lng) => {
        const a = get().anchor;
        if (!a || a.radiusLocked) return;
        set({
          anchor: { ...a, lat, lng },
          hookPreview: null,
        });
      },
      startPlaceHook: () => {
        const s = get();
        if (!s.boat) {
          set({ tapMode: "place-boat", panel: null, hookPreview: null, hookArmed: false, fenceDraft: [] });
          return;
        }
        set({
          tapMode: "drop-anchor",
          panel: null,
          followBoat: false,
          hookArmed: false,
          hookPreview: ghostHook(s.boat, s.hull, s.rode),
          fenceDraft: [],
          flyTo: {
            lat: s.boat.lat,
            lng: s.boat.lng,
            zoom: Math.max(s.chartZoom, HELM_ZOOM),
            nonce: Date.now(),
          },
        });
      },
      setHookNow: () => {
        const s = get();
        if (!s.boat) {
          set({
            tapMode: "place-boat",
            panel: null,
            hookPreview: null,
            hookArmed: true,
            fenceDraft: [],
          });
          return;
        }
        const hook = ghostHook(s.boat, s.hull, s.rode);
        if (!hook) {
          set({ tapMode: "place-boat", panel: null, hookArmed: true, hookPreview: null });
          return;
        }
        set({
          anchor: {
            lat: hook.lat,
            lng: hook.lng,
            radiusM: watchRadius(s.rode, s.hull),
            droppedAt: Date.now(),
            radiusLocked: false,
            fence: null,
          },
          alarmOn: false,
          alarmMuted: false,
          panel: "anchor",
          tapMode: "none",
          hookPreview: null,
          hookArmed: false,
          fenceDraft: [],
          followBoat: false,
          swingTrail: [{ lat: s.boat.lat, lng: s.boat.lng }],
          flyTo: {
            lat: s.boat.lat,
            lng: s.boat.lng,
            zoom: Math.max(s.chartZoom, HELM_ZOOM),
            nonce: Date.now(),
          },
        });
      },
      beginAnchorSet: () => {
        const s = get();
        if (s.anchor) return;
        const fix = s.boat ?? s.lastFix;
        if (!fix) {
          set({
            anchorStep: "place",
            tapMode: "place-boat",
            panel: null,
            hookArmed: false,
            hookPreview: null,
            circleDraft: null,
            swingShape: "circle",
            fenceDraft: [],
            followBoat: false,
          });
          return;
        }
        set({
          boat: s.boat ?? asLastKnown(fix),
          anchorStep: "depth",
          tapMode: "none",
          panel: null,
          hookArmed: false,
          hookPreview: null,
          circleDraft: null,
          swingShape: "circle",
          fenceDraft: [],
          followBoat: false,
        });
      },
      cancelAnchorSet: () =>
        set({
          anchorStep: null,
          circleDraft: null,
          swingShape: "circle",
          fenceDraft: [],
          hookPreview: null,
          hookArmed: false,
          tapMode: "none",
          panel: null,
        }),
      setAnchorStep: (anchorStep) => set({ anchorStep, panel: null }),
      setCircleDraft: (p) => {
        if (!p) {
          set({ circleDraft: null, hookPreview: null });
          return;
        }
        const radiusM =
          p.radiusM ?? get().circleDraft?.radiusM ?? watchRadius(get().rode, get().hull);
        set({
          circleDraft: { lat: p.lat, lng: p.lng, radiusM },
          hookPreview: { lat: p.lat, lng: p.lng },
        });
      },
      setSwingShape: (swingShape) =>
        set(swingShape === "circle" ? { swingShape, fenceDraft: [] } : { swingShape }),
      setFenceDraft: (fenceDraft) => set({ fenceDraft }),
      undoCircle: () => {
        const s = get();
        const hook = s.boat ? ghostHook(s.boat, s.hull, s.rode) : null;
        const radiusM = watchRadius(s.rode, s.hull);
        set({
          anchorStep: "circle",
          tapMode: "drop-anchor",
          panel: null,
          followBoat: false,
          circleDraft: hook ? { lat: hook.lat, lng: hook.lng, radiusM } : null,
          hookPreview: hook,
          swingShape: "circle",
          fenceDraft: [],
        });
      },
      acceptCircle: () => {
        const s = get();
        const drawn = s.swingShape === "draw" && s.fenceDraft.length >= 3;
        if (!drawn && !s.circleDraft) return;
        if (s.swingShape === "draw" && !drawn) return;
        set({ anchorStep: "watch", tapMode: "none", panel: null });
      },
      confirmAnchorAlarm: () => {
        const s = get();
        const drawn = s.swingShape === "draw" && s.fenceDraft.length >= 3 ? s.fenceDraft : null;
        const d =
          s.circleDraft ??
          (drawn
            ? {
                lat: drawn.reduce((n, p) => n + p.lat, 0) / drawn.length,
                lng: drawn.reduce((n, p) => n + p.lng, 0) / drawn.length,
                radiusM: 40,
              }
            : null);
        if (!d) return;
        set({
          anchor: {
            lat: d.lat,
            lng: d.lng,
            radiusM: d.radiusM,
            droppedAt: Date.now(),
            radiusLocked: true,
            fence: drawn,
          },
          alarmOn: false,
          alarmMuted: false,
          panel: null,
          tapMode: "none",
          hookPreview: null,
          circleDraft: null,
          swingShape: "circle",
          anchorStep: null,
          hookArmed: false,
          fenceDraft: [],
          followBoat: false,
          swingTrail: s.boat ? [{ lat: s.boat.lat, lng: s.boat.lng }] : [],
          swingTrailOn: true,
        });
      },
      cancelPlaceHook: () =>
        set({ tapMode: "none", hookPreview: null, hookArmed: false, fenceDraft: [], packDraft: [] }),
      setHookPreview: (hookPreview) => set({ hookPreview }),
      setAnchorRadius: (radiusM, locked = true) => {
        const a = get().anchor;
        if (!a) return;
        set({
          anchor: {
            ...a,
            radiusM: clampAlarmRadius(radiusM),
            radiusLocked: locked,
          },
        });
      },
      startResizeSwing: () => {
        if (!get().anchor) return;
        set({
          tapMode: "resize-swing",
          panel: null,
          followBoat: false,
          fenceDraft: [],
        });
      },
      startDrawFence: () => {
        if (!get().anchor) return;
        set({
          tapMode: "draw-fence",
          panel: null,
          followBoat: false,
          fenceDraft: [],
        });
      },
      appendFencePoint: (p) =>
        set({ fenceDraft: [...get().fenceDraft, p] }),
      popFencePoint: () =>
        set({ fenceDraft: get().fenceDraft.slice(0, -1) }),
      commitFence: () => {
        const a = get().anchor;
        const draft = get().fenceDraft;
        if (!a || draft.length < 3) return;
        set({
          anchor: { ...a, fence: draft },
          fenceDraft: [],
          tapMode: "none",
        });
      },
      clearFence: () => {
        const a = get().anchor;
        if (!a) return;
        set({ anchor: { ...a, fence: null }, fenceDraft: [] });
      },
      weighAnchor: () =>
        set({
          anchor: null,
          alarmOn: false,
          alarmMuted: false,
          gpsLost: false,
          gpsLostAck: false,
          panel: null,
          hookPreview: null,
          hookArmed: false,
          anchorStep: null,
          circleDraft: null,
          fenceDraft: [],
          tapMode: "none",
          swingTrail: [],
        }),
      setAlarmOn: (alarmOn) => set({ alarmOn }),
      setAlarmMuted: (alarmMuted) => set({ alarmMuted }),
      setTrackAlarm: (trackAlarm) => set({ trackAlarm }),
      setGpsLost: (gpsLost) => set({ gpsLost }),
      setGpsAlarmOn: (gpsAlarmOn) =>
        set(
          gpsAlarmOn
            ? { gpsAlarmOn, gpsLostAck: false }
            : { gpsAlarmOn, gpsLost: false, gpsLostAck: true },
        ),
      ackGpsLost: () => set({ gpsLost: false, gpsLostAck: true }),
      clearGpsLostAck: () => set({ gpsLostAck: false }),
      setSteerSense: (steerSense) => set({ steerSense }),
      setXteAlarmM: (m) =>
        set({ xteAlarmM: Math.max(0, Math.min(200, Math.round(m))) }),
      setSteerEar: (steerEar) => set({ steerEar }),
      setVoiceOn: (voiceOn) => set({ voiceOn }),
      setSteerBig: (steerBig) => set({ steerBig }),
      setTrackTurnDeg: (deg) =>
        set({
          trackTurnDeg: Math.max(5, Math.min(90, Math.round(deg))),
          courseMark: 0,
          pinnedMark: null,
        }),
      setTrackChordM: (m) =>
        set({
          trackChordM: Math.max(1, Math.min(80, Math.round(m))),
          courseMark: 0,
          pinnedMark: null,
        }),
      setDemoPlaying: (demoPlaying) =>
        set({ demoPlaying, followBoat: demoPlaying ? true : get().followBoat }),
      dismissIntro: () => set({ introOpen: false }),
      saveDraft: (input) => {
        // Every tapped waypoint is deliberate (a dog-leg round a bommie): keep them all,
        // dropping only double taps.
        const waypoints = input.waypoints
          .filter((w, i, all) => i === 0 || haversineMeters(all[i - 1]!, w) >= 1)
          .map((w, i) => ({
          lat: w.lat,
          lng: w.lng,
          label:
            w.label && !/^WP \d+$/.test(w.label.trim()) ? w.label : `WP ${i + 1}`,
        }));
        const draft: LocalDraft = {
          ...input,
          waypoints,
          tapped: true,
          localId: `local-${Date.now()}`,
          savedAt: new Date().toISOString(),
        };
        set({
          drafts: [draft, ...get().drafts].slice(0, MAX_TRACKS),
          panel: null,
          drawMode: "idle",
          draft: [],
        });
        return draft;
      },
      updateDraft: (localId, patch) => {
        const drafts = get().drafts.map((d) => (d.localId === localId ? { ...d, ...patch } : d));
        const active = get().activePassage;
        const nextActive = active && "localId" in active && active.localId === localId ? drafts.find((d) => d.localId === localId) ?? active : active;
        set({ drafts, activePassage: nextActive });
      },
      removeDraft: (localId) =>
        set({ drafts: get().drafts.filter((d) => d.localId !== localId) }),
      setGpsDenied: (gpsDenied) => set({ gpsDenied }),
      setTapMode: (tapMode) =>
        set({ tapMode, drawMode: tapMode === "none" ? get().drawMode : "idle" }),
      setChartZoom: (chartZoom) => {
        if (get().chartZoom === chartZoom) return;
        set({ chartZoom });
      },
      setSunlight: (sunlight) =>
        set({ sunlight, look: sunlight ? "sunlight" : "normal" }),
      setLook: (look) => set({ look, sunlight: look === "sunlight" }),
      setAutoNight: (autoNight) => set({ autoNight }),
      setGuideDone: (guideDone) => set({ guideDone }),
      setRemoteWatch: (remoteWatch) => set({ remoteWatch }),
      beginRoutePlan: () =>
        set({
          routeStart: null,
          routeFinish: null,
          routeVia: [],
          routePreview: null,
          tapMode: "route-start",
          panel: "route",
          drawMode: "idle",
          // Let the chart go so you can pan to the finish and see the whole route.
          followBoat: false,
        }),
      setRouteStart: (routeStart) =>
        set({ routeStart, routePreview: null, tapMode: routeStart ? "route-finish" : "route-start" }),
      setRouteFinish: (routeFinish) => set({ routeFinish, routePreview: null, tapMode: "none" }),
      addRouteWaypoint: (p) => set({ routeVia: [...get().routeVia, p], routePreview: null }),
      undoRouteWaypoint: () => {
        const v = get().routeVia;
        if (v.length) set({ routeVia: v.slice(0, -1) });
        else set({ routeStart: null, tapMode: "route-start" });
      },
      finishRouteHere: () => {
        const v = get().routeVia;
        if (!v.length) return;
        // The last point tapped is the destination; the ones before it are the turning points.
        set({ routeFinish: v[v.length - 1]!, routeVia: v.slice(0, -1), routePreview: null, tapMode: "none", panel: "route" });
      },
      editRouteWaypoints: () => {
        const s = get();
        if (!s.routeFinish) return;
        // Back to tapping, with the finish as the last point so far.
        set({ routeVia: [...s.routeVia, s.routeFinish], routeFinish: null, routePreview: null, tapMode: "route-finish" });
      },
      setRoutePreview: (routePreview) => set({ routePreview, routeCursor: null }),
      setRouteCursor: (routeCursor) => set({ routeCursor }),
      setMobDrift: (mobDrift) => set({ mobDrift }),
      setRoutePrefs: (p) => {
        const cur = get().routePrefs;
        set({
          routePrefs: {
            ...cur,
            ...p,
            limits: { ...cur.limits, ...(p.limits ?? {}) },
            rules: { ...cur.rules, ...(p.rules ?? {}) },
            // Hand-edits turn a preset into Custom; choosing a preset sets it explicitly.
            preset: p.preset ?? (Object.keys(p).some((k) => !["sails", "boatType", "models", "learned", "useLearned", "engineOn", "fuelLph", "tune", "minDepthM", "depthAt"].includes(k)) ? "custom" : cur.preset),
          },
        });
      },
      endRoutePlan: () =>
        set({
          routeStart: null,
          routeFinish: null,
          routeVia: [],
          routePreview: null,
          tapMode: get().tapMode.startsWith("route-") ? "none" : get().tapMode,
          panel: null,
        }),
      setDepthUnit: (depthUnit) => {
        setUnits({ depth: depthUnit });
        set({ depthUnit });
      },
      setLengthUnit: (lengthUnit) => {
        setUnits({ length: lengthUnit });
        set({ lengthUnit });
      },
      cycleLook: () => {
        const look = nextLook(get().look);
        set({ look, sunlight: look === "sunlight" });
      },
      setSunPunch: (sunPunch) => set({ sunPunch, sunlight: true, look: "sunlight" }),
      setSharpTiles: (sharpTiles) => set({ sharpTiles }),
      setDepthLayer: (depthLayer) => set({ depthLayer }),
      setWxMap: (p) => set(p),
      setTideNowMsl: (tideNowMsl) => {
        if (get().tideNowMsl !== tideNowMsl) set({ tideNowMsl });
      },
      setBenthic: (benthic) => set({ benthic }),
      startMeasure: (a, b) => {
        if (!a || !b) return;
        set({ measurePts: [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }] });
      },
      endMeasure: () => set({ measurePts: [] }),
      setTextSize: (textSize) => set({ textSize }),
      setReefClarity: (reefClarity) => set({ reefClarity, reefDepthLook: reefClarity ? false : get().reefDepthLook }),
      setReefDepthLook: (reefDepthLook) => set({ reefDepthLook, reefClarity: reefDepthLook ? false : get().reefClarity }),
      setRode: (partial) => {
        const rode = clampRode({ ...get().rode, ...partial }, get().rode);
        const hull = clampBoat({
          ...get().hull,
          loaM: rode.loaM,
          bowM: rode.bowM,
        });
        const a = get().anchor;
        const placing = get().tapMode === "drop-anchor";
        const boat = get().boat;
        set({
          rode,
          hull,
          anchor: a
            ? a.radiusLocked || (a.fence && a.fence.length >= 3)
              ? a
              : { ...a, radiusM: watchRadius(rode, hull) }
            : a,
          hookPreview: placing ? ghostHook(boat, hull, rode) : get().hookPreview,
        });
      },
      setHull: (partial) => {
        const hull = clampBoat({ ...get().hull, ...partial }, get().hull);
        const rode = clampRode({
          ...get().rode,
          loaM: hull.loaM,
          bowM: hull.bowM,
        });
        const a = get().anchor;
        const placing = get().tapMode === "drop-anchor";
        const boat = get().boat;
        set({
          hull,
          rode,
          anchor: a
            ? a.radiusLocked || (a.fence && a.fence.length >= 3)
              ? a
              : { ...a, radiusM: watchRadius(rode, hull) }
            : a,
          hookPreview: placing ? ghostHook(boat, hull, rode) : get().hookPreview,
        });
      },
      setAlarmSound: (alarmSound) => set({ alarmSound }),
      setWxHorizonH: (h) => set({ wxHorizonH: clampWxHorizon(h) }),
      setWxLayers: (wxLayers) => set({ wxLayers }),
      setWxModels: (wxModels) => set({ wxModels }),
      setSwingTrailOn: (swingTrailOn) => set({ swingTrailOn }),
      setCrumbOn: (crumbOn) => set({ crumbOn }),
      clearCrumb: () => set({ crumb: [] }),
      reverseTrack: () => {
        const s = get();
        const fromDraft = s.drawMode !== "idle" && s.draft.length >= 2;
        const fromPassage = Boolean(
          !fromDraft && s.activePassage && s.activePassage.waypoints.length >= 2,
        );
        const src = fromDraft
          ? s.draft
          : fromPassage
            ? s.activePassage!.waypoints
            : s.crumb;
        if (src.length < 2) return false;
        if (fromPassage && s.activePassage) {
          const p = s.activePassage;
          const back = p.title.endsWith("· back");
          set({
            activePassage: {
              ...p,
              title: back ? p.title.replace(/\s· back$/, "") : `${p.title} · back`,
              waypoints: reverseCourse(p.waypoints, {
                turnDeg: s.trackTurnDeg,
                chordM: s.trackChordM,
              }),
            },
            pinnedMark: null,
            courseMark: 0,
            drawMode: "idle",
            followBoat: true,
            chartUp: "heading",
            panel: null,
          });
          return true;
        }
        const waypoints = reverseWaypoints(src, {
          turnDeg: s.trackTurnDeg,
          chordM: s.trackChordM,
        });
        const title = fromPassage
          ? s.activePassage!.title.endsWith("· back")
            ? s.activePassage!.title.replace(/\s· back$/, "")
            : `${s.activePassage!.title} · back`
          : "Back out";
        const draft: LocalDraft = {
          localId: `back-${Date.now()}`,
          title,
          region: s.activePassage?.region ?? "",
          notes: "Reversed GPS trail — same water out.",
          kind: "passage",
          waypoints,
          savedAt: new Date().toISOString(),
        };
        set({
          activePassage: draft,
          drawMode: "idle",
          followBoat: true,
          chartUp: "heading",
          panel: null,
          pinnedMark: null,
          courseMark: 0,
        });
        return true;
      },
      startDrawPack: () =>
        set({
          tapMode: "draw-pack",
          packDraft: [],
          panel: null,
          followBoat: false,
        }),
      appendPackCorner: (p) => {
        const d = get().packDraft;
        if (d.length === 0) {
          set({ packDraft: [p] });
          return;
        }
        set({ packDraft: [d[0]!, p] });
      },
      setPackDrag: (a, b) => set({ packDraft: b ? [a, b] : [a] }),
      commitPackBox: () => {
        const d = get().packDraft;
        if (d.length < 2) return false;
        const packBox = squareFromCorners(d[0]!, d[1]!);
        if (boxShortM(packBox) < 80) return false;
        set({
          packBox,
          packDraft: [],
          tapMode: "none",
          panel: "layers",
        });
        return true;
      },
      popPackCorner: () => set({ packDraft: get().packDraft.slice(0, -1) }),
      clearPackBox: () => set({ packBox: null, packDraft: [], tapMode: "none" }),
      setPackBox: (packBox) => set({ packBox }),
      setOfflinePacks: (offlinePacks) => set({ offlinePacks }),
      setPinnedMark: (pinnedMark) => set({ pinnedMark }),
      setCourseMark: (n) =>
        set({ courseMark: Math.max(0, Math.min(500, Math.round(n))) }),
      dropMob: () => {
        const boat = get().boat;
        if (!boat) return false;
        set({
          mob: { lat: boat.lat, lng: boat.lng, at: Date.now() },
          mobMuted: false,
          panel: null,
        });
        return true;
      },
      clearMob: () => set({ mob: null, mobMuted: false, mobDrift: null }),
      setMobMuted: (mobMuted) => set({ mobMuted }),
    }),
    {
      name: "reefpilot-helm-v8",
      storage: helmStorage,
      partialize: (s) => ({
        imagery: s.imagery,
        prevImagery: s.prevImagery,
        labels: s.labels,
        graticule: s.graticule,
        seamarks: s.seamarks,
        depths: s.depths,
        reefOutlines: s.reefOutlines,
        officialCharts: s.officialCharts,
        parkZones: s.parkZones,
        radar: s.radar,
        sunlight: s.sunlight,
        look: s.look,
        autoNight: s.autoNight,
        depthUnit: s.depthUnit,
        lengthUnit: s.lengthUnit,
        sunPunch: s.sunPunch,
        sharpTiles: s.sharpTiles,
        depthLayer: s.depthLayer,
        baseMap: s.baseMap,
        wxMapLayer: s.wxMapLayer,
        wxMapModel: s.wxMapModel,
        wxIsobars: s.wxIsobars,
        benthic: s.benthic,
        textSize: s.textSize,
        reefClarity: s.reefClarity,
        reefDepthLook: s.reefDepthLook,
        sharedAnchorages: s.sharedAnchorages,
        landHeights: s.landHeights,
        activeTrip: s.activeTrip,
        trips: s.trips,
        usePace: s.usePace,
        keepScreenOn: s.keepScreenOn,
        fishingOn: s.fishingOn,
        barsOn: s.barsOn,
        myBarReports: s.myBarReports,
        mySharedAnchorages: s.mySharedAnchorages,
        places: s.places,
        placeKinds: s.placeKinds,
        rescue: s.rescue,
        compareHidden: s.compareHidden,
        comparePinned: s.comparePinned,
        aisSource: s.aisSource,
        aisKey: s.aisKey,
        aisHost: s.aisHost,
        aisAlarm: s.aisAlarm,
        myPlaces: s.myPlaces,
        drafts: s.drafts,
        lastFix: s.lastFix,
        rode: s.rode,
        hull: s.hull,
        chartUp: s.chartUp,
        boatLow: s.boatLow,
        steerSense: s.steerSense,
        xteAlarmM: s.xteAlarmM,
        steerEar: s.steerEar,
        voiceOn: s.voiceOn,
        steerBig: s.steerBig,
        trackTurnDeg: s.trackTurnDeg,
        trackChordM: s.trackChordM,
        alarmSound: s.alarmSound,
        gpsAlarmOn: s.gpsAlarmOn,
        wxHorizonH: s.wxHorizonH,
        wxLayers: s.wxLayers,
        wxModels: s.wxModels,
        swingTrailOn: s.swingTrailOn,
        crumb: s.crumb,
        crumbOn: s.crumbOn,
        mob: s.mob,
        // Restored on relaunch so an OS kill overnight does not silently end the watch.
        anchor: s.anchor?.demo ? null : s.anchor,
        guideDone: s.guideDone,
        // Bump to show a new tour once to people who finished the old one.
        guideV: 2,
        remoteWatch: s.remoteWatch,
        routePrefs: s.routePrefs,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<HelmState>;
        const last = isBoatFix(p.lastFix) ? p.lastFix : current.lastFix;
        const boat = last ? asLastKnown(last) : null;
        const rode = clampRode({ ...current.rode, ...(p.rode ?? {}) });
        const hull = clampBoat({
          ...current.hull,
          ...(p.hull ?? {}),
          loaM: p.hull?.loaM ?? rode.loaM,
          bowM: p.hull?.bowM ?? rode.bowM,
        });
        return {
          ...current,
          ...p,
          imagery: isImageryId(p.imagery) ? usableImagery(p.imagery) : current.imagery,
          prevImagery: isImageryId(p.prevImagery) ? usableImagery(p.prevImagery) : null,
          // The OpenSeaMap depth layer was merged into the seabed depth lines.
          depths: false,
          reefOutlines:
            typeof p.reefOutlines === "boolean" ? p.reefOutlines : current.reefOutlines,
          officialCharts:
            typeof p.officialCharts === "boolean" ? p.officialCharts : current.officialCharts,
          parkZones: typeof p.parkZones === "boolean" ? p.parkZones : current.parkZones,
          radar: typeof p.radar === "boolean" ? p.radar : current.radar,
          radarInfo: null,
          autoNight: typeof p.autoNight === "boolean" ? p.autoNight : current.autoNight,
          depthUnit: applyDepthUnit(p.depthUnit, current.depthUnit),
          guideDone: (p as { guideV?: unknown }).guideV === 2 && typeof p.guideDone === "boolean" ? p.guideDone : current.guideDone,
          routePrefs: readRoutePrefs(p.routePrefs),
          routeStart: null,
          routeFinish: null,
          routeVia: [],
          routePreview: null,
          remoteWatch:
            p.remoteWatch &&
            isTopic(p.remoteWatch.topic) &&
            typeof p.remoteWatch.boatName === "string"
              ? { topic: p.remoteWatch.topic, boatName: p.remoteWatch.boatName.slice(0, 40) }
              : null,
          lengthUnit: applyLengthUnit(p.lengthUnit, current.lengthUnit),
          // Sharp photos follow the screen (on for high-density screens); no longer a switch.
          sharpTiles: current.sharpTiles,
          depthLayer: p.depthLayer === "depth" || p.depthLayer === "shallow" || p.depthLayer === "lines" ? p.depthLayer : "off",
          // "storm" was its own layer before Rain & thunder merged them.
          // "storm" merged into Rain & thunder; "pressure" is now the Isobars overlay on Wind.
          wxMapLayer:
            (p.wxMapLayer as string) === "storm"
              ? "rain"
              : (p.wxMapLayer as string) === "pressure"
                ? "wind"
                : WX_MAP_LAYERS.some((l) => l.id === p.wxMapLayer)
                  ? (p.wxMapLayer as WxMapLayer)
                  : "off",
          wxIsobars: p.wxIsobars === true || (p.wxMapLayer as string) === "pressure",
          // Always opens moving (arrows are one tap away); the model choice is remembered.
          wxMapStyle: "particles",
          wxMapModel: ["ecmwf", "gfs", "icon", "ukmo"].includes(p.wxMapModel as string) ? (p.wxMapModel as string) : "ecmwf",
          baseMap: p.baseMap === "chart" || p.baseMap === "lines" ? p.baseMap : "photo",
          wxMapAt: Date.now(),
          wxMapInfo: null,
          wxProbe: null,
          benthic: p.benthic === true,
          tideNowMsl: null,
          textSize: p.textSize === "standard" || p.textSize === "large" || p.textSize === "xl" ? p.textSize : current.textSize,
          reefClarity: typeof p.reefClarity === "boolean" ? p.reefClarity : current.reefClarity,
          reefDepthLook: typeof p.reefDepthLook === "boolean" ? p.reefDepthLook : current.reefDepthLook,
          sharedAnchorages: typeof p.sharedAnchorages === "boolean" ? p.sharedAnchorages : current.sharedAnchorages,
          landHeights: typeof p.landHeights === "boolean" ? p.landHeights : current.landHeights,
          activeTrip:
            p.activeTrip && typeof p.activeTrip === "object" && typeof (p.activeTrip as { id?: unknown }).id === "string"
              ? (p.activeTrip as HelmState["activeTrip"])
              : null,
          trips: Array.isArray(p.trips)
            ? (p.trips as TripRecord[]).filter((t) => t && typeof t.id === "string" && t.stats && Number.isFinite(t.stats.startAt)).slice(0, MAX_TRIPS)
            : current.trips,
          usePace: p.usePace === true,
          keepScreenOn: p.keepScreenOn !== false,
          fishingOn: p.fishingOn !== false,
          barsOn: p.barsOn !== false,
          myBarReports: Array.isArray(p.myBarReports)
            ? (p.myBarReports as Array<{ id?: unknown; secret?: unknown; barId?: unknown }>)
                .filter((x) => x && typeof x.id === "string" && typeof x.secret === "string" && typeof x.barId === "string")
                .map((x) => ({ id: x.id as string, secret: x.secret as string, barId: x.barId as string }))
                .slice(0, 100)
            : [],
          places: p.places !== false,
          compareHidden: Array.isArray(p.compareHidden) ? (p.compareHidden as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 12) : current.compareHidden,
          comparePinned: typeof p.comparePinned === "string" ? p.comparePinned : null,
          rescue:
            p.rescue && typeof p.rescue === "object"
              ? {
                  on: (p.rescue as { on?: unknown }).on !== false,
                  name: String((p.rescue as { name?: unknown }).name ?? "").slice(0, 60),
                  vhf: String((p.rescue as { vhf?: unknown }).vhf ?? "").slice(0, 20),
                  phone: String((p.rescue as { phone?: unknown }).phone ?? "").slice(0, 24),
                  returnBy: Number.isFinite((p.rescue as { returnBy?: unknown }).returnBy) ? Number((p.rescue as { returnBy?: unknown }).returnBy) : null,
                }
              : current.rescue,
          aisSource: p.aisSource === "online" || p.aisSource === "signalk" ? p.aisSource : "off",
          aisKey: typeof p.aisKey === "string" ? p.aisKey.slice(0, 200) : "",
          aisHost: typeof p.aisHost === "string" ? p.aisHost.slice(0, 120) : "",
          aisAlarm:
            p.aisAlarm && typeof p.aisAlarm === "object"
              ? {
                  on: (p.aisAlarm as { on?: unknown }).on !== false,
                  cpaNm: Math.min(5, Math.max(0.1, Number((p.aisAlarm as { cpaNm?: unknown }).cpaNm) || 0.5)),
                  tcpaMin: Math.min(60, Math.max(3, Number((p.aisAlarm as { tcpaMin?: unknown }).tcpaMin) || 15)),
                }
              : current.aisAlarm,
          placeKinds: Array.isArray(p.placeKinds)
            ? (p.placeKinds as unknown[]).filter((k): k is PlaceKind => (PLACE_KINDS as readonly unknown[]).includes(k))
            : current.placeKinds,
          myPlaces: Array.isArray(p.myPlaces)
            ? (p.myPlaces as unknown[])
                .filter((x): x is { id: string; secret: string; lat: number; lng: number } => {
                  const o = x as { id?: unknown; secret?: unknown; lat?: unknown; lng?: unknown } | null;
                  return Boolean(o) && typeof o!.id === "string" && typeof o!.secret === "string" && Number.isFinite(o!.lat) && Number.isFinite(o!.lng);
                })
                .slice(0, 300)
            : current.myPlaces,
          mySharedAnchorages: Array.isArray(p.mySharedAnchorages)
            ? p.mySharedAnchorages
                .filter((x: unknown): x is { id: string; secret: string; lat: number; lng: number } =>
                  Boolean(x) && typeof (x as { id?: unknown }).id === "string" && typeof (x as { secret?: unknown }).secret === "string" &&
                  Number.isFinite((x as { lat?: unknown }).lat) && Number.isFinite((x as { lng?: unknown }).lng))
                .slice(0, 200)
            : current.mySharedAnchorages,
          look: isLookMode(p.look)
            ? p.look
            : p.sunlight === true
              ? "sunlight"
              : current.look,
          sunlight:
            isLookMode(p.look)
              ? p.look === "sunlight"
              : typeof p.sunlight === "boolean"
                ? p.sunlight
                : current.sunlight,
          sunPunch:
            p.sunPunch === 1 || p.sunPunch === 2 || p.sunPunch === 3
              ? p.sunPunch
              : current.sunPunch,
          rode: clampRode({ ...rode, loaM: hull.loaM, bowM: hull.bowM }),
          hull,
          chartUp: isChartUp(p.chartUp) ? p.chartUp : current.chartUp,
          boatLow: typeof p.boatLow === "boolean" ? p.boatLow : current.boatLow,
          steerSense: isSteerSense(p.steerSense) ? p.steerSense : current.steerSense,
          xteAlarmM:
            typeof p.xteAlarmM === "number" && Number.isFinite(p.xteAlarmM)
              ? p.xteAlarmM === 25 || p.xteAlarmM === 2
                ? 1
                : Math.max(0, Math.min(200, Math.round(p.xteAlarmM)))
              : 1,
          steerEar: typeof p.steerEar === "boolean" ? p.steerEar : true,
          voiceOn: typeof p.voiceOn === "boolean" ? p.voiceOn : true,
          steerBig: typeof p.steerBig === "boolean" ? p.steerBig : false,
          trackTurnDeg:
            typeof p.trackTurnDeg === "number" && Number.isFinite(p.trackTurnDeg)
              ? Math.max(5, Math.min(90, Math.round(p.trackTurnDeg)))
              : 30,
          trackChordM:
            typeof p.trackChordM === "number" && Number.isFinite(p.trackChordM)
              ? Math.max(1, Math.min(80, Math.round(p.trackChordM)))
              : 8,
          wxHorizonH:
            typeof p.wxHorizonH === "number"
              ? clampWxHorizon(p.wxHorizonH)
              : current.wxHorizonH,
          wxLayers: readWxLayers(p.wxLayers, current.wxLayers),
          wxModels: readWxModels(p.wxModels, current.wxModels),
          // Always drawn at anchor now (no switch): a visual aid, never saved.
          swingTrailOn: true,
          crumbOn: typeof p.crumbOn === "boolean" ? p.crumbOn : current.crumbOn,
          crumb: Array.isArray(p.crumb)
            ? p.crumb.filter(
                (pt): pt is LatLng =>
                  Boolean(pt) &&
                  typeof pt === "object" &&
                  Number.isFinite((pt as LatLng).lat) &&
                  Number.isFinite((pt as LatLng).lng),
              )
            : current.crumb,
          mob: isMobMark(p.mob) ? p.mob : null,
          anchor: isAnchorWatch(p.anchor) ? p.anchor : null,
          alarmSound: isAlarmSound(p.alarmSound) ? p.alarmSound : current.alarmSound,
          gpsAlarmOn: typeof p.gpsAlarmOn === "boolean" ? p.gpsAlarmOn : true,
          introOpen: false,
          panel: null,
          tapMode: "none",
          swingTrail: [],
          followBoat: Boolean(boat),
          lastFix: last,
          boat,
          flyTo: boat
            ? { lat: boat.lat, lng: boat.lng, zoom: HELM_ZOOM, nonce: 1 }
            : reefOpen(typeof p.reefId === "string" ? p.reefId : current.reefId),
          chartZoom: boat ? HELM_ZOOM : reefOpen(typeof p.reefId === "string" ? p.reefId : current.reefId).zoom,
        };
      },
    },
  ),
);

export function isLocalDraft(p: Passage | LocalDraft): p is LocalDraft {
  return "localId" in p;
}

export function passagePoints(
  p: Passage | LocalDraft | { waypoints: Waypoint[] },
): LatLng[] {
  return p.waypoints.map((w) => ({ lat: w.lat, lng: w.lng }));
}

const guideCache = new WeakMap<
  Waypoint[],
  { turn: number | undefined; chord: number | undefined; pts: LatLng[] }
>();

/**
 * The saved line only. The live crumb must not add points while you are following it.
 * Memoised per waypoint array: the map, the anchor watch and the mark tracker all ask
 * for this every second, and simplifying a long passage each time was wasted work.
 * Callers must treat the result as read-only.
 */
export function guidePoints(
  p: Passage | LocalDraft | { waypoints: Waypoint[] },
  _crumb?: LatLng[],
  clean?: Partial<TrackClean>,
): LatLng[] {
  const hit = guideCache.get(p.waypoints);
  if (hit && hit.turn === clean?.turnDeg && hit.chord === clean?.chordM) return hit.pts;
  const pts = "tapped" in p && p.tapped ? p.waypoints.map((w) => ({ lat: w.lat, lng: w.lng })) : simplifyTrack(p.waypoints, clean);
  guideCache.set(p.waypoints, { turn: clean?.turnDeg, chord: clean?.chordM, pts });
  return pts;
}

export function helmBow(s: { boat: BoatFix | null; hull: BoatSetup }): LatLng | null {
  return bowOf(s.boat, s.hull);
}

/** Re-render on a units change (the formatters read module state, not React state). */
export function useUnitsKey(): string {
  return useHelm((s) => `${s.depthUnit}|${s.lengthUnit}`);
}
