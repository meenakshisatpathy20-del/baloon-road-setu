import { describe, expect, it } from "vitest";
import { estimateVisibility, syntheticFogFrame } from "../src/visibility.js";

const W = 160, H = 120;

describe("camera visibility estimate", () => {
  for (const vis of [40, 80, 150, 300]) {
    it(`reads fog of ${vis} m within 35%`, () => {
      const e = estimateVisibility(syntheticFogFrame(W, H, vis), W, H);
      expect(e.visM).not.toBeNull();
      expect(Math.abs(e.visM! - vis) / vis).toBeLessThan(0.35);
      expect(e.confidence).toBeGreaterThanOrEqual(0.5);
    });
  }
  it("orders denser fog below thinner fog", () => {
    const a = estimateVisibility(syntheticFogFrame(W, H, 50), W, H).visM!;
    const b = estimateVisibility(syntheticFogFrame(W, H, 200), W, H).visM!;
    expect(a).toBeLessThan(b);
  });
  it("refuses a frame too dark to read", () => {
    const dark = new Uint8ClampedArray(W * H * 4).fill(5);
    expect(estimateVisibility(dark, W, H).visM).toBeNull();
  });
  it("gives low confidence when the camera does not see a road", () => {
    const flat = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { const v = 120 + ((i * 37) % 60); flat.set([v, v, v, 255], i * 4); }
    const e = estimateVisibility(flat, W, H);
    expect(e.visM === null || e.confidence < 0.5).toBe(true);
  });
});

describe("camera visibility extremes", () => {
  it("reads a frame that is all fog as dense fog, not clear", () => {
    const all = new Uint8ClampedArray(160 * 120 * 4);
    for (let i = 0; i < 160 * 120; i++) all.set([219, 222, 224, 255], i * 4);
    const e = estimateVisibility(all, 160, 120);
    expect(e.visM).toBeLessThanOrEqual(20);
  });
});

describe("the camera refuses night and glare instead of guessing", () => {
  const W = 160, H = 120;
  it("a night frame is flagged night, with no number", () => {
    const night = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) night.set([20, 22, 30, 255], i * 4);
    const e = estimateVisibility(night, W, H);
    expect(e.visM).toBeNull();
    expect(e.flag).toBe("night");
  });
  it("headlights in a dark frame are flagged glare, not read as fog", () => {
    const f = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) f.set([40, 40, 48, 255], i * 4);
    for (let y = 70; y < 80; y++) for (let x = 60; x < 100; x++) f.set([255, 255, 250, 255], (y * W + x) * 4); // oncoming lamps
    const e = estimateVisibility(f, W, H);
    expect(e.visM).toBeNull();
    expect(e.flag).toBe("glare");
  });
  it("daylight fog frames still read", () => {
    expect(estimateVisibility(syntheticFogFrame(W, H, 80), W, H).visM).not.toBeNull();
  });
});
