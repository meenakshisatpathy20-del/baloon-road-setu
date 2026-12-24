import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chainage, locate, type RoadLine } from "@roadsetu/brain";

const line = JSON.parse(readFileSync(new URL("../road/yamuna-osm.json", import.meta.url), "utf8")) as RoadLine;
const ch = chainage(line);

describe("OpenStreetMap road line (GPS mode)", () => {
  it("is the whole expressway and credits OpenStreetMap", () => {
    expect(ch.lengthM / 1000).toBeGreaterThan(160);
    expect(ch.lengthM / 1000).toBeLessThan(170);
    expect(line.source).toMatch(/OpenStreetMap/);
  });

  it("puts a fix at Baldeo, Mathura near km 127, on the road", () => {
    const loc = locate(line, ch, 27.394141, 77.816949)!;
    expect(loc.km).toBeGreaterThan(125);
    expect(loc.km).toBeLessThan(129);
    expect(loc.offsetM).toBeLessThan(50);
  });

  it("knows a point far away is not on this road", () => {
    const loc = locate(line, ch, 23.41, 85.44);
    expect(loc == null || loc.offsetM > 1000).toBe(true);
  });
});

describe("OpenStreetMap rural road line (Shamli → Muzaffarnagar)", () => {
  const rural = JSON.parse(readFileSync(new URL("../road/rural-osm.json", import.meta.url), "utf8")) as RoadLine;
  const rch = chainage(rural);

  it("starts at Shamli and covers the 20 km corridor", () => {
    expect(rch.lengthM / 1000).toBeGreaterThan(20);
    expect(locate(rural, rch, 29.446, 77.3099)!.km).toBeLessThan(0.2);
  });

  it("puts a fix near Butrara at about km 15.7", () => {
    const loc = locate(rural, rch, 29.4745188, 77.4603913)!;
    expect(loc.km).toBeGreaterThan(15.4);
    expect(loc.km).toBeLessThan(16);
    expect(loc.offsetM).toBeLessThan(20);
  });
});
