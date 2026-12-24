import { describe, expect, it } from "vitest";
import { triageReadings, triageRules } from "../src/triage.js";
import { estimateVisibility, syntheticFogFrame } from "../src/visibility.js";

describe("Hinglish triage: free words to one structured intent, by rules", () => {
  it("a stopped truck and no visibility in one sentence is both", () => {
    const t = triageRules("bhai aage truck kharab khada hai aur kuch dikh nahi raha");
    expect(t).toMatchObject({ intent: "STOPPED_VEHICLE_AND_FOG", visibilityEst: 20, by: "rules" });
    expect(t.confidence).toBeGreaterThanOrEqual(0.9);
    expect(triageReadings(t)).toEqual({ stopped: true, visM: 20 });
  });
  it("the fixed SMS codes still work word for word", () => {
    expect(triageRules("DHUND 50")).toMatchObject({ intent: "FOG", visibilityEst: 50, by: "code", confidence: 0.99 });
    expect(triageRules("GAADI RUKI")).toMatchObject({ intent: "STOPPED_VEHICLE", by: "code" });
    expect(triageRules("SAAF HAI")).toMatchObject({ intent: "CLEAR", visibilityEst: 300 });
  });
  it("crashes, help and nonsense", () => {
    expect(triageRules("do gaadiyon ki takkar ho gayi").intent).toBe("CRASH");
    expect(triageRules("madad chahiye").intent).toBe("HELP");
    expect(triageRules("gaana chalao")).toMatchObject({ intent: "UNKNOWN", confidence: 0 });
    expect(triageReadings(triageRules("gaana chalao"))).toEqual({ stopped: false, visM: null });
  });
  it("a fog word with no distance is low confidence and gives no metres", () => {
    expect(triageRules("bahut dhund hai")).toMatchObject({ intent: "FOG", visibilityEst: null });
    expect(triageRules("bahut dhund hai").confidence).toBeLessThan(0.85);
  });
});

describe("camera optics: the Koschmieder numbers behind the metres", () => {
  it("a 60 m fog frame reports β near 3/60 per metre, and no glare", () => {
    const e = estimateVisibility(syntheticFogFrame(160, 120, 60), 160, 120);
    expect(e.optics.visibilityMeters).toBe(e.visM);
    expect(e.optics.atmosphericExtinctionBeta!).toBeGreaterThan(0.03);
    expect(e.optics.atmosphericExtinctionBeta!).toBeLessThan(0.08);
    expect(e.optics.glareRejected).toBe(false);
    expect(e.optics.confidenceScore).toBe(e.confidence);
  });
  it("a glare frame says glareRejected and gives no β", () => {
    const W = 160, H = 120;
    const f = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) f.set([40, 40, 48, 255], i * 4);
    for (let y = 70; y < 80; y++) for (let x = 60; x < 100; x++) f.set([255, 255, 250, 255], (y * W + x) * 4);
    const e = estimateVisibility(f, W, H);
    expect(e.optics).toEqual({ visibilityMeters: null, atmosphericExtinctionBeta: null, glareRejected: true, confidenceScore: 0 });
  });
});
