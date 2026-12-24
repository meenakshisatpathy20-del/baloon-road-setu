/**
 * Real slow zones for the Shamli → Muzaffarnagar road, from OpenStreetMap.
 *
 *   npm run osm-zones -w @roadsetu/server            # fetch, print, write the brain file
 *   npm run osm-zones -w @roadsetu/server -- --dry   # fetch and print only
 *
 * What it does:
 *  1. Loads the real road line (road/rural-osm.json, km 0 at Shamli).
 *  2. Asks the Overpass API for schools, colleges, marketplaces and shops within 150 m of that line.
 *  3. Puts each one on the road with the same chainage code the cab uses (brain locate()).
 *  4. Finds sharp bends from the road geometry itself: radius under 230 m over a 120 m arc
 *     (IRC:73 minimum radius for a 60–65 km/h design speed on plain terrain).
 *  5. Writes packages/brain/src/zones-rural.ts as SpeedZone[], in the format the brain reads.
 *
 * Limits used (IRC:SP:55 school and market practice, IRC:67 bend advisory):
 *   school 30 km/h (heavy 25), market 40 (heavy 30, night 30), bend 40 (heavy 30).
 * Everything here is an advisory default that the road authority confirms once.
 * Data: © OpenStreetMap contributors, ODbL 1.0.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chainage, locate, haversineM, bearingDeg, angleDiff, type RoadLine, type SpeedZone } from "@roadsetu/brain";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const road = JSON.parse(readFileSync(here("../road/rural-osm.json"), "utf8")) as RoadLine & { source: string };
const ch = chainage(road);
const KM_END = 40;
const NEAR_M = 150;

type Hit = { km: number; offM: number; kind: "school" | "market" | "shop"; name: string; lat: number; lon: number; osm: string };

async function overpass(): Promise<any[]> {
  // Every ~4th vertex is enough for a 150 m corridor around a highway line.
  const pts = road.coords.filter((_, i) => i % 4 === 0 || i === road.coords.length - 1);
  const line = pts.map(([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join(",");
  const q = `[out:json][timeout:60];
(
  nwr(around:${NEAR_M},${line})["amenity"~"^(school|college|kindergarten)$"];
  nwr(around:${NEAR_M},${line})["amenity"="marketplace"];
  nwr(around:${NEAR_M},${line})["name"~"mandi|bazar|bazaar|market|haat",i]["highway"!~"."];
  nwr(around:${NEAR_M},${line})["shop"];
);
out center tags;`;
  // The main server is often busy: retry, then try the public mirrors.
  const hosts = ["https://overpass-api.de", "https://overpass-api.de", "https://overpass.kumi.systems", "https://overpass.private.coffee"];
  let last = "";
  for (const [i, h] of hosts.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 3000 * i));
    try {
      const res = await fetch(`${h}/api/interpreter`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "RoadSetu-prototype/0.1" },
        body: "data=" + encodeURIComponent(q),
      });
      if (res.ok) return ((await res.json()) as { elements: any[] }).elements;
      last = `${h} ${res.status}`;
    } catch (e) { last = `${h} ${(e as Error).message}`; }
    console.error(`Overpass try ${i + 1} failed: ${last}`);
  }
  throw new Error(`Overpass unreachable: ${last}`);
}

function hitsFrom(elements: any[]): Hit[] {
  const out: Hit[] = [];
  for (const e of elements) {
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    if (lat == null) continue;
    const loc = locate(road, ch, lat, lon);
    if (!loc || loc.offsetM > NEAR_M || loc.km > KM_END) continue;
    const t = e.tags ?? {};
    const kind = t.amenity === "marketplace" || /mandi|bazaa?r|haat/i.test(t.name ?? "") ? "market" : t.shop ? "shop" : "school";
    out.push({ km: +loc.km.toFixed(2), offM: Math.round(loc.offsetM), kind, name: t["name:en"] ?? t.name ?? "", lat, lon, osm: `${e.type}/${e.id}` });
  }
  return out.sort((a, b) => a.km - b.km);
}

/** Sharp bends from the road line: heading change over a 120 m arc, radius = arc / angle. */
export function bends(line: RoadLine, kmEnd = KM_END, arcM = 120, maxRadiusM = 230): { kmStart: number; kmEnd: number; radiusM: number }[] {
  const c = line.coords;
  const cum = [0];
  for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + haversineM(c[i - 1], c[i]));
  const out: { kmStart: number; kmEnd: number; radiusM: number }[] = [];
  let j = 0;
  for (let i = 0; i < c.length - 1; i++) {
    while (j < c.length - 1 && cum[j] - cum[i] < arcM) j++;
    if (cum[j] - cum[i] < arcM * 0.8) break;
    // Skip straight joins bridged across unmapped gaps (single long segments).
    if (cum[i + 1] - cum[i] > arcM || cum[j] - cum[j - 1] > arcM) continue;
    const turn = Math.abs(angleDiff(bearingDeg(c[i], c[i + 1]), bearingDeg(c[j - 1], c[j])));
    if (turn < 15) continue;
    const r = (cum[j] - cum[i]) / ((turn * Math.PI) / 180);
    if (r > maxRadiusM) continue;
    const a = line.kmAtStart + cum[i] / 1000, b = line.kmAtStart + cum[j] / 1000;
    if (a > kmEnd) break;
    const last = out[out.length - 1];
    if (last && a <= last.kmEnd + 0.05) { last.kmEnd = b; last.radiusM = Math.min(last.radiusM, Math.round(r)); }
    else out.push({ kmStart: a, kmEnd: b, radiusM: Math.round(r) });
  }
  return out.map((x) => ({ kmStart: +x.kmStart.toFixed(2), kmEnd: +x.kmEnd.toFixed(2), radiusM: x.radiusM }));
}

/** Shops form a market where at least 4 sit within 400 m of road. */
function shopClusters(shops: Hit[]): { kmStart: number; kmEnd: number; n: number; name: string }[] {
  const out: { kmStart: number; kmEnd: number; n: number; name: string }[] = [];
  let i = 0;
  while (i < shops.length) {
    let j = i;
    while (j + 1 < shops.length && shops[j + 1].km - shops[j].km <= 0.4) j++;
    if (j - i + 1 >= 4) out.push({ kmStart: shops[i].km, kmEnd: shops[j].km, n: j - i + 1, name: shops.slice(i, j + 1).find((s) => s.name)?.name ?? "" });
    i = j + 1;
  }
  return out;
}

const pad = (a: number, b: number, m = 0.15) => ({ kmStart: +Math.max(0, a - m).toFixed(2), kmEnd: +Math.min(KM_END, b + m).toFixed(2) });

async function main() {
  const dry = process.argv.includes("--dry");
  const hits = hitsFrom(await overpass());
  const zones: (Omit<SpeedZone, "source"> & { evidence: string })[] = [];
  const covered = (km: number) => zones.some((z) => z.kind === "market" && km >= z.kmStart && km <= z.kmEnd);
  for (const s of hits.filter((h) => h.kind === "school"))
    zones.push({ ...pad(s.km, s.km), kind: "school", name: s.name || `school at km ${s.km}`, kmh: 30, heavyKmh: 25, evidence: `OSM ${s.osm}, ${s.offM} m from road` });
  // A wholesale mandi (trolleys, handcarts, crowds on foot) gets a lower limit than a shop row.
  for (const m of hits.filter((h) => h.kind === "market")) {
    const mandi = /mandi/i.test(m.name);
    const z = { ...pad(m.km, m.km, 0.3), kind: "market" as const, name: m.name || `market at km ${m.km}`, kmh: mandi ? 30 : 40, heavyKmh: mandi ? 20 : 30, nightKmh: mandi ? 25 : 30, evidence: `OSM ${m.osm}, ${m.offM} m from road` };
    const prev = zones.find((x) => x.kind === "market" && z.kmStart <= x.kmEnd && z.kmEnd >= x.kmStart);
    if (prev) { prev.kmEnd = Math.max(prev.kmEnd, z.kmEnd); prev.name += ` and ${z.name}`; prev.evidence += `; ${z.evidence}`; }
    else zones.push(z);
  }
  for (const c of shopClusters(hits.filter((h) => h.kind === "shop")).filter((c) => !covered(c.kmStart) && !covered(c.kmEnd)))
    zones.push({ ...pad(c.kmStart, c.kmEnd), kind: "market", name: c.name ? `${c.name} shops` : `${c.n} shops at km ${c.kmStart}`, kmh: 40, heavyKmh: 30, nightKmh: 30, evidence: `OSM: ${c.n} shops within ${NEAR_M} m` });
  for (const b of bends(road))
    zones.push({ ...pad(b.kmStart, b.kmEnd, 0.1), kind: "curve", name: `bend at km ${b.kmStart.toFixed(1)} (radius ≈ ${b.radiusM} m)`, kmh: 40, heavyKmh: 30, evidence: `road geometry, radius ≈ ${b.radiusM} m` });
  zones.sort((a, b) => a.kmStart - b.kmStart);

  console.log(`${hits.length} OSM features within ${NEAR_M} m of the first ${KM_END} km`);
  for (const h of hits) console.log(`  km ${h.km.toFixed(2).padStart(5)}  ${h.kind.padEnd(6)} ${String(h.offM).padStart(3)} m  ${h.name || "(no name)"}  ${h.osm}`);
  console.log(`\n${zones.length} zones:`);
  for (const z of zones) console.log(`  km ${z.kmStart}–${z.kmEnd}  ${z.kind.padEnd(6)} ${z.kmh}${z.heavyKmh ? "/" + z.heavyKmh : ""}  ${z.name}  [${z.evidence}]`);
  if (dry) return;

  const body = zones.map((z) => `  // ${z.evidence}\n  ${JSON.stringify({ kmStart: z.kmStart, kmEnd: z.kmEnd, kind: z.kind, name: z.name, kmh: z.kmh, heavyKmh: z.heavyKmh, nightKmh: z.nightKmh, source: "osm" })},`).join("\n");
  const file = `// Generated by apps/server/scripts/osm-zones.ts on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand: rerun the script.
// Data © OpenStreetMap contributors, ODbL 1.0. Bends come from the OSM road line's own curvature.
import type { SpeedZone } from "./types.js";

export const RURAL_OSM_ZONES: SpeedZone[] = [
${body}
];
`;
  writeFileSync(here("../../../packages/brain/src/zones-rural.ts"), file);
  console.log("\nwrote packages/brain/src/zones-rural.ts");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
