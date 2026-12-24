import { describe, expect, it } from "vitest";
import { CORRIDORS, limitHere, SpeedLog, topHotspots, type BlockSignal } from "../src/index.js";

const rural = Object.values(CORRIDORS).find((c) => (c.zones ?? []).length > 0)!;
// 20 Jan 2027, 21:00 IST: fog season, night.
const NIGHT = Date.UTC(2027, 0, 20, 15, 30);
// 20 Jul 2027, 11:00 IST: no season, day.
const DAY = Date.UTC(2027, 6, 20, 5, 30);

function drive(log: SpeedLog, id: string, km: number, speed: number, from: number, secs: number, at = NIGHT) {
  for (let t = 0; t <= secs; t += 2) log.add(rural, id, km, "up", speed, limitHere(rural, null, km, "truck", at), from + t * 1000);
}

describe("speed hotspots", () => {
  it("uses the market's night limit for a truck inside the bazaar", () => {
    const l = limitHere(rural, null, 10.2, "truck", NIGHT);
    expect(l.why).toBe("zone");
    expect(l.kmh).toBe(30);
    expect(l.label).toContain("Butrara market");
  });

  it("uses the posted limit outside zones and the fog advice when lower", () => {
    expect(limitHere(rural, null, 6.5, "car", DAY).why).toBe("posted");
    const sig = { state: "danger", maxKmh: { car: 20, two_wheeler: 20, truck: 20, bus: 20, tractor: 20 } } as unknown as BlockSignal;
    const l = limitHere(rural, sig, 6.5, "car", DAY);
    expect(l).toMatchObject({ kmh: 20, why: "fog" });
  });

  it("finds the bazaar where trucks keep 50 at night, and not the stretch where they keep to the limit", () => {
    const log = new SpeedLog();
    drive(log, "t1", 10.3, 50, NIGHT, 180);
    drive(log, "t2", 6.5, 50, NIGHT, 180);
    const cells = log.summary(rural, NIGHT + 200_000);
    const top = topHotspots(cells);
    expect(top).toHaveLength(1);
    expect(top[0].kmStart).toBe(10);
    expect(top[0].reason).toContain("Butrara market");
    expect(top[0].worstOverKmh).toBe(20);
    const calm = cells.find((c) => c.index === 6)!;
    expect(calm.overSecs).toBe(0);
  });

  it("forgets data older than the window and ignores stopped vehicles", () => {
    const log = new SpeedLog(60_000, 2);
    drive(log, "t1", 10.3, 50, NIGHT, 60);
    log.add(rural, "s", 4, "up", 0, limitHere(rural, null, 4, "car", NIGHT), NIGHT + 1000);
    expect(log.summary(rural, NIGHT + 61_000).some((c) => c.index === 4)).toBe(false);
    expect(log.summary(rural, NIGHT + 10 * 60_000)).toHaveLength(0);
  });
});

describe("act here first", () => {
  it("merges neighbouring hot kilometres into one stretch", () => {
    const cell = (index: number, overSecs: number, reason = "fog-season limit") => ({ dir: "down" as const, index, kmStart: 95 + index, kmEnd: 96 + index, secs: 300, overSecs, worstOverKmh: 10 + index, reason, why: "season" as const });
    const top = topHotspots([cell(4, 200), cell(5, 220), cell(6, 210), cell(9, 100), cell(12, 10)]);
    expect(top).toHaveLength(2);
    expect(top[0]).toMatchObject({ kmStart: 99, kmEnd: 102, secs: 900, overSecs: 630, worstOverKmh: 16 });
    expect(top[1]).toMatchObject({ kmStart: 104, kmEnd: 105 });
  });
});
