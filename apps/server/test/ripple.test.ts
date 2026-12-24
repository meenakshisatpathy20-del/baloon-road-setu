import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

describe("braking ripple: an unseen slow vehicle", () => {
  const setup = () => {
    let now = Date.UTC(2027, 0, 10, 16, 0); // 21:30 IST
    const w = new World("ripple", "rural-sugar-belt", () => now);
    w.fogWatchActive = false;
    const drive = (id: string, km: number, v: number) => w.updateVehicle({ vehicleId: id, kind: "car", km, dir: "up", speedKmh: v });
    return { w, drive, tick: (ms: number) => (now += ms) };
  };

  it("two cars forced from 48 to 18 km/h with no zone to explain it: a moving tractor or cart ahead, block slowed", () => {
    const { w, drive, tick } = setup();
    drive("a", 12.3, 48); drive("b", 12.2, 48);
    tick(3000);
    drive("a", 12.32, 18); drive("b", 12.25, 18);
    w.recompute();
    expect(w.inferred).toHaveLength(1);
    expect(w.inferred[0].moving).toBe(true);
    expect(w.inferred[0].speedKmh).toBe(18);
    expect(w.inferred[0].label).toContain("inferred from braking ripple");
    const s = w.signalAt(w.inferred[0].km, "up")!;
    expect(s.state).toBe("slow");
    expect(s.maxKmh!.car).toBeLessThanOrEqual(40);
    // A car coming up behind at 60 hears about it before it can see it.
    drive("c", 11.8, 60);
    w.updateVehicle({ vehicleId: "c", kind: "car", km: 11.8, dir: "up", speedKmh: 60, lang: "en" });
    const cab = w.cabState("c")!;
    expect(cab.message.title).toBe("Unlit slow vehicle ahead");
    expect(cab.message.line).toContain("~18 km/h");
    // The other side of the road is not touched.
    expect(w.inferred.every((o) => o.dir === "up")).toBe(true);
  });

  it("cars that come to a stand behind it read as stopped (0 km/h), not a moving tractor", () => {
    const { w, drive, tick } = setup();
    drive("a", 12.3, 48); drive("b", 12.2, 48);
    tick(2000);
    drive("a", 12.31, 12); drive("b", 12.22, 12);
    tick(2000);
    drive("a", 12.31, 0); drive("b", 12.23, 0);
    w.recompute();
    expect(w.inferred[0]?.moving).toBe(false);
    expect(w.inferred[0]?.label).toContain("0 km/h");
  });

  it("one car alone braking is not enough", () => {
    const { w, drive, tick } = setup();
    drive("a", 12.3, 48);
    tick(3000);
    drive("a", 12.32, 18);
    w.recompute();
    expect(w.inferred).toHaveLength(0);
  });
});

describe("SAFE by SMS from any phone", () => {
  it("answers with the live road and the speed for the vehicle named, under 160 characters", () => {
    let now = Date.UTC(2027, 0, 10, 16, 0);
    const w = new World("safe", "rural-sugar-belt", () => now);
    w.fogWatchActive = false;
    expect(w.roadSummarySms("SAFE")).toContain("abhi koi khatra nahin");
    w.addReading({ kind: "visibility", source: "roadside_post", senderId: "post:x", km: 10.4, dir: "up", visM: 60 });
    w.addReading({ kind: "visibility", source: "toll", senderId: "toll:y", km: 10.6, dir: "up", visM: 60 });
    for (const [id, km] of [["a", 15.3], ["b", 15.2]] as const) w.updateVehicle({ vehicleId: id, kind: "car", km, dir: "up", speedKmh: 48 });
    now += 3000;
    for (const [id, km] of [["a", 15.32], ["b", 15.25]] as const) w.updateVehicle({ vehicleId: id, kind: "car", km, dir: "up", speedKmh: 18 });
    w.recompute();
    const car = w.roadSummarySms("SAFE");
    const truck = w.roadSummarySms("safe truck");
    expect(car).toMatch(/LIVE: km \d+-\d+ dhundh ~60m \(max \d+\)/);
    expect(car).toContain("dheema tractor");
    expect(car.length).toBeLessThanOrEqual(160);
    const n = (s: string) => Number(s.match(/dhundh ~60m \(max (\d+)\)/)![1]);
    expect(n(truck)).toBeLessThanOrEqual(n(car));
  });
});
