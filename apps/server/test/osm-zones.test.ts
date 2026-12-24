import { describe, expect, it } from "vitest";
import { bends } from "../scripts/osm-zones.js";
import { RURAL_SUGAR_BELT } from "@roadsetu/brain";

// 10 m steps; 1 degree of latitude ≈ 111 km.
const step = 10 / 111_000;
function line(turnDegTotal: number, arcM: number) {
  const pts: [number, number][] = [];
  let lat = 29.4, lon = 77.3, h = 0;
  const n1 = 50, n2 = Math.round(arcM / 10), dh = turnDegTotal / n2;
  for (let i = 0; i < n1 + n2 + 50; i++) {
    pts.push([lon, lat]);
    if (i >= n1 && i < n1 + n2) h += dh;
    lat += step * Math.cos((h * Math.PI) / 180);
    lon += (step * Math.sin((h * Math.PI) / 180)) / Math.cos((lat * Math.PI) / 180);
  }
  return { id: "t", kmAtStart: 0, coords: pts, source: "test" };
}

describe("real zones from OpenStreetMap", () => {
  it("finds a sharp bend from the road line's own curvature, and none on a straight road", () => {
    expect(bends(line(0, 200))).toEqual([]);
    const b = bends(line(90, 160)); // 90° over 160 m: radius ≈ 100 m
    expect(b.length).toBe(1);
    expect(b[0].radiusM).toBeLessThan(150);
    expect(bends(line(20, 400))).toEqual([]); // gentle: radius ≈ 1.1 km
  });

  it("every zone on the rural road says whether it is mapped or an example", () => {
    const z = RURAL_SUGAR_BELT.zones!;
    expect(z.every((x) => x.source === "osm" || x.source === "example")).toBe(true);
    expect(z.some((x) => x.source === "osm" && /mandi/.test(x.name))).toBe(true);
  });
});
