import { describe, expect, it } from "vitest";
import { BASE, runMany } from "../scripts/impact.js";

describe("impact simulation (same traffic, with and without RoadSetu)", () => {
  const seeds = [1000, 1001, 1002];
  const none = runMany({ ...BASE, adoption: 0 }, seeds);
  const half = runMany({ ...BASE, adoption: 0.5 }, seeds);
  it("has no crashes before the incident (the driver model is stable)", () => {
    expect(none.warmupImpacts + half.warmupImpacts).toBe(0);
  });
  it("produces a pile-up in 40 m fog without warnings", () => {
    expect(none.severe).toBeGreaterThan(10);
  });
  it("cuts severe rear-end impacts when half the vehicles carry the app", () => {
    expect(half.severe).toBeLessThan(none.severe * 0.6);
    expect(half.firstWarningMedianS).not.toBeNull();
  });
});
