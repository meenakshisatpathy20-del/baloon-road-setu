/**
 * Over-speed nudge: the core of "safer speeds". When the driver stays above the advised maximum
 * (block, zone, fog or posted limit) for a few seconds, the cab says so once, briefly. It never
 * nags: one nudge per 30 s at most, a small margin above the limit, and nothing while slowing down.
 */
export interface SpeedSample {
  t: number;
  kmh: number;
  maxKmh: number;
}

/** Tolerance above the limit: 5 km/h, or 10% at higher limits (speedometers read high). */
export function nudgeMargin(maxKmh: number): number {
  return Math.max(5, Math.round(maxKmh * 0.1));
}

export const NUDGE_HOLD_MS = 4000;
export const NUDGE_REPEAT_MS = 30_000;

/** Returns the limit to remind the driver of, or null. `samples` are oldest first. */
export function nudgeDue(samples: SpeedSample[], lastNudgeAt: number | null, now: number): { maxKmh: number; kmh: number } | null {
  if (lastNudgeAt != null && now - lastNudgeAt < NUDGE_REPEAT_MS) return null;
  const recent = samples.filter((s) => s.t >= now - NUDGE_HOLD_MS);
  if (!recent.length || samples[0].t > now - NUDGE_HOLD_MS) return null; // not enough history yet
  if (!recent.every((s) => s.kmh > s.maxKmh + nudgeMargin(s.maxKmh))) return null;
  const last = recent[recent.length - 1];
  // Already braking hard towards the limit: let the driver finish.
  const first = recent[0];
  if (first.kmh - last.kmh >= 10) return null;
  return { maxKmh: last.maxKmh, kmh: last.kmh };
}
