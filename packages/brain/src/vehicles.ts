import { blockIndexAt, distanceAheadM, inStopZone, postedNow } from "./corridor.js";
import { stoppingDistanceM, SIGHT_FACTOR } from "./speed.js";
import type { Corridor, Dir, Reading, VehicleKind } from "./types.js";

export interface VehiclePosition {
  vehicleId: string;
  kind: VehicleKind;
  km: number;
  dir: Dir;
  speedKmh: number;
  at: number;
  /** True for vehicles from the fleet simulator. */
  simulated?: boolean;
}

/** Warn when the slower vehicle ahead would be reached within this many seconds. */
export const TAIL_WARN_S = 25;

export interface TailLightAlert {
  otherId: string;
  otherKind: VehicleKind;
  distanceM: number;
  closingKmh: number;
}

/**
 * Virtual tail-light (borrowed from aviation's TCAS): warns about a slower vehicle ahead in the
 * same direction that the driver cannot see yet and would need to start slowing for soon.
 * Returns the nearest such vehicle, or null.
 */
export function virtualTailLight(
  me: VehiclePosition,
  others: VehiclePosition[],
  visM: number | null,
  now: number,
): TailLightAlert | null {
  const sightM = (visM ?? 1000) * SIGHT_FACTOR;
  // Warn early enough to act calmly: within 25 s of reaching it, or inside stopping distance.
  const needM = stoppingDistanceM(me.speedKmh, me.kind) * 1.5 + 100;
  let best: TailLightAlert | null = null;
  for (const o of others) {
    if (o.vehicleId === me.vehicleId || o.dir !== me.dir) continue;
    if (now - o.at > 15_000) continue; // stale position: ignore
    const d = distanceAheadM(me.dir, me.km, o.km);
    if (d <= 0 || d > 800) continue;
    const closing = me.speedKmh - o.speedKmh;
    if (closing < 10) continue;
    if (d <= sightM) continue; // the driver can already see it
    const timeToReachS = d / (closing / 3.6);
    if (timeToReachS > TAIL_WARN_S && d > needM) continue; // far enough that there is no need to act yet
    if (!best || d < best.distanceM) best = { otherId: o.vehicleId, otherKind: o.kind, distanceM: Math.round(d), closingKmh: Math.round(closing) };
  }
  return best;
}

export interface MotionSample {
  t: number;
  speedKmh: number;
  /** Peak acceleration magnitude (g) since the previous sample, gravity removed. */
  accelG?: number;
}

export interface SuddenStop {
  fromKmh: number;
  peakG: number;
}

/**
 * Peak deceleration (g) that counts as a hard stop. A loaded truck or bus cannot brake much past
 * 0.45 g, so a single car threshold would never fire for their emergency stops.
 */
export const HARD_STOP_G: Record<VehicleKind, number> = { car: 0.5, two_wheeler: 0.5, truck: 0.35, bus: 0.35, tractor: 0.35, school_van: 0.4 };

/**
 * Auto-flare trigger: speed from 40+ km/h to (almost) zero within 3 s, with a hard jolt, and not
 * at a place where vehicles stop normally (toll plazas). All three must hold.
 */
export function detectSuddenStop(c: Corridor, km: number, samples: MotionSample[], kind: VehicleKind = "car"): SuddenStop | null {
  if (samples.length < 2) return null;
  if (inStopZone(c, km)) return null;
  const s = [...samples].sort((a, b) => a.t - b.t);
  const last = s[s.length - 1];
  if (last.speedKmh > 5) return null;
  const window = s.filter((x) => x.t >= last.t - 3000);
  const fromKmh = Math.max(...window.map((x) => x.speedKmh));
  const peakG = Math.max(0, ...window.map((x) => x.accelG ?? 0));
  if (fromKmh < 40 || peakG < HARD_STOP_G[kind]) return null;
  return { fromKmh, peakG };
}

/**
 * Turns live vehicle positions into per-block evidence: "flowing" when traffic moves normally,
 * "slowdown" when at least 3 vehicles in a block move at under half the normal speed.
 */
export function probeReadings(c: Corridor, positions: VehiclePosition[], now: number): Reading[] {
  const recent = positions.filter((p) => now - p.at <= 2 * 60_000);
  const groups = new Map<string, VehiclePosition[]>();
  for (const p of recent) {
    const id = `${p.dir}-${blockIndexAt(c, p.km)}`;
    groups.set(id, [...(groups.get(id) ?? []), p]);
  }
  const out: Reading[] = [];
  for (const [id, g] of groups) {
    const posted = postedNow(c, now);
    const ratios = g.map((p) => p.speedKmh / posted[p.kind]);
    const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    const km = g.reduce((a, p) => a + p.km, 0) / g.length;
    const at = Math.max(...g.map((p) => p.at));
    const base = { source: "probe" as const, trust: "medium" as const, senderId: `probe:${id}`, km, dir: g[0].dir, at };
    if (g.length >= 3 && mean < 0.5) out.push({ ...base, id: `probe-slow-${id}-${at}`, kind: "slowdown" });
    else if (mean >= 0.5) out.push({ ...base, id: `probe-flow-${id}-${at}`, kind: "flowing" });
  }
  return out;
}


/**
 * A pothole or bad bump felt by a phone (after Pothole Patrol, Eriksson et al., MobiSys 2008): a jolt
 * of at least BUMP_G while moving at 20 km/h or more, and not braking (speed within 8 km/h over the
 * second around it). One vehicle's jolt is only a hint; the server needs several vehicles at the same
 * spot. A phone loose on the seat jolts on its own, so a vehicle counts once per block.
 */
export const BUMP_G = 0.8;
export function detectBumps(samples: MotionSample[]): { t: number; speedKmh: number; g: number }[] {
  const s = [...samples].sort((a, b) => a.t - b.t);
  const out: { t: number; speedKmh: number; g: number }[] = [];
  for (const x of s) {
    if ((x.accelG ?? 0) < BUMP_G || x.speedKmh < 20) continue;
    const near = s.filter((y) => Math.abs(y.t - x.t) <= 1000);
    const dv = Math.max(...near.map((y) => y.speedKmh)) - Math.min(...near.map((y) => y.speedKmh));
    if (dv > 8) continue; // braking or a crash, not the road
    if (out.length && x.t - out[out.length - 1].t < 1500) continue;
    out.push({ t: x.t, speedKmh: x.speedKmh, g: x.accelG! });
  }
  return out;
}

/**
 * A vehicle that had to brake hard to a crawl, away from any zone or toll plaza that explains it:
 * the trace an unseen slow vehicle (an unlit tractor-trolley or bullock cart with no phone) leaves
 * on the phones that come up behind it.
 */
export interface SlowEvent {
  vehicleId: string;
  km: number;
  dir: Dir;
  at: number;
  fromKmh: number;
  toKmh: number;
}

/** True when a drop from `fromKmh` to `toKmh` looks like being held up, not a normal slowdown. */
export function isHeldUp(fromKmh: number, toKmh: number): boolean {
  return toKmh <= 25 && fromKmh - toKmh >= 15;
}

export interface InferredObstacle {
  dir: Dir;
  /** Estimated position now: just ahead of the front vehicle that is held up. */
  km: number;
  /** Its estimated speed: what the held-up vehicles behind it are forced down to. */
  speedKmh: number;
  moving: boolean;
  /** How many different vehicles were held up. */
  n: number;
  label: string;
}

/**
 * The braking ripple: two or more vehicles in the same direction, within 1.5 km of each other, that
 * each braked hard to a crawl in the last 4 minutes and are still crawling at about the same speed,
 * are stuck behind something no phone reports. If they crawl at 5–30 km/h it is moving (a tractor,
 * a cart, an overloaded truck); under 3 km/h it has stopped. Only a hint: it can lower a speed,
 * never raise one, and a person or a report still has to confirm a stopped vehicle.
 */
export function inferUnseenObstacles(positions: VehiclePosition[], events: SlowEvent[], now: number): InferredObstacle[] {
  const recent = new Set(events.filter((e) => now - e.at <= 4 * 60_000).map((e) => e.vehicleId));
  const out: InferredObstacle[] = [];
  for (const dir of ["up", "down"] as Dir[]) {
    const stuck = positions
      .filter((p) => p.dir === dir && recent.has(p.vehicleId) && now - p.at <= 15_000 && p.speedKmh <= 30)
      .sort((a, b) => (dir === "up" ? b.km - a.km : a.km - b.km)); // front first
    const used = new Set<string>();
    for (const front of stuck) {
      if (used.has(front.vehicleId)) continue;
      const group = stuck.filter((p) => !used.has(p.vehicleId) && Math.abs(p.km - front.km) <= 1.5 && Math.abs(p.speedKmh - front.speedKmh) <= 8);
      if (group.length < 2) continue;
      group.forEach((p) => used.add(p.vehicleId));
      const speeds = group.map((p) => p.speedKmh).sort((a, b) => a - b);
      const v = Math.round(speeds[Math.floor(speeds.length / 2)]);
      const moving = v >= 5;
      if (!moving && v >= 3) continue; // in between: not sure which it is
      const km = Math.round((front.km + (dir === "up" ? 0.05 : -0.05)) * 1000) / 1000;
      out.push({
        dir, km, speedKmh: moving ? v : 0, moving, n: group.length,
        label: moving ? `Unlit slow tractor or cart (~${v} km/h) · inferred from braking ripple` : "Stopped vehicle (0 km/h) · traffic stopped behind it",
      });
    }
  }
  return out;
}
