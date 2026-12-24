/**
 * Real schools along the two pilot roads, from OpenStreetMap, for the dawn fog notice and the school-van cab.
 *
 *   npm run osm-schools -w @roadsetu/server                      # fetch both roads, write src/schools.ts
 *   npm run osm-schools -w @roadsetu/server -- rural saved.json  # use a saved Overpass answer for one road
 *
 * It asks Overpass for amenity=school|college|kindergarten in a box around each road line, puts each one on
 * the road with the cab's own chainage code, and keeps those within NEAR_M of the line: their vans use the road.
 * Phone numbers are placeholders until the district registers each school (principal and van drivers).
 * Data: © OpenStreetMap contributors, ODbL 1.0.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chainage, locate, type RoadLine } from "@roadsetu/brain";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const ROADS = {
  rural: { corridor: "rural-sugar-belt", file: "../road/rural-osm.json", nearM: 1000, kmMin: 0, kmMax: 40 },
  yamuna: { corridor: "yamuna-mathura", file: "../road/yamuna-osm.json", nearM: 2000, kmMin: 95, kmMax: 155 },
} as const;
type Key = keyof typeof ROADS;

async function overpass(box: string): Promise<any[]> {
  const q = `[out:json][timeout:120];nwr["amenity"~"^(school|college|kindergarten)$"](${box});out center tags;`;
  for (let i = 0; i < 6; i++) {
    if (i) await new Promise((r) => setTimeout(r, 15_000 * i));
    try {
      const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "RoadSetu-prototype/0.1" }, body: "data=" + encodeURIComponent(q) });
      const t = await res.text();
      if (res.ok && t.startsWith("{")) return JSON.parse(t).elements;
      console.error(`Overpass try ${i + 1}: ${res.status}`);
    } catch (e) { console.error(`Overpass try ${i + 1}: ${(e as Error).message}`); }
  }
  throw new Error("Overpass unreachable");
}

function boxOf(line: RoadLine, padDeg = 0.03): string {
  const lats = line.coords.map((c) => c[1]), lons = line.coords.map((c) => c[0]);
  return [Math.min(...lats) - padDeg, Math.min(...lons) - padDeg, Math.max(...lats) + padDeg, Math.max(...lons) + padDeg].map((x) => x.toFixed(3)).join(",");
}

type Row = { name: string; km: number; offM: number; osm: string };
async function schoolsFor(key: Key, saved?: string): Promise<Row[]> {
  const r = ROADS[key];
  const line = JSON.parse(readFileSync(here(r.file), "utf8")) as RoadLine;
  const ch = chainage(line);
  const els = saved ? JSON.parse(readFileSync(saved, "utf8")).elements : await overpass(boxOf(line));
  const rows: Row[] = [];
  for (const e of els) {
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    const name = (e.tags?.["name:en"] ?? e.tags?.name ?? "").trim();
    const loc = lat == null || !name ? null : locate(line, ch, lat, lon);
    if (!loc || loc.offsetM > r.nearM || loc.km < r.kmMin || loc.km > r.kmMax) continue;
    const fixed = name === name.toLowerCase() ? name.replace(/\b\w/g, (c: string) => c.toUpperCase()) : name;
    rows.push({ name: fixed.replace(/\bconventschool\b/i, "Convent School"), km: Math.round(loc.km * 10) / 10, offM: Math.round(loc.offsetM), osm: `${e.type}/${e.id}` });
  }
  return rows.sort((a, b) => a.offM - b.offM).slice(0, 6).sort((a, b) => a.km - b.km);
}

const [only, saved] = process.argv.slice(2) as [Key | undefined, string | undefined];
const file = here("../road/schools.json");
let out: Record<string, Row[]> = {};
try { out = JSON.parse(readFileSync(file, "utf8")); } catch { /* first run */ }
for (const key of Object.keys(ROADS) as Key[]) {
  if (only && only !== key) continue;
  out[ROADS[key].corridor] = await schoolsFor(key, only ? saved : undefined);
  console.log(key, out[ROADS[key].corridor]);
}
writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log("wrote road/schools.json");
