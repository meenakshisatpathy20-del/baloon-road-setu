import type { VehicleKind } from "./types.js";

/**
 * Advised speed = min(physics, authority policy table, posted limit).
 *
 * Physics: stopping distance d = v·t + v² / (2·g·f), solved for v so that d fits inside
 * the usable sight distance. Usable sight = 0.7 × measured visibility (our assumption; see
 * docs/method.md for the sensitivity table).
 */
export const REACTION_S = 2.5;
export const G = 9.81;
export const SIGHT_FACTOR = 0.7;

/** Tyre–road friction used for stopping. Trucks and buses brake worse than cars. */
export const FRICTION: Record<VehicleKind, number> = {
  car: 0.35,
  two_wheeler: 0.3,
  truck: 0.25,
  bus: 0.25,
  tractor: 0.25,
  school_van: 0.3,
};

/**
 * Road surface. Grip is the dry design friction times this factor. With a car's 0.35 the results
 * are wet 0.25, packed snow 0.20, ice 0.10: cautious picks inside published ranges (wet 0.4-0.6,
 * snow about 0.3, ice about 0.1 for real tyres), not IRC values. Braking on a wet road takes
 * 1.5-2x the dry distance, on snow 3-4x, on ice 5-10x.
 */
export type Surface = "dry" | "wet" | "snow" | "ice";
export const SURFACES: Surface[] = ["dry", "wet", "snow", "ice"];
export const GRIP: Record<Surface, number> = { dry: 1, wet: 0.7, snow: 0.57, ice: 0.29 };
/** Worse surface first. */
export const SURFACE_RANK: Record<Surface, number> = { dry: 0, wet: 1, snow: 2, ice: 3 };

/**
 * How far a driver can see ahead on an open rural road in clear air, used when the surface (not
 * the air) limits the speed. IRC stopping sight distance at 80-100 km/h is 120-180 m; 200 m is generous.
 */
export const OPEN_SIGHT_M = 200;

/** Stopping distance in metres at speed kmh. */
export function stoppingDistanceM(kmh: number, kind: VehicleKind, surface: Surface = "dry"): number {
  const v = kmh / 3.6;
  return v * REACTION_S + (v * v) / (2 * G * FRICTION[kind] * GRIP[surface]);
}

/** Highest speed (km/h) that lets the vehicle stop within the given sight distance. */
export function physicsMaxKmh(sightM: number, kind: VehicleKind, surface: Surface = "dry"): number {
  if (sightM <= 0) return 0;
  const a = 1 / (2 * G * FRICTION[kind] * GRIP[surface]);
  const b = REACTION_S;
  // a·v² + b·v − d = 0  →  v = (−b + √(b² + 4ad)) / 2a
  const v = (-b + Math.sqrt(b * b + 4 * a * sightM)) / (2 * a);
  return v * 3.6;
}

export type PolicyBand = "normal" | "moderate" | "dense" | "very_dense";

/** The authority's policy bands. Below 50 m no number is given (the A16 lesson): hold and convoy. */
export function policyBand(visM: number | null): PolicyBand {
  if (visM == null || visM >= 200) return "normal";
  if (visM >= 100) return "moderate";
  if (visM >= 50) return "dense";
  return "very_dense";
}

const POLICY: Record<Exclude<PolicyBand, "normal" | "very_dense">, { light: number; heavy: number }> = {
  moderate: { light: 60, heavy: 50 },
  dense: { light: 40, heavy: 30 },
};

/** School vans step down with the heavy vehicles in fog: children on board, so the stricter band. */
const HEAVY: VehicleKind[] = ["truck", "bus", "tractor", "school_van"];

/**
 * School vehicles never above 40 km/h: CBSE school-bus guidelines (2012 circular, revised 2017 after the
 * Etah crash in fog) require speed governors set to 40 km/h; Supreme Court and state rules say the same.
 */
export const SCHOOL_VEHICLE_KMH = 40;

/** Round down to a multiple of 10, so advice is easy to read and never rounds up. */
function floor10(x: number): number {
  return Math.max(0, Math.floor(x / 10) * 10);
}

/**
 * The maximum advised speed for one vehicle kind, or null where no number must be shown.
 * Returned speeds are upper limits, never targets.
 */
/**
 * Firm caps on snow and ice, on top of the braking physics (which says nothing about skidding on a
 * curve or a two-wheeler losing its front wheel): a RoadSetu policy choice for the road authority to
 * review, in line with hill-district advisories (Himachal police: 20-30 km/h on snow).
 */
export const SURFACE_POLICY: Record<"snow" | "ice", { light: number; heavy: number; twoWheeler: number }> = {
  snow: { light: 40, heavy: 30, twoWheeler: 20 },
  ice: { light: 30, heavy: 20, twoWheeler: 20 },
};

export function advisedMaxKmh(visM: number | null, kind: VehicleKind, postedKmh: number, surface: Surface = "dry"): number | null {
  const v = advisedRaw(visM, kind, postedKmh, surface);
  if (v == null || (surface !== "snow" && surface !== "ice")) return v;
  const p = SURFACE_POLICY[surface];
  return Math.min(v, kind === "two_wheeler" ? p.twoWheeler : HEAVY.includes(kind) ? p.heavy : p.light);
}

function advisedRaw(visM: number | null, kind: VehicleKind, postedKmh: number, surface: Surface): number | null {
  const band = policyBand(visM);
  if (band === "very_dense") return null;
  if (band === "normal") {
    if (visM == null && surface === "dry") return postedKmh;
    const sight = Math.min(visM ?? OPEN_SIGHT_M, surface === "dry" ? Infinity : OPEN_SIGHT_M);
    return Math.min(postedKmh, floor10(physicsMaxKmh(sight * SIGHT_FACTOR, kind, surface)));
  }
  const policy = HEAVY.includes(kind) ? POLICY[band].heavy : POLICY[band].light;
  const physics = floor10(physicsMaxKmh(visM! * SIGHT_FACTOR, kind, surface));
  return Math.min(policy, physics, postedKmh);
}

/**
 * Night on an unlit road: dipped headlights light about this far (UNECE R112 low-beam pattern
 * on a flat road; less with oncoming glare). The usable sight is the whole beam, no 0.7 factor:
 * the driver sees the edge of it.
 */
export const LOW_BEAM_M = 60;

/** Highest speed that stops inside the low beam, rounded down to 5 km/h. */
export function lowBeamKmh(kind: VehicleKind): number {
  return Math.floor(physicsMaxKmh(LOW_BEAM_M, kind) / 5) * 5;
}

/**
 * Fog watch is on, but nobody has reported this kilometre yet. Grey stays grey (never green), but
 * the driver gets a number: the speed for 75 m of fog, the middle of the "dense" band. A road with
 * few reporters still gets a safe default, and any real report replaces it.
 */
export const PRECAUTION_VIS_M = 75;

export function precautionKmh(kind: VehicleKind, postedKmh: number): number {
  return advisedMaxKmh(PRECAUTION_VIS_M, kind, postedKmh) ?? 20;
}

/**
 * Safe System speeds (WHO, ITF, Stockholm Declaration): the highest impact speed the human body
 * survives where the road cannot keep people apart. 30 km/h where people walk among vehicles
 * (school, market), 50 at junctions and in villages, 70 where opposing traffic is not separated
 * (head-on crashes), no extra cap on a divided highway.
 */
export const SAFE_SYSTEM_KMH = { mixed: 30, junction: 50, undivided: 70 } as const;
export function safeSystemKmh(layout: "divided" | "two_way", zone?: "village" | "school" | "market" | "curve"): number {
  if (zone === "school" || zone === "market") return SAFE_SYSTEM_KMH.mixed;
  if (zone === "village") return SAFE_SYSTEM_KMH.junction;
  return layout === "two_way" ? SAFE_SYSTEM_KMH.undivided : Infinity;
}
