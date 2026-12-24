import { describe, expect, it } from "vitest";
import { CORRIDORS, deadReckon, zoneInWindow } from "../src/index.js";

const R = CORRIDORS["rural-sugar-belt"];
const day = Date.UTC(2026, 11, 18, 6, 0); // 11:30 IST

describe("dead reckoning in a dead zone, with an honest error bar", () => {
  it("the error grows with distance, faster without a live GPS speed", () => {
    const gps = deadReckon({ km: 5, dir: "up", lastKmh: 60, gpsKmh: 60, elapsedS: 60 })!;
    const none = deadReckon({ km: 5, dir: "up", lastKmh: 60, gpsKmh: null, elapsedS: 60 })!;
    expect(gps.km).toBeCloseTo(6, 5);
    expect(gps.errM).toBe(130);
    expect(none.errM).toBe(450);
    expect(deadReckon({ km: 5, dir: "up", lastKmh: 60, gpsKmh: null, elapsedS: 300 })!.unsure).toBe(false); // ± 1,450 m
    expect(deadReckon({ km: 5, dir: "up", lastKmh: 60, gpsKmh: null, elapsedS: 400 })!.unsure).toBe(true);
    expect(deadReckon({ km: 5, dir: "up", lastKmh: 60, gpsKmh: null, elapsedS: 700 })).toBeNull();
  });

  it("warns early: a zone inside the error window counts, measured from the front of it", () => {
    // Best guess km 8.5 ± 700 m: the market (km 9.6) is 1.1 km from the guess, but 400 m from the front of the window.
    const r = { km: 8.5, errM: 700, unsure: false };
    const z = zoneInWindow(R, r, "up", "truck", day)!;
    expect(z.zone.name).toBe("Butrara market");
    expect(z.kmh).toBe(30);
    expect(z.distanceM).toBe(400);
    expect(zoneInWindow(R, { km: 6, errM: 100, unsure: false }, "up", "truck", day)).toBeNull();
  });
});
