/**
 * Dead reckoning in a dead zone, with an honest error bar. With no network the cab still knows
 * where the fixed village, school and bend zones are, but not exactly where the vehicle is: it
 * guesses from the last km and speed. The guess gets worse with every minute, so the error grows
 * with the distance travelled, and the cab warns early rather than late.
 */
import { ZONE_WARN_M, zoneKmh } from "./corridor.js";
import type { Corridor, Dir, SpeedZone, VehicleKind } from "./types.js";

/** Past this error the cab stops giving a distance and says the position is uncertain. */
export const RECKON_UNSURE_M = 1500;
/** Past this time the guess is not used at all. */
export const RECKON_MAX_S = 600;

export interface Reckoned {
  km: number;
  /** Plus or minus, metres. */
  errM: number;
  unsure: boolean;
}

/**
 * Where the vehicle probably is now. With a live GPS speed the distance error is about 10%;
 * with only the last known speed the driver may have slowed, stopped or sped up: 25% plus 200 m.
 */
export function deadReckon(o: { km: number; dir: Dir; lastKmh: number; gpsKmh: number | null; elapsedS: number }): Reckoned | null {
  if (o.elapsedS > RECKON_MAX_S) return null;
  const kmh = o.gpsKmh ?? o.lastKmh;
  const travelledM = (kmh / 3.6) * o.elapsedS;
  const errM = Math.round(o.gpsKmh != null ? 30 + 0.1 * travelledM : 200 + 0.25 * travelledM);
  const km = o.km + ((o.dir === "up" ? 1 : -1) * travelledM) / 1000;
  return { km, errM, unsure: errM > RECKON_UNSURE_M };
}

/**
 * The strictest zone the vehicle may be in, or may reach within ZONE_WARN_M, anywhere in its error
 * window. The distance is measured from the front of the window, so the warning comes early.
 */
export function zoneInWindow(c: Corridor, r: Reckoned, dir: Dir, kind: VehicleKind, now: number): { zone: SpeedZone; kmh: number; distanceM: number } | null {
  const s = dir === "up" ? 1 : -1;
  const front = r.km + (s * r.errM) / 1000;
  const back = r.km - (s * r.errM) / 1000;
  const lo = Math.min(back, front + (s * ZONE_WARN_M) / 1000);
  const hi = Math.max(back, front + (s * ZONE_WARN_M) / 1000);
  let best: { zone: SpeedZone; kmh: number; distanceM: number } | null = null;
  for (const z of c.zones ?? []) {
    if (z.kmEnd < lo || z.kmStart > hi) continue;
    const entry = dir === "up" ? z.kmStart : z.kmEnd;
    const distanceM = Math.max(0, Math.round((s * (entry - front)) * 1000));
    const kmh = zoneKmh(z, kind, now);
    if (!best || kmh < best.kmh || (kmh === best.kmh && distanceM < best.distanceM)) best = { zone: z, kmh, distanceM };
  }
  return best;
}
