/** Direction of travel along a corridor. "up" = kilometre values increase, "down" = they decrease. */
export type Dir = "up" | "down";

/** school_van: a van or bus carrying children to school (CBSE and court rules: governed to 40 km/h). */
export type VehicleKind = "car" | "truck" | "bus" | "two_wheeler" | "tractor" | "school_van";

/** How much a source is trusted. High: patrol, toll staff, calibrated camera, confirmed auto-flare. */
export type Trust = "high" | "medium" | "low";

export type Source =
  | "patrol"
  | "toll"
  | "camera"
  | "driver_voice"
  /** A visibility estimate from the phone camera (computer vision on the phone). */
  | "phone_camera"
  | "phone_line"
  /** A fixed roadside post registered by the road authority (petrol pump, dhaba, school, panchayat), by SMS from any phone. */
  | "roadside_post"
  | "auto_flare"
  | "probe"
  | "nowcast";

export type ReadingKind =
  /** A visibility estimate in metres. */
  | "visibility"
  /** A stopped or very slow vehicle in the carriageway. */
  | "stopped"
  /** The hazard at this spot has been cleared. */
  | "clear"
  /** Traffic here is moving much slower than normal (derived from probe vehicles). */
  | "slowdown"
  /** Vehicles here are moving at normal speed (derived from probe vehicles). */
  | "flowing";

export interface Reading {
  id: string;
  kind: ReadingKind;
  source: Source;
  trust: Trust;
  /** Who sent it (reporter id, vehicle id, camera id). Two readings from one sender never count as two. */
  senderId: string;
  km: number;
  dir: Dir;
  /** Visibility in metres, for kind = "visibility". */
  visM?: number;
  /** Epoch milliseconds. */
  at: number;
}

export interface Block {
  id: string;
  dir: Dir;
  index: number;
  kmStart: number;
  kmEnd: number;
}

/**
 * A fixed stretch where the road authority sets a lower speed: a village or market the road runs
 * through, a school, a blind curve. On rural highways this is where speed kills most: a 60–80 km/h
 * road becomes a street with people, cattle and tractors on it, often unlit.
 */
export interface SpeedZone {
  kmStart: number;
  kmEnd: number;
  kind: "village" | "school" | "market" | "curve";
  name: string;
  /** Limit for light vehicles by day. */
  kmh: number;
  /** Limit for trucks, buses and tractors, if lower. */
  heavyKmh?: number;
  /** Limit after dark (18:00–06:00 India time), if lower: unlit villages. */
  nightKmh?: number;
  /** Where the zone comes from: mapped in OpenStreetMap, or an example the road authority replaces. */
  source?: "osm" | "example";
}

export interface Corridor {
  id: string;
  name: string;
  kmStart: number;
  kmEnd: number;
  blockKm: number;
  /** Posted speed limits (km/h) by vehicle kind. */
  postedKmh: Record<VehicleKind, number>;
  /** Divided highway (separate carriageways) or a two-way single carriageway (rural road). */
  layout: "divided" | "two_way";
  /**
   * Seasonal limits that replace postedKmh between two dates (India time), e.g. the fog-season
   * order on the Yamuna Expressway: 75 km/h light, 60 km/h heavy, 25 Nov to 15 Feb (2026–27 order).
   */
  season?: { label: string; from: string; to: string; postedKmh: Record<VehicleKind, number> };
  /** Toll plazas and other places where vehicles stop normally, as km values. */
  stopZonesKm: number[];
  /** Names of the stop zones, same order (e.g. "Agra toll plaza"). */
  stopZoneNames?: string[];
  /** Where a judge's demo drive starts (before the scripted hazard). */
  demoStartKm?: number;
  /** Direction of the demo drive (the carriageway of the scripted hazard). */
  demoDir?: Dir;
  /** Place names for the two directions (km increasing = "up"). */
  dirNames?: { up: string; down: string };
  /** Short road name for SMS and alerts (e.g. "Yamuna Expwy"). */
  shortName?: string;
  /** Fixed lower-speed stretches set by the road authority (villages, schools, curves). */
  zones?: SpeedZone[];
  /** Known places on the road with coordinates and height, for weather when no full road line is loaded. */
  waypoints?: { km: number; name: string; lat: number; lon: number; elevationM: number }[];
  /** A hill road (snow and black ice seasons apply; demo weather uses the waypoints' heights). */
  hill?: boolean;
  /** The kind of country the road runs through: which seasons apply and what the demo shows. */
  terrain?: "plains" | "hill" | "ghat" | "desert";
}

export type SignalState =
  /** Clear: fresh evidence that traffic is normal. */
  | "clear"
  /** Slow: reduced visibility or a possible hazard. A maximum speed is given. */
  | "slow"
  /** Danger: a confirmed hazard in this block or within the protected blocks ahead. */
  | "danger"
  /** Hold: visibility under 50 m. No speed number; convoy rules at entry points. */
  | "hold"
  /** No fresh data while fog watch is active. Never shown as clear. */
  | "nodata";

export interface BlockSignal {
  blockId: string;
  dir: Dir;
  index: number;
  kmStart: number;
  kmEnd: number;
  state: SignalState;
  /** Maximum advised speed by vehicle kind; null where no number is given (hold, danger in hazard block). */
  maxKmh: Record<VehicleKind, number | null> | null;
  /** Worst trusted visibility in or near this block, metres. */
  visM: number | null;
  /** The km of the hazard this block protects against, if any. */
  hazardKm: number | null;
  /** Distance in metres from the block's start (in the direction of travel) to the hazard. */
  hazardDistM: number | null;
  reason: string;
  /** Reading ids behind this signal, for the audit log. */
  evidence: string[];
  /** Newest evidence time, epoch ms. */
  dataAt: number | null;
  /** Since when the block has been in this state, epoch ms. */
  since: number;
  /** Road surface the speed was computed for (all seasons). Absent = dry. */
  surface?: "dry" | "wet" | "snow" | "ice";
  /** Road-condition defects in force here (potholes, unpaved, unmarked breaker, unlit at night). */
  defects?: import("./seasons.js").RoadDefect[];
  /** Season behind this block's conditions, when one applies. */
  season?: string;
  /** The worse stretch ahead this block eases drivers into ("fog bank in 2 km"). */
  ahead?: { distKm: number; what: string };
}

export interface EngineOptions {
  /** Readings older than this are ignored. */
  ttlMs: number;
  /** Visibility readings are compared within this window. */
  visWindowMs: number;
  /** A better state must hold this long before the signal improves. */
  improveAfterMs: number;
  /** Blocks behind a hazard that are set to danger. */
  protectBlocks: number;
  /** When true, green needs fresh evidence; with no evidence the block is "nodata". */
  fogWatchActive: boolean;
  /**
   * Weather conditions on stretches of road (rules, or the Conditions agent after the guard). They
   * can only lower a speed: a visibility cap lowers the visibility, a surface lowers the grip.
   */
  conditions?: import("./seasons.js").BlockCondition[];
  /**
   * Ease drivers down: no block's limit more than STEP_KMH above the next block's, so a driver in
   * clear air is slowed before the fog bank, not at it (pile-ups start where fast traffic meets fog).
   */
  staged?: boolean;
}

export const DEFAULT_OPTIONS: EngineOptions = {
  ttlMs: 20 * 60_000,
  visWindowMs: 15 * 60_000,
  improveAfterMs: 10 * 60_000,
  protectBlocks: 2,
  fogWatchActive: true,
};
