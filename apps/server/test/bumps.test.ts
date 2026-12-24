import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

const jolt = (t0: number) => [
  { t: t0, speedKmh: 45 },
  { t: t0 + 300, speedKmh: 44, accelG: 1.2 },
  { t: t0 + 700, speedKmh: 44 },
];

describe("potholes from phones", () => {
  it("three different real vehicles feeling a jolt at the same km cap the speed there; the cab says why", () => {
    let now = Date.UTC(2027, 0, 10, 6, 0);
    const w = new World("bumps", "rural-sugar-belt", () => now);
    w.fogWatchActive = false;
    for (const id of ["phone-a", "phone-b"]) w.updateVehicle({ vehicleId: id, kind: "car", km: 12.4, dir: "up", speedKmh: 44, samples: jolt(now) });
    w.recompute();
    expect(w.signalAt(12.4, "up")!.defects).toBeUndefined();
    w.updateVehicle({ vehicleId: "phone-c", kind: "two_wheeler", km: 12.6, dir: "up", speedKmh: 44, samples: jolt(now) });
    now += 1000;
    w.recompute();
    const s = w.signalAt(12.4, "up")!;
    expect(s.defects).toEqual(["potholes"]);
    expect(s.state).toBe("slow");
    expect(s.maxKmh!.car).toBe(40);
    expect(s.maxKmh!.two_wheeler).toBe(30);
    expect(w.signalAt(12.4, "down")!.defects).toEqual(["potholes"]); // two-way road: both sides
  });

  it("simulated vehicles and braking never make a pothole", () => {
    const now = Date.UTC(2027, 0, 10, 6, 0);
    const w = new World("bumps2", "rural-sugar-belt", () => now);
    w.fogWatchActive = false;
    for (const id of ["s1", "s2", "s3"]) w.updateVehicle({ vehicleId: id, kind: "car", km: 20.2, dir: "up", speedKmh: 44, simulated: true, samples: jolt(now) });
    const braking = [{ t: now, speedKmh: 50 }, { t: now + 300, speedKmh: 38, accelG: 1.1 }, { t: now + 700, speedKmh: 30 }];
    for (const id of ["p1", "p2", "p3"]) w.updateVehicle({ vehicleId: id, kind: "car", km: 30.2, dir: "up", speedKmh: 30, samples: braking });
    w.recompute();
    expect(w.signalAt(20.2, "up")!.defects).toBeUndefined();
    expect(w.signalAt(30.2, "up")!.defects).toBeUndefined();
  });
});
