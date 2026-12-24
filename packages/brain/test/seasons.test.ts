import { describe, expect, it } from "vitest";
import { advisedMaxKmh, safeSystemKmh, computeSignals, CORRIDORS, physicsMaxKmh, rulesConditions, type BlockCondition, type Weather } from "../src/index.js";

const base: Weather = { km: 10, tempC: 18, dewPointC: 8, humidityPct: 50, precipMm: 0, snowCm: 0, visM: null, windGustKmh: 10, isDay: true, month: 1, elevationM: 250, source: "demo" };
const rural = Object.values(CORRIDORS).find((c) => c.layout === "two_way")!;
const T = Date.UTC(2027, 0, 10, 6, 0);

describe("all-seasons physics", () => {
  it("matches the IRC stopping-sight formula on a dry road (about 180 m at 100 km/h)", () => {
    // Inverse check: the speed that stops in 182 m with f 0.35 and 2.5 s is about 100 km/h.
    expect(Math.round(physicsMaxKmh(182, "car"))).toBeGreaterThanOrEqual(99);
    expect(Math.round(physicsMaxKmh(182, "car"))).toBeLessThanOrEqual(101);
  });
  it("lower grip always means a lower or equal speed, for every vehicle", () => {
    for (const kind of ["car", "truck", "two_wheeler", "school_van"] as const)
      for (const vis of [null, 300, 150, 80])
        expect(advisedMaxKmh(vis, kind, 100, "ice")!).toBeLessThanOrEqual(advisedMaxKmh(vis, kind, 100, "snow")!),
          expect(advisedMaxKmh(vis, kind, 100, "snow")!).toBeLessThanOrEqual(advisedMaxKmh(vis, kind, 100, "wet")!),
          expect(advisedMaxKmh(vis, kind, 100, "wet")!).toBeLessThanOrEqual(advisedMaxKmh(vis, kind, 100, "dry")!);
  });
  it("a wet, clear road slows a car below the posted 100, ice far more", () => {
    expect(advisedMaxKmh(null, "car", 100, "dry")).toBe(100);
    expect(advisedMaxKmh(null, "car", 100, "wet")!).toBeLessThan(100);
    expect(advisedMaxKmh(null, "car", 100, "ice")!).toBeLessThanOrEqual(50);
  });
});

describe("rules reading of the weather", () => {
  it("rain makes the road wet, snow snowy, near-freezing wet air in the hills icy", () => {
    expect(rulesConditions({ ...base, precipMm: 4, month: 7 }).surface).toBe("wet");
    expect(rulesConditions({ ...base, snowCm: 1, tempC: -2 }).surface).toBe("snow");
    expect(rulesConditions({ ...base, tempC: 0, humidityPct: 95, elevationM: 3000 })).toMatchObject({ surface: "ice", season: "black_ice" });
  });
  it("fog from the model is used but with low confidence; dust in a hot gusty May", () => {
    const f = rulesConditions({ ...base, visM: 120, humidityPct: 98 });
    expect(f.season).toBe("winter_fog");
    expect(f.confidence).toBeLessThan(0.6);
    expect(rulesConditions({ ...base, visM: 300, month: 5, tempC: 41, humidityPct: 20, windGustKmh: 60 }).season).toBe("dust_storm");
  });
  it("cold wave at 4 °C, heat at 40 °C, night after dark", () => {
    expect(rulesConditions({ ...base, tempC: 3, dewPointC: -5 }).season).toBe("cold_wave");
    expect(rulesConditions({ ...base, tempC: 44, month: 5 }).season).toBe("summer_heat");
    expect(rulesConditions({ ...base, isDay: false }).season).toBe("night");
  });
});

describe("conditions in the engine", () => {
  const cond = (o: Partial<BlockCondition>): BlockCondition => ({ fromKm: 10, toKm: 14, surface: "dry", visCapM: null, season: "clear", reason: "test", by: "rules", confidence: 0.8, until: T + 3600_000, ...o });

  it("a wet stretch of expressway turns clear blocks slow with a lower number and says why", () => {
    const xw = CORRIDORS["yamuna-mathura"];
    const s = computeSignals(xw, [], T, undefined, { fogWatchActive: false, conditions: [cond({ fromKm: 100, toKm: 104, surface: "wet", season: "monsoon", reason: "rain 4 mm" })] });
    const b = s.signals.find((x) => x.dir === "up" && x.kmStart === 101)!;
    expect(b.state).toBe("slow");
    expect(b.surface).toBe("wet");
    expect(b.reason).toMatch(/Wet road/);
    expect(b.maxKmh!.car!).toBeLessThan(100);
  });

  it("a wet 60 km/h village road stays as it is: the grip does not lower that speed", () => {
    const s = computeSignals(rural, [], T, undefined, { fogWatchActive: false, conditions: [cond({ surface: "wet" })] });
    expect(s.signals.find((x) => x.dir === "up" && x.kmStart === 11)!.state).toBe("clear");
  });

  it("a weather visibility cap of 40 m puts the stretch on hold", () => {
    const s = computeSignals(rural, [], T, undefined, { fogWatchActive: false, conditions: [cond({ visCapM: 40, season: "winter_fog" })] });
    expect(s.signals.find((x) => x.dir === "up" && x.kmStart === 12)!.state).toBe("hold");
  });

  it("a condition never raises a speed: a 900 m cap does not beat a 60 m road report", () => {
    const r = [{ id: "p1", kind: "visibility" as const, source: "patrol" as const, trust: "high" as const, senderId: "pat", km: 12.5, dir: "up" as const, visM: 60, at: T - 1000 }];
    const s = computeSignals(rural, r, T, undefined, { fogWatchActive: true, conditions: [cond({ visCapM: 900 })] });
    expect(s.signals.find((x) => x.dir === "up" && x.kmStart === 12)!.visM).toBe(60);
  });

  it("staged: drivers in clear air are eased down before a hold and told what is ahead", () => {
    const s = computeSignals(rural, [], T, undefined, { fogWatchActive: false, staged: true, conditions: [cond({ fromKm: 20, toKm: 22, visCapM: 40, season: "winter_fog" })] });
    const up = s.signals.filter((x) => x.dir === "up").sort((a, b) => a.index - b.index);
    const hold = up.findIndex((x) => x.state === "hold");
    expect(hold).toBeGreaterThan(2);
    const before = up[hold - 1];
    expect(before.state).toBe("slow");
    expect(before.ahead?.distKm).toBe(1);
    expect(before.maxKmh!.car!).toBeLessThanOrEqual(20);
    // Each block upstream at most 20 km/h above the next.
    for (let i = hold - 3; i < hold - 1; i++) expect(up[i].maxKmh!.car! - up[i + 1].maxKmh!.car!).toBeLessThanOrEqual(20);
    expect(up[hold - 2].reason).toMatch(/in 2 km/);
  });
});

describe("Safe System caps", () => {
  it("30 at schools and markets, 50 in villages, 70 on an undivided road, none on a divided one", () => {
    expect(safeSystemKmh("two_way", "school")).toBe(30);
    expect(safeSystemKmh("two_way", "village")).toBe(50);
    expect(safeSystemKmh("two_way")).toBe(70);
    expect(safeSystemKmh("divided")).toBe(Infinity);
  });
});

describe("what each vehicle hears on ice", () => {
  it("firm caps: cars 30, trucks and buses 20, two-wheelers 20 on ice; the cab says why, in Hindi", async () => {
    const { cabMessage } = await import("../src/index.js");
    const xw = CORRIDORS["yamuna-mathura"];
    const s = computeSignals(xw, [], T, undefined, { fogWatchActive: false, conditions: [{ fromKm: 100, toKm: 104, surface: "ice", visCapM: null, season: "black_ice", reason: "1 °C drizzle", by: "rules", confidence: 0.6, until: T + 3600_000 }] });
    const b = s.signals.find((x) => x.dir === "up" && x.kmStart === 101)!;
    expect(b.maxKmh).toMatchObject({ car: 30, truck: 20, bus: 20, two_wheeler: 20 });
    expect(b.maxKmh!.tractor!).toBeLessThanOrEqual(20);
    const bike = cabMessage(b, "two_wheeler", 101.2, "hi");
    expect(bike.line).toMatch(/काली बर्फ़/);
    expect(bike.spoken).toMatch(/kaali barf.*se zyada nahin/s);
    expect(bike.spoken).toMatch(/paidal/);
    expect(cabMessage(b, "truck", 101.2, "en").spoken).toMatch(/Black ice possible.*Not more than 20/);
  });
  it("drivers in clear air before a fog bank hear how far away it is", async () => {
    const { cabMessage } = await import("../src/index.js");
    const s = computeSignals(rural, [], T, undefined, { fogWatchActive: false, staged: true, conditions: [{ fromKm: 20, toKm: 22, surface: "dry", visCapM: 40, season: "winter_fog", reason: "fog", by: "rules", confidence: 0.6, until: T + 3600_000 }] });
    const up = s.signals.filter((x) => x.dir === "up").sort((a, b) => a.index - b.index);
    const before = up[up.findIndex((x) => x.state === "hold") - 2];
    expect(cabMessage(before, "car", before.kmStart, "en").line).toMatch(/Worse ahead in 2 km/);
  });
});
