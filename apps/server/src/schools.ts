import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SchoolContact } from "./world.js";

/**
 * Schools whose vans use each pilot road. Real schools come from OpenStreetMap (scripts/osm-schools.ts →
 * road/schools.json, within 1 km of the rural road, 2 km of the expressway). OpenStreetMap maps schools only
 * in the towns at the road's two ends; the village schools in between (every village has a primary school)
 * are not mapped yet, so one example stands for them at Banat. Phone numbers are placeholders until the
 * district registers each principal and van driver.
 */
type OsmSchool = { name: string; km: number; offM: number; osm: string };
let osm: Record<string, OsmSchool[]> = {};
try {
  osm = JSON.parse(readFileSync(fileURLToPath(new URL("../road/schools.json", import.meta.url)), "utf8"));
} catch {
  /* no file: examples only */
}

const EXAMPLES: Record<string, Omit<SchoolContact, "id">[]> = {
  "rural-sugar-belt": [{ name: "Primary school, Banat", km: 3.6, phone: "9000000201", vanPhones: ["9000000211"], source: "example" }],
};

let n = 0;
const placeholder = () => `90000003${String(++n).padStart(2, "0")}`;

export const SCHOOLS: Record<string, Omit<SchoolContact, "id">[]> = Object.fromEntries(
  [...new Set([...Object.keys(osm), ...Object.keys(EXAMPLES)])].map((corridor) => [
    corridor,
    [
      ...(osm[corridor] ?? []).map((s) => ({ name: s.name, km: s.km, phone: placeholder(), vanPhones: [placeholder(), placeholder()], source: "osm" as const, osm: s.osm })),
      ...(EXAMPLES[corridor] ?? []),
    ].sort((a, b) => a.km - b.km),
  ]),
);
