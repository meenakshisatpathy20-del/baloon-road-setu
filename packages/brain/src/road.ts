import type { Dir } from "./types.js";

/**
 * Real road geometry: turns a phone's GPS fix into a km (chainage) and a carriageway.
 * The line is the road's centreline from km 0, as [lon, lat] pairs (GeoJSON order).
 */
export interface RoadLine {
  id: string;
  /** km value at the first point (0 for the Yamuna Expressway's Greater Noida end). */
  kmAtStart: number;
  coords: [number, number][];
  /** Where the line came from, for attribution. */
  source: string;
}

export interface Chainage {
  /** Cumulative distance (m) at each vertex. */
  cum: number[];
  lengthM: number;
}

export interface Located {
  km: number;
  /** Distance from the centreline, metres. */
  offsetM: number;
  /** Bearing of the road at this point in the direction of increasing km, degrees. */
  roadBearing: number;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearingDeg(a: [number, number], b: [number, number]): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function chainage(line: RoadLine): Chainage {
  const cum = [0];
  for (let i = 1; i < line.coords.length; i++) cum.push(cum[i - 1] + haversineM(line.coords[i - 1], line.coords[i]));
  return { cum, lengthM: cum[cum.length - 1] };
}

/**
 * Nearest point on the line to (lat, lon). Uses a local flat projection per segment, which is
 * accurate to well under a metre at segment lengths of a few km.
 */
export function locate(line: RoadLine, ch: Chainage, lat: number, lon: number): Located | null {
  if (line.coords.length < 2) return null;
  let best: Located | null = null;
  const kx = Math.cos(rad(lat)) * ((Math.PI * R) / 180);
  const ky = (Math.PI * R) / 180;
  for (let i = 0; i < line.coords.length - 1; i++) {
    const [ax, ay] = line.coords[i];
    const [bx, by] = line.coords[i + 1];
    const vx = (bx - ax) * kx;
    const vy = (by - ay) * ky;
    const px = (lon - ax) * kx;
    const py = (lat - ay) * ky;
    const len2 = vx * vx + vy * vy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * vx + py * vy) / len2));
    const dx = px - t * vx;
    const dy = py - t * vy;
    const off = Math.hypot(dx, dy);
    if (!best || off < best.offsetM) {
      const along = ch.cum[i] + t * (ch.cum[i + 1] - ch.cum[i]);
      best = { km: line.kmAtStart + along / 1000, offsetM: off, roadBearing: bearingDeg(line.coords[i], line.coords[i + 1]) };
    }
  }
  return best;
}

/** Angle between two bearings, 0–180. */
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Carriageway from movement: the GPS heading (when moving) against the road's bearing, or else
 * the change in km since the last fix. Returns null when it cannot tell yet.
 */
export function directionOf(loc: Located, headingDeg: number | null, speedKmh: number, prevKm: number | null): Dir | null {
  if (headingDeg != null && Number.isFinite(headingDeg) && speedKmh >= 8) {
    const d = angleDiff(headingDeg, loc.roadBearing);
    if (d < 60) return "up";
    if (d > 120) return "down";
  }
  if (prevKm != null && Math.abs(loc.km - prevKm) >= 0.02) return loc.km > prevKm ? "up" : "down";
  return null;
}

/** Off the road if further than this from the centreline (a divided expressway is about 40 m wide). */
export const OFF_ROAD_M = 120;

/** The [lon, lat] point at a km along the line (for weather lookups along the road). */
export function pointAtKm(line: RoadLine, ch: Chainage, km: number): [number, number] {
  const m = Math.max(0, Math.min(ch.lengthM, (km - line.kmAtStart) * 1000));
  let i = 1;
  while (i < ch.cum.length - 1 && ch.cum[i] < m) i++;
  const seg = ch.cum[i] - ch.cum[i - 1] || 1;
  const t = (m - ch.cum[i - 1]) / seg;
  const a = line.coords[i - 1], b = line.coords[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
