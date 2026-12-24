import { describe, expect, it } from "vitest";
import { chainage, directionOf, haversineM, locate, type RoadLine } from "../src/index.js";

// A synthetic road: 10 km due south, then 10 km due east (roughly the shape of an expressway bend).
const start: [number, number] = [77.5, 28.4];
const kmLat = 1 / 111.195; // degrees of latitude per km
const bend: [number, number] = [77.5, 28.4 - 10 * kmLat];
const kmLon = 1 / (111.195 * Math.cos((bend[1] * Math.PI) / 180));
const end: [number, number] = [77.5 + 10 * kmLon, bend[1]];
const LINE: RoadLine = { id: "t", kmAtStart: 0, coords: [start, bend, end], source: "test" };
const CH = chainage(LINE);

describe("GPS to km on the real road", () => {
  it("measures the line", () => {
    expect(CH.lengthM / 1000).toBeCloseTo(20, 1);
    expect(haversineM(start, bend) / 1000).toBeCloseTo(10, 2);
  });

  it("puts a fix 30 m beside the road at km 4 on km 4, 30 m off", () => {
    const lat = 28.4 - 4 * kmLat;
    const lon = 77.5 + 0.03 * kmLon;
    const l = locate(LINE, CH, lat, lon)!;
    expect(l.km).toBeCloseTo(4, 2);
    expect(l.offsetM).toBeGreaterThan(25);
    expect(l.offsetM).toBeLessThan(35);
    expect(l.roadBearing).toBeCloseTo(180, 0);
  });

  it("works after the bend", () => {
    const l = locate(LINE, CH, bend[1], bend[0] + 3 * kmLon)!;
    expect(l.km).toBeCloseTo(13, 2);
  });

  it("tells the carriageway from the heading, or from km change when slow", () => {
    const l = locate(LINE, CH, 28.4 - 4 * kmLat, 77.5)!;
    expect(directionOf(l, 178, 60, null)).toBe("up"); // heading south = km rising here
    expect(directionOf(l, 2, 60, null)).toBe("down");
    expect(directionOf(l, 90, 60, null)).toBeNull(); // across the road: unknown
    expect(directionOf(l, null, 3, 4.1)).toBe("down");
    expect(directionOf(l, null, 3, 3.999)).toBeNull(); // too little movement
  });
});

import { CORRIDORS, zoneNear, zoneMessage } from "../src/index.js";

describe("village, school and bend zones (rural roads)", () => {
  const R = CORRIDORS["rural-sugar-belt"];
  const day = Date.parse("2026-12-18T06:00:00Z"); // 11:30 IST
  const night = Date.parse("2026-12-18T16:00:00Z"); // 21:30 IST
  it("warns 500 m before a village in the direction of travel, not behind it", () => {
    expect(zoneNear(R, 9.2, "up", "car", day)?.zone.name).toBe("Butrara market");
    expect(zoneNear(R, 9.2, "down", "car", day)).toBeNull(); // driving away from it
    expect(zoneNear(R, 8.9, "up", "car", day)).toBeNull(); // still 700 m out
  });
  it("is lower for heavy vehicles and after dark", () => {
    expect(zoneNear(R, 10, "up", "car", day)?.kmh).toBe(40);
    expect(zoneNear(R, 10, "up", "truck", day)?.kmh).toBe(30);
    expect(zoneNear(R, 10, "up", "car", night)?.kmh).toBe(30);
  });
  it("speaks a fixed sentence with the limit", () => {
    const z = zoneNear(R, 9.2, "up", "car", day)!;
    const m = zoneMessage(z.zone, z.kmh, z.distanceM, "en");
    expect(m.maxKmh).toBe(40);
    expect(m.spoken).toBe("Market ahead, Butrara market. Keep to 40. People and animals may be on the road.");
  });
});
