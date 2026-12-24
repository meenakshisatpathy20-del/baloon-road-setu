import { describe, expect, it } from "vitest";
import { nudgeDue, nudgePhrase, type SpeedSample } from "../src/index.js";

const run = (kmh: number[], max = 40): SpeedSample[] => kmh.map((k, i) => ({ t: i * 1000, kmh: k, maxKmh: max }));

describe("over-speed nudge", () => {
  it("speaks after 4 s clearly above the limit", () => {
    expect(nudgeDue(run([55, 56, 55, 56, 55, 56]), null, 5000)).toEqual({ maxKmh: 40, kmh: 56 });
  });
  it("allows a small margin (speedometers read high)", () => {
    expect(nudgeDue(run([44, 45, 44, 45, 44, 45]), null, 5000)).toBeNull();
  });
  it("does not nag: once per 30 s", () => {
    expect(nudgeDue(run([55, 56, 55, 56, 55, 56]), 0, 5000)).toBeNull();
  });
  it("stays quiet while the driver is already braking towards the limit", () => {
    expect(nudgeDue(run([70, 70, 66, 62, 58, 54]), null, 5000)).toBeNull();
  });
  it("needs a few seconds of history (no nudge at the first reading)", () => {
    expect(nudgeDue(run([70]), null, 0)).toBeNull();
  });
  it("is a short fixed sentence", () => {
    expect(nudgePhrase(30, "hi")).toBe("Speed zyada hai. Yahan tees tak.");
    expect(nudgePhrase(30, "en")).toBe("Too fast. 30 here.");
  });
});
