import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

describe("real-use evidence for a pilot", () => {
  it("counts people's phones and trip answers, never the simulated fleet, and keeps them across a restart and a replay", () => {
    const w = new World("t", "yamuna-mathura");
    w.updateVehicle({ vehicleId: "sim-car-1", kind: "car", km: 130, dir: "down", speedKmh: 60, simulated: true });
    w.updateVehicle({ vehicleId: "phone-a", kind: "truck", km: 131, dir: "down", speedKmh: 50 });
    w.addFeedback({ mode: "gps", kind: "truck", useful: true, issue: null, warnings: 3, withinPct: 92, minutes: 25 });
    w.addFeedback({ mode: "gps", kind: "car", useful: false, issue: "could_not_hear", warnings: 1, withinPct: 70, minutes: 10 });
    w.addFeedback({ mode: "demo", kind: "bus", useful: true, issue: null, warnings: 2, withinPct: null, minutes: 3 });
    const r = w.realUse();
    expect(r.phonesNow).toBe(1);
    expect(r.gps).toMatchObject({ trips: 2, useful: 1, medianWithinPct: 92, minutes: 35 });
    expect(r.gps.issues.could_not_hear).toBe(1);
    expect(r.demo.trips).toBe(1);

    w.reset(); // the public replay resets the road, not the evidence
    const w2 = new World("t", "yamuna-mathura");
    w2.loadState(JSON.parse(JSON.stringify(w.saveState())));
    expect(w2.realUse().gps.trips).toBe(2);
  });
});
