import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

describe("driver visibility reports in the world", () => {
  it("asks a driver on a grey block, takes the answer once, and two drivers make the block yellow", () => {
    let now = Date.UTC(2026, 11, 18, 23, 0);
    const w = new World("t", "yamuna-mathura", () => now);
    w.updateVehicle({ vehicleId: "phone-a", kind: "car", km: 130.5, dir: "down", speedKmh: 70 });
    w.updateVehicle({ vehicleId: "phone-b", kind: "truck", km: 130.2, dir: "down", speedKmh: 55 });
    w.recompute();
    expect(w.signalAt(130.5, "down")!.state).toBe("nodata"); // moving traffic alone is not visibility
    expect(w.cabState("phone-a")!.askVisibility).toBe(true);
    expect(w.cabState("phone-a")!.askVisibility).toBe(true); // stays open for an answer
    expect(w.reportVisibility("phone-a", 80)).not.toBeNull();
    expect(w.cabState("phone-a")!.askVisibility).toBe(false); // answered
    expect(w.reportVisibility("phone-a", 80)).toBeNull(); // once per 2 min
    expect(w.signalAt(130.5, "down")!.reason).toMatch(/unconfirmed/);
    now += 30_000;
    w.reportVisibility("phone-b", 70);
    const s = w.signalAt(130.5, "down")!;
    expect(s.state).toBe("slow");
    expect(s.visM).toBe(80);
    now += 40_000;
    expect(w.cabState("phone-b")!.askVisibility).toBe(false); // block is no longer grey
  });
});
