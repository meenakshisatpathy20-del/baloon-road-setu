import { RURAL_OSM_ZONES } from "./zones-rural.js";
import type { SpeedZone, VehicleKind, Block, Corridor, Dir } from "./types.js";
import { SCHOOL_VEHICLE_KMH } from "./speed.js";

/** All blocks of a corridor, for both directions. Block index 0 starts at kmStart. */
export function buildBlocks(c: Corridor): Block[] {
  const n = Math.ceil((c.kmEnd - c.kmStart) / c.blockKm);
  const out: Block[] = [];
  for (const dir of ["up", "down"] as Dir[]) {
    for (let i = 0; i < n; i++) {
      const kmStart = c.kmStart + i * c.blockKm;
      out.push({ id: `${dir}-${i}`, dir, index: i, kmStart, kmEnd: Math.min(c.kmEnd, kmStart + c.blockKm) });
    }
  }
  return out;
}

export function blockIndexAt(c: Corridor, km: number): number {
  const n = Math.ceil((c.kmEnd - c.kmStart) / c.blockKm);
  return Math.min(n - 1, Math.max(0, Math.floor((km - c.kmStart) / c.blockKm)));
}

export function blockCount(c: Corridor): number {
  return Math.ceil((c.kmEnd - c.kmStart) / c.blockKm);
}

/** +1 when km grows in the direction of travel, −1 otherwise. */
export function sign(dir: Dir): 1 | -1 {
  return dir === "up" ? 1 : -1;
}

/**
 * Index of the block that is `n` blocks *behind* block i (upstream, where the traffic that
 * will reach block i is now). Returns null outside the corridor.
 */
export function upstreamIndex(c: Corridor, dir: Dir, i: number, n: number): number | null {
  const j = i - sign(dir) * n;
  return j >= 0 && j < blockCount(c) ? j : null;
}

/** Metres from position km (travelling in dir) to a point at hazardKm ahead. Negative if behind. */
export function distanceAheadM(dir: Dir, km: number, hazardKm: number): number {
  return (hazardKm - km) * sign(dir) * 1000;
}

/** The km at which a vehicle travelling in dir enters the block. */
export function blockEntryKm(b: { dir: Dir; kmStart: number; kmEnd: number }): number {
  return b.dir === "up" ? b.kmStart : b.kmEnd;
}

export function inStopZone(c: Corridor, km: number, radiusM = 300): boolean {
  return c.stopZonesKm.some((z) => Math.abs(z - km) * 1000 <= radiusM);
}

/**
 * Demo corridor: km 95–155 of the Yamuna Expressway (165.5 km, Greater Noida to Agra), from the
 * Mathura toll plaza (km stone 95) to past the Agra toll plaza (km stone 150), as listed by YEIDA.
 * Normal limits 100 km/h light and 80 km/h heavy. Fog-season limits 75 / 60: the YEIDA order of
 * 24 Nov 2026 cut the limit to 75 km/h from 25 Nov 2026 to 15 Feb 2027 (it was 15 Dec – 15 Feb in 2025–26).
 */
export const YAMUNA_MATHURA: Corridor = {
  id: "yamuna-mathura",
  name: "Yamuna Expressway · km 95–155 (Mathura toll to Agra toll)",
  kmStart: 95,
  kmEnd: 155,
  blockKm: 1,
  postedKmh: { car: 100, two_wheeler: 60, truck: 80, bus: 80, tractor: 25, school_van: 40 },
  season: { label: "Fog-season limit (25 Nov – 15 Feb)", from: "11-25", to: "02-15", postedKmh: { car: 75, two_wheeler: 60, truck: 60, bus: 60, tractor: 25, school_van: 40 } },
  layout: "divided",
  stopZonesKm: [95, 150],
  stopZoneNames: ["Mathura toll plaza", "Agra toll plaza"],
  // The 16 Dec 2025 crash was on the Agra → Noida carriageway: the demo drives that way.
  demoStartKm: 131.4,
  demoDir: "down",
  dirNames: { up: "Agra", down: "Noida" },
  shortName: "Yamuna Expwy",
};

/**
 * Rural corridor: the first 20 km of the Shamli → Muzaffarnagar highway, a two-way road
 * through the sugar belt. Road line and km are real (OpenStreetMap, km 0 at Shamli); OSM maps
 * no school or market on it, so the zones below are examples the road authority would replace.
 */
export const RURAL_SUGAR_BELT: Corridor = {
  id: "rural-sugar-belt",
  name: "Rural road · Shamli → Muzaffarnagar highway, 40 km (real road)",
  kmStart: 0,
  kmEnd: 40,
  blockKm: 1,
  postedKmh: { car: 60, two_wheeler: 50, truck: 50, bus: 50, tractor: 25, school_van: 40 },
  layout: "two_way",
  stopZonesKm: [],
  // Real zones come from OpenStreetMap (apps/server/scripts/osm-zones.ts → zones-rural.ts): the aloo and
  // daal mandis at km 39.1–39.8 and two bends whose radius on the OSM line is under 230 m. OpenStreetMap maps
  // no school or market on the first 20 km, so two examples sit at real villages (Banat, Butrara), marked
  // "example" in every screen; the road authority enters the real ones once.
  zones: [
    { kmStart: 3.2, kmEnd: 4.0, kind: "school", name: "school near Banat", kmh: 30, heavyKmh: 25, source: "example" },
    { kmStart: 9.6, kmEnd: 10.8, kind: "market", name: "Butrara market", kmh: 40, heavyKmh: 30, nightKmh: 30, source: "example" },
    ...RURAL_OSM_ZONES,
  ],
  demoStartKm: 6.5,
  dirNames: { up: "Muzaffarnagar", down: "Shamli" },
  shortName: "Shamli-Muzaffarnagar",
};

/**
 * Hill road: Manali → Atal Tunnel South Portal (Leh–Manali highway), about 25 km and 2,050 → 3,060 m.
 * Snow, black ice in shade and on bridges, and sudden whiteouts are the hazards (December 2026: over
 * 1,000 vehicles evacuated near the tunnel after black ice). Place coordinates are from OpenStreetMap;
 * the km values are road distances rounded from the map and the posted limits are assumed (the Himachal
 * order to be entered by the road authority). The zones are examples at real places.
 */
export const MANALI_ATAL: Corridor = {
  id: "manali-atal",
  name: "Hill road · Manali → Atal Tunnel (Leh–Manali highway), 25 km",
  kmStart: 0,
  kmEnd: 25,
  blockKm: 1,
  postedKmh: { car: 50, two_wheeler: 40, truck: 40, bus: 40, tractor: 25, school_van: 40 },
  layout: "two_way",
  stopZonesKm: [],
  zones: [
    { kmStart: 9.5, kmEnd: 10.5, kind: "village", name: "Palchan village", kmh: 30, heavyKmh: 25, source: "example" },
    { kmStart: 13.5, kmEnd: 14.5, kind: "market", name: "Solang turn, tourist stalls", kmh: 30, heavyKmh: 20, source: "example" },
    { kmStart: 17, kmEnd: 21, kind: "curve", name: "Hairpin bends before Dhundi", kmh: 25, heavyKmh: 20, source: "example" },
  ],
  waypoints: [
    { km: 0, name: "Manali", lat: 32.2455, lon: 77.1873, elevationM: 2050 },
    { km: 10, name: "Palchan", lat: 32.3, lon: 77.181, elevationM: 2400 },
    { km: 14, name: "Solang", lat: 32.3161, lon: 77.1566, elevationM: 2480 },
    { km: 22, name: "Dhundi", lat: 32.3555, lon: 77.1265, elevationM: 2900 },
    { km: 25, name: "Atal Tunnel South Portal", lat: 32.3635, lon: 77.1331, elevationM: 3060 },
  ],
  hill: true,
  terrain: "hill",
  demoStartKm: 6,
  dirNames: { up: "Atal Tunnel", down: "Manali" },
  shortName: "Manali–Atal",
};

/**
 * Ghat road: the old Mumbai–Pune highway (NH48) up the Bhor ghat, Khopoli → Khandala → Lonavala,
 * about 14 km and 60 → 620 m. Monsoon cloudbursts (over 100 mm in a day), dense mist at the top,
 * rockfall and waterlogging. Place coordinates from OpenStreetMap; km rounded from the map; posted
 * limits assumed (the authority enters its own); zones are examples at real places.
 */
export const KHANDALA_GHAT: Corridor = {
  id: "khandala-ghat",
  name: "Ghat road · Khopoli → Lonavala (old Mumbai–Pune highway), 14 km",
  kmStart: 0,
  kmEnd: 14,
  blockKm: 1,
  postedKmh: { car: 60, two_wheeler: 50, truck: 40, bus: 40, tractor: 25, school_van: 40 },
  layout: "divided",
  stopZonesKm: [],
  zones: [
    { kmStart: 3, kmEnd: 9, kind: "curve", name: "Bhor ghat bends", kmh: 40, heavyKmh: 30, source: "example" },
    { kmStart: 10, kmEnd: 11, kind: "market", name: "Khandala market", kmh: 30, heavyKmh: 25, source: "example" },
  ],
  waypoints: [
    { km: 0, name: "Khopoli", lat: 18.7877, lon: 73.3438, elevationM: 60 },
    { km: 9, name: "Khandala", lat: 18.7548, lon: 73.3767, elevationM: 550 },
    { km: 14, name: "Lonavala", lat: 18.7504, lon: 73.4069, elevationM: 620 },
  ],
  terrain: "ghat",
  demoStartKm: 1,
  dirNames: { up: "Lonavala", down: "Khopoli" },
  shortName: "Khandala ghat",
};

/**
 * Desert road: Jaisalmer → Chandhan on NH11, about 55 km of straight two-way road. Dust storms that cut
 * visibility to near zero in seconds (April–June), 45 °C heat (tyre bursts, fatigue on long straights),
 * camels and sheep on the road at dusk. Coordinates from OpenStreetMap; km rounded; limits assumed.
 */
export const JAISALMER_DESERT: Corridor = {
  id: "jaisalmer-desert",
  name: "Desert road · Jaisalmer → Chandhan (NH11), 55 km",
  kmStart: 0,
  kmEnd: 55,
  blockKm: 1,
  postedKmh: { car: 80, two_wheeler: 60, truck: 60, bus: 60, tractor: 25, school_van: 40 },
  layout: "two_way",
  stopZonesKm: [],
  zones: [
    { kmStart: 0, kmEnd: 2, kind: "market", name: "Jaisalmer town edge", kmh: 40, heavyKmh: 30, source: "example" },
    { kmStart: 53, kmEnd: 55, kind: "village", name: "Chandhan village", kmh: 40, heavyKmh: 30, nightKmh: 30, source: "example" },
  ],
  waypoints: [
    { km: 0, name: "Jaisalmer", lat: 27.0264, lon: 70.7775, elevationM: 225 },
    { km: 55, name: "Chandhan", lat: 26.994, lon: 71.3086, elevationM: 230 },
  ],
  terrain: "desert",
  demoStartKm: 20,
  dirNames: { up: "Chandhan", down: "Jaisalmer" },
  shortName: "Jaisalmer NH11",
};

export const CORRIDORS: Record<string, Corridor> = {
  [YAMUNA_MATHURA.id]: YAMUNA_MATHURA,
  [RURAL_SUGAR_BELT.id]: RURAL_SUGAR_BELT,
  [MANALI_ATAL.id]: MANALI_ATAL,
  [KHANDALA_GHAT.id]: KHANDALA_GHAT,
  [JAISALMER_DESERT.id]: JAISALMER_DESERT,
};

export type Terrain = NonNullable<Corridor["terrain"]>;
export const terrainOf = (c: Corridor): Terrain => c.terrain ?? (c.hill ? "hill" : "plains");

/** India-time month-day "MM-DD" for an epoch ms. */
function istMonthDay(now: number): string {
  const d = new Date(now + 5.5 * 3600_000);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** True when the seasonal limits apply (the window may wrap the new year). */
export function inSeason(c: Corridor, now: number): boolean {
  if (!c.season) return false;
  const md = istMonthDay(now);
  const { from, to } = c.season;
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** The posted limits in force at this moment. */
export function postedNow(c: Corridor, now: number): Record<VehicleKind, number> {
  const p = inSeason(c, now) ? c.season!.postedKmh : c.postedKmh;
  // A school vehicle is never above its governed speed, whatever the road's own limit.
  return { ...p, school_van: Math.min(p.school_van ?? SCHOOL_VEHICLE_KMH, SCHOOL_VEHICLE_KMH) };
}

/** Announce a speed zone this far before it starts. */
export const ZONE_WARN_M = 500;

function istHour(now: number): number {
  return new Date(now + 5.5 * 3600_000).getUTCHours();
}

/**
 * School hours (India time, Monday to Saturday): when children walk to the gate and vans stop at it.
 * Defaults the district replaces with each school's real timings (fog orders often move them to 10:00–15:00).
 */
export const SCHOOL_HOURS: [number, number][] = [[7, 9], [13, 15]];
/** Every vehicle, in a school zone during school hours (the school-zone limit in UP's draft context-based speed policy). */
export const SCHOOL_HOURS_KMH = 25;

export function schoolHours(now: number, hours: [number, number][] = SCHOOL_HOURS): boolean {
  const d = new Date(now + 5.5 * 3600_000);
  if (d.getUTCDay() === 0) return false;
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return hours.some(([a, b]) => h >= a && h < b);
}

/** The zone limit for one vehicle kind at this moment (night limits apply 18:00–06:00 IST; school zones drop in school hours). */
export function zoneKmh(z: SpeedZone, kind: VehicleKind, now: number): number {
  const heavy = kind === "truck" || kind === "bus" || kind === "tractor" || kind === "school_van";
  const h = istHour(now);
  const night = h >= 18 || h < 6;
  const school = z.kind === "school" && schoolHours(now) ? SCHOOL_HOURS_KMH : z.kmh;
  return Math.min(z.kmh, school, heavy ? z.heavyKmh ?? z.kmh : z.kmh, night ? z.nightKmh ?? z.kmh : z.kmh);
}

/** The zone the vehicle is in, or the next one within ZONE_WARN_M ahead in its direction. */
export function zoneNear(c: Corridor, km: number, dir: Dir, kind: VehicleKind, now: number): { zone: SpeedZone; distanceM: number; kmh: number } | null {
  let best: { zone: SpeedZone; distanceM: number; kmh: number } | null = null;
  for (const z of c.zones ?? []) {
    const inside = km >= z.kmStart && km <= z.kmEnd;
    const d = inside ? 0 : distanceAheadM(dir, km, dir === "up" ? z.kmStart : z.kmEnd);
    if (!inside && (d <= 0 || d > ZONE_WARN_M)) continue;
    const kmh = zoneKmh(z, kind, now);
    if (!best || d < best.distanceM) best = { zone: z, distanceM: d, kmh };
  }
  return best;
}
