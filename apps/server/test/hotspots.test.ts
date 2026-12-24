import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

describe("speed hotspots in the control room", () => {
  it("finds the school where a car keeps 55 at night, from its 2 s positions alone", () => {
    let now = Date.UTC(2027, 0, 20, 15, 30); // 21:00 IST, fog season
    const w = new World("t", "rural-sugar-belt", () => now);
    for (let t = 0; t < 200; t += 2) {
      now += 2000;
      w.updateVehicle({ vehicleId: "phone-a", kind: "car", km: 3.5, dir: "up", speedKmh: 55 });
      w.updateVehicle({ vehicleId: "phone-b", kind: "car", km: 7.5, dir: "up", speedKmh: 45 });
    }
    const h = w.publicState().hotspots;
    expect(h.windowMin).toBe(60);
    expect(h.top).toHaveLength(1);
    expect(h.top[0]).toMatchObject({ kmStart: 3, dir: "up", why: "zone" });
    expect(h.top[0].reason).toContain("near Banat");
    w.reset();
    expect(w.publicState().hotspots.cells).toHaveLength(0);
  });
});
