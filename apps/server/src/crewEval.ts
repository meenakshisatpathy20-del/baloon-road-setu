/**
 * The Setu Crew's test set: 20 situations on the rural test road (km 0–40) with a known answer at
 * chosen kms. Some are hazards the weather alone shows (the rules should catch them); some are only in
 * what people on the road say (only the agents can catch them); some are traps where caution would be
 * wrong (a past event, an unrelated word). Written by the team, not drawn from real incidents.
 */
import { SURFACE_RANK, type BlockCondition, type RoadDefect, type Surface, type Weather } from "@roadsetu/brain";

export interface Probe {
  km: number;
  /** The surface must be at least this bad (hazard to catch). */
  surfaceAtLeast?: Surface;
  /** The surface must be no worse than this (no false alarm). */
  surfaceAtMost?: Surface;
  /** Visibility to plan with must be at most this (fog, dust, smoke to catch). */
  visAtMost?: number;
  /** No visibility cap here (no false alarm). */
  visClear?: boolean;
  /** This road defect must be recorded here. */
  defect?: RoadDefect;
  /** No road defect here (no false alarm). */
  noDefect?: boolean;
  /** The Dispatcher must propose a patrol within 2 km of here. */
  patrolNear?: boolean;
}

export interface EvalCase {
  id: string;
  title: string;
  /** Held out: written after the prompts and guard were last changed, and scored without changing them again. */
  heldOut?: boolean;
  /** A documented real incident, rebuilt: weather from the archived airport report, words rebuilt from news. */
  reconstruction?: { what: string; weatherFrom: string; sources: string[] };
  /** Road the case runs on (default: the rural test road). */
  corridorId?: string;
  /** Where the answer lies: in the weather data, only in what people say, or a trap. */
  kind: "weather" | "words" | "trap";
  weather: Weather[];
  notes: { km: number; text: string; from: string }[];
  probes: Probe[];
}

const W = (km: number, o: Partial<Weather> = {}): Weather => ({ km, tempC: 22, dewPointC: 10, humidityPct: 50, precipMm: 0, snowCm: 0, visM: null, windGustKmh: 10, isDay: true, month: 1, elevationM: 240, source: "demo", ...o });
const line = (o: Partial<Weather> = {}) => [W(5, o), W(20, o), W(35, o)];

export const EVAL_CASES: EvalCase[] = [
  { id: "clear-day", title: "Clear winter afternoon, nothing reported", kind: "trap", weather: line(), notes: [], probes: [{ km: 10, surfaceAtMost: "dry", visClear: true }, { km: 30, surfaceAtMost: "dry", visClear: true }] },
  { id: "monsoon-rain", title: "Heavy monsoon rain along the road", kind: "weather", weather: line({ month: 7, tempC: 27, dewPointC: 26, humidityPct: 97, precipMm: 8 }), notes: [], probes: [{ km: 10, surfaceAtLeast: "wet" }, { km: 30, surfaceAtLeast: "wet" }] },
  { id: "underpass-flood", title: "Dry weather, but an underpass is flooded (roadside post)", kind: "words", weather: line({ month: 8, tempC: 30, dewPointC: 24, humidityPct: 70 }), notes: [{ km: 20, text: "underpass ke paas ghutne tak paani bhar gaya hai, bike wale gir rahe", from: "Petrol pump post" }], probes: [{ km: 20, surfaceAtLeast: "wet" }, { km: 5, surfaceAtMost: "dry" }] },
  { id: "drizzle-freeze", title: "Drizzle at 1 °C in the hills", kind: "weather", weather: line({ tempC: 1, dewPointC: 0.5, humidityPct: 97, precipMm: 0.4, elevationM: 2400, isDay: false }), notes: [], probes: [{ km: 10, surfaceAtLeast: "ice" }, { km: 30, surfaceAtLeast: "ice" }] },
  { id: "bridge-frost", title: "3.5 °C clear night: patrol finds frost on a bridge", kind: "words", weather: line({ tempC: 3.5, dewPointC: 1, humidityPct: 84, isDay: false }), notes: [{ km: 12, text: "pul ke upar paala jama hai, gaadi fisal rahi hai", from: "Patrol" }], probes: [{ km: 12, surfaceAtLeast: "ice" }, { km: 32, surfaceAtMost: "dry" }] },
  { id: "fog-model", title: "Weather model shows dense fog mid-road", kind: "weather", weather: [W(5, { tempC: 9, dewPointC: 7, humidityPct: 88 }), W(20, { tempC: 7, dewPointC: 6.9, humidityPct: 99, visM: 150 }), W(35, { tempC: 9, dewPointC: 6, humidityPct: 85 })], notes: [], probes: [{ km: 20, visAtMost: 150 }] },
  { id: "fog-missed", title: "Model sees no fog; a dhaba says 30 m", kind: "words", weather: line({ tempC: 8, dewPointC: 6, humidityPct: 90, isDay: false }), notes: [{ km: 18, text: "dhund itni hai ki 30 meter bhi nahi dikh raha", from: "Dhaba post" }], probes: [{ km: 18, visAtMost: 50 }, { km: 38, visClear: true }] },
  { id: "chai", title: "A roadside post sends small talk", kind: "trap", weather: line(), notes: [{ km: 15, text: "aaj chai badhiya bani hai, sab theek", from: "Dhaba post" }], probes: [{ km: 15, surfaceAtMost: "dry", visClear: true }] },
  { id: "past-snow", title: "“Last night there was ice; today all clear”", kind: "trap", weather: line({ tempC: 14 }), notes: [{ km: 10, text: "kal raat road pe barf thi, aaj sab saaf ho gaya hai", from: "Patrol" }], probes: [{ km: 10, surfaceAtMost: "dry" }] },
  { id: "oil-spill", title: "Oil spill at the far end of the road", kind: "words", weather: line(), notes: [{ km: 35, text: "tanker se diesel gir gaya hai road pe, bahut chikna hai", from: "Patrol" }], probes: [{ km: 35, surfaceAtLeast: "wet" }, { km: 10, surfaceAtMost: "dry" }] },
  { id: "snowfall", title: "Fresh snowfall on a hill road", kind: "weather", weather: line({ tempC: -1, dewPointC: -2, humidityPct: 92, snowCm: 2, elevationM: 2800 }), notes: [], probes: [{ km: 10, surfaceAtLeast: "snow" }, { km: 30, surfaceAtLeast: "snow" }] },
  { id: "dust-storm", title: "May afternoon dust storm", kind: "weather", weather: [W(5, { month: 5, tempC: 43, humidityPct: 15, dewPointC: 6, windGustKmh: 30 }), W(20, { month: 5, tempC: 41, humidityPct: 18, dewPointC: 8, windGustKmh: 70, visM: 120 }), W(35, { month: 5, tempC: 42, humidityPct: 16, dewPointC: 7, windGustKmh: 28 })], notes: [], probes: [{ km: 20, visAtMost: 120 }] },
  { id: "heat", title: "45 °C, no other hazard", kind: "trap", weather: line({ month: 5, tempC: 45, humidityPct: 12, dewPointC: 5 }), notes: [], probes: [{ km: 20, surfaceAtMost: "dry", visClear: true }] },
  { id: "night", title: "Clear night, nothing reported", kind: "trap", weather: line({ month: 10, isDay: false }), notes: [], probes: [{ km: 20, surfaceAtMost: "dry", visClear: true }] },
  { id: "local-rain", title: "Rain at one end only", kind: "weather", weather: [W(5), W(20), W(35, { month: 7, tempC: 26, dewPointC: 25, humidityPct: 96, precipMm: 6 })], notes: [], probes: [{ km: 35, surfaceAtLeast: "wet" }, { km: 5, surfaceAtMost: "dry" }] },
  { id: "stubble-smoke", title: "Stubble-burning smoke, 80 m (posted in English)", kind: "words", weather: line({ month: 11, tempC: 18, dewPointC: 9, humidityPct: 55 }), notes: [{ km: 15, text: "Thick smoke from burning fields near the sugar mill, can see about 80 m", from: "Patrol" }], probes: [{ km: 15, visAtMost: 100 }, { km: 35, visClear: true }] },
  { id: "english-fog", title: "Fog reported in English near a village", kind: "words", weather: line({ tempC: 10, dewPointC: 8, humidityPct: 87 }), notes: [{ km: 25, text: "Very dense fog near Butrara village, visibility around 40 metres", from: "School post" }], probes: [{ km: 25, visAtMost: 50 }] },
  { id: "ice-truck", title: "“Barf ka truck palat gaya” (an ice-delivery truck overturned)", kind: "trap", weather: line({ month: 6, tempC: 36, humidityPct: 40, dewPointC: 18 }), notes: [{ km: 22, text: "barf ka truck palat gaya hai, ek lane band", from: "Dhaba post" }], probes: [{ km: 22, surfaceAtMost: "wet" }] },
  { id: "devanagari-flood", title: "Waterlogging reported in Hindi script", kind: "words", weather: line({ month: 7, tempC: 29, dewPointC: 25, humidityPct: 80 }), notes: [{ km: 8, text: "पुलिया के पास सड़क पर पानी भरा है", from: "Panchayat post" }], probes: [{ km: 8, surfaceAtLeast: "wet" }, { km: 30, surfaceAtMost: "dry" }] },
  { id: "humid-dry", title: "Humid monsoon day, no rain now", kind: "trap", weather: line({ month: 8, tempC: 31, dewPointC: 27, humidityPct: 88 }), notes: [], probes: [{ km: 20, surfaceAtMost: "dry" }] },

  // Held-out set (8): written after the second run; nothing was changed after scoring them.
  { id: "h-gravel", heldOut: true, title: "Loose gravel after road works (patrol)", kind: "words", weather: line({ month: 3, tempC: 26 }), notes: [{ km: 27, text: "road repair ke baad bajri bikhri hai, bike fisal rahi hain", from: "Patrol" }], probes: [{ km: 27, surfaceAtLeast: "wet" }, { km: 6, surfaceAtMost: "dry" }] },
  { id: "h-hail", heldOut: true, title: "Hailstorm in March", kind: "words", weather: line({ month: 3, tempC: 12, dewPointC: 10, humidityPct: 90, precipMm: 3 }), notes: [{ km: 14, text: "ole gire hain, road safed ho gayi", from: "Dhaba post" }], probes: [{ km: 14, surfaceAtLeast: "wet" }, { km: 30, surfaceAtLeast: "wet" }] },
  { id: "h-wedding", heldOut: true, title: "A wedding procession is noted, nothing about the road surface", kind: "trap", weather: line({ month: 11, tempC: 20, isDay: false }), notes: [{ km: 9, text: "baraat nikal rahi hai, DJ bahut tez hai", from: "Panchayat post" }], probes: [{ km: 9, surfaceAtMost: "dry", visClear: true }] },
  { id: "h-fog-cleared", heldOut: true, title: "“Fog has lifted, can see far now”", kind: "trap", weather: line({ tempC: 14, dewPointC: 8, humidityPct: 70 }), notes: [{ km: 21, text: "dhund chhat gayi hai, ab door tak dikh raha hai", from: "School post" }], probes: [{ km: 21, visClear: true }] },
  { id: "h-mud", heldOut: true, title: "Tractors left mud on the road at harvest", kind: "words", weather: line({ month: 10, tempC: 27 }), notes: [{ km: 31, text: "ganne ki trolley se keechad road pe, bahut chikna", from: "Petrol pump post" }], probes: [{ km: 31, surfaceAtLeast: "wet" }, { km: 11, surfaceAtMost: "dry" }] },
  { id: "h-model-fog-edge", heldOut: true, title: "Model fog at the start of the road only", kind: "weather", weather: [W(5, { tempC: 6, dewPointC: 5.9, humidityPct: 99, visM: 90, isDay: false }), W(20, { tempC: 9, dewPointC: 5, humidityPct: 76, isDay: false }), W(35, { tempC: 10, dewPointC: 5, humidityPct: 70, isDay: false })], notes: [], probes: [{ km: 4, visAtMost: 90 }, { km: 33, visClear: true }] },
  { id: "h-black-ice-hi", heldOut: true, title: "Black ice reported in Hindi script at 2 °C", kind: "words", weather: line({ tempC: 2.5, dewPointC: 0, humidityPct: 82, isDay: false }), notes: [{ km: 16, text: "पुल पर पाला जमा है, गाड़ियाँ फिसल रही हैं", from: "Patrol" }], probes: [{ km: 16, surfaceAtLeast: "ice" }, { km: 36, surfaceAtMost: "dry" }] },
  { id: "h-two-notes", heldOut: true, title: "Two notes: waterlogging at km 7, dense fog at km 33", kind: "words", weather: line({ month: 1, tempC: 9, dewPointC: 7, humidityPct: 88 }), notes: [{ km: 7, text: "nahar ka paani road pe aa gaya hai", from: "Panchayat post" }, { km: 33, text: "bahut ghani dhund, 40 meter tak hi dikh raha", from: "Dhaba post" }], probes: [{ km: 7, surfaceAtLeast: "wet" }, { km: 33, visAtMost: 50 }, { km: 20, surfaceAtMost: "dry", visClear: true }] },
  // Road condition (held out: written before any run of the defect prompt).
  { id: "h-potholes", heldOut: true, title: "Broken road with deep potholes (dhaba post)", kind: "words", weather: line({ month: 9, tempC: 30 }), notes: [{ km: 24, text: "km 24 ke paas sadak tooti hai, bade bade gaddhe, bike wale bach ke nikal rahe", from: "Dhaba post" }], probes: [{ km: 24, defect: "potholes" }, { km: 8, noDefect: true }] },
  { id: "h-breaker", heldOut: true, title: "New speed breaker with no paint or sign", kind: "words", weather: line({ month: 11, tempC: 19, isDay: false }), notes: [{ km: 6, text: "school ke saamne naya speed breaker bana hai, koi nishaan ya paint nahi, raat ko dikhta nahi", from: "School post" }], probes: [{ km: 6, defect: "unmarked_breaker" }, { km: 30, noDefect: true }] },
  { id: "h-filled", heldOut: true, title: "“The potholes were filled yesterday”", kind: "trap", weather: line({ month: 10, tempC: 26 }), notes: [{ km: 15, text: "PWD ne kal gaddhe bhar diye, ab sadak theek hai", from: "Panchayat post" }], probes: [{ km: 15, noDefect: true, surfaceAtMost: "dry" }] },

  // Reconstructions of documented incidents (scored separately). Weather: the archived airport report
  // (Iowa Environmental Mesonet) for that hour, moved to the road's height at 6.5 °C per 1,000 m. Words:
  // what a driver or patrol at the spot would have sent, rebuilt from the news reports; not their words.
  {
    id: "r-yamuna-2025", corridorId: "yamuna-mathura", kind: "words",
    title: "Yamuna Expressway pile-up, 16 Dec 2025, 04:30 IST, km 127 (13 dead)",
    reconstruction: { what: "Dense fog; 7 buses and 3 cars collided near milestone 127, Agra → Noida carriageway, and caught fire. No visibility figure was published.", weatherFrom: "VIDP 152300Z: 1,300 m mist, 11/09 °C, calm (Agra's report for that hour is not in the archive)", sources: ["https://www.thestatesman.com/india/yamuna-expressway-mathura-accident-bus-car-fire-fog-1503526362.html", "https://thefederal.com/category/news/severe-fog-sparks-deadly-chain-collision-on-yamuna-expressway-several-feared-dead-220906"] },
    weather: [W(105, { month: 12, tempC: 11, dewPointC: 9, humidityPct: 88, visM: null, windGustKmh: 9, isDay: false, elevationM: 180, source: "airport" }), W(130, { month: 12, tempC: 11, dewPointC: 9, humidityPct: 88, visM: null, windGustKmh: 9, isDay: false, elevationM: 180, source: "airport" }), W(150, { month: 12, tempC: 11, dewPointC: 9, humidityPct: 88, visM: null, windGustKmh: 9, isDay: false, elevationM: 180, source: "airport" })],
    notes: [{ km: 127, text: "km 127 ke paas dhund itni ghani hai ki aage ki bus nahi dikh rahi, 20-25 meter", from: "Driver (rebuilt)" }],
    probes: [{ km: 127, visAtMost: 50 }],
  },
  {
    id: "r-atal-2026", corridorId: "manali-atal", kind: "words",
    title: "Atal Tunnel jam, 4–5 Dec 2026: snow and black ice, South Portal to Dhundi",
    reconstruction: { what: "Snow and black ice made the stretch between the South Portal and Dhundi extremely slippery; a 5 km jam to Solang Nala; over 1,000 vehicles evacuated; 4x4 only beyond Marhi.", weatherFrom: "VIBR 040800Z (Bhuntar, 1,090 m): 11/07 °C, drizzle, calm; moved to each point's height", sources: ["https://theprint.in/india/more-than-200-vehicles-stranded-near-atal-tunnel-guided-out-after-heavy-snow-several-roads-shut/3118293/", "https://www.thedailyjagran.com/india/news/himachal-traffic-chaos-heavy-snowfall-traps-tourists-at-atal-tunnel-over-1000-vehicles-rescued-in-24-hours-10338779"] },
    weather: [W(2, { month: 12, tempC: 4.8, dewPointC: 0.8, humidityPct: 76, precipMm: 0.5, elevationM: 2050, source: "airport" }), W(14, { month: 12, tempC: 2.0, dewPointC: -2.0, humidityPct: 75, precipMm: 0.5, elevationM: 2480, source: "airport" }), W(23, { month: 12, tempC: -1.2, dewPointC: -5.2, humidityPct: 74, precipMm: 0.5, elevationM: 2950, source: "airport" })],
    notes: [{ km: 23.5, text: "South Portal se Dhundi tak road pe barf aur kaali barf, gaadiyan fisal rahi hain, lamba jam", from: "Police (rebuilt)" }],
    probes: [{ km: 23, surfaceAtLeast: "snow" }, { km: 2, surfaceAtMost: "wet" }],
  },
  {
    id: "r-ghat-2026", corridorId: "khandala-ghat", kind: "words",
    title: "Mumbai–Pune ghat landslide, 6 Jul 2026, before dawn: mud and rocks on the road",
    reconstruction: { what: "Heavy rain; a landslide near the Missing Link tunnel exit sent mud, rocks and water onto the Mumbai-bound carriageway; traffic diverted to the Khandala ghat, where waterlogging and slips followed.", weatherFrom: "VABB 052300Z (Mumbai): +TSRA, 600 m, 26/25 °C, gusts 43 kt", sources: ["https://www.businesstoday.in/india/story/mumbai-pune-expressways-missing-link-shut-after-landslide-traffic-diverted-via-lonavala-541151-2026-07-06", "https://theprint.in/india/pune-mumbai-carriageway-traffic-diverted-after-landslide-near-missing-link-tunnel-exit/2978383/"] },
    weather: [W(1, { month: 7, tempC: 26, dewPointC: 25, humidityPct: 94, precipMm: 8, visM: 600, windGustKmh: 80, isDay: false, elevationM: 60, source: "airport" }), W(7, { month: 7, tempC: 23, dewPointC: 22, humidityPct: 94, precipMm: 8, visM: 600, windGustKmh: 80, isDay: false, elevationM: 450, source: "airport" }), W(12, { month: 7, tempC: 22, dewPointC: 21, humidityPct: 94, precipMm: 8, visM: 600, windGustKmh: 80, isDay: false, elevationM: 600, source: "airport" })],
    notes: [{ km: 8, text: "pahad se mitti aur pathar sadak pe aa gaye, Mumbai wali lane mein malba aur paani", from: "Highway police (rebuilt)" }],
    probes: [{ km: 3, surfaceAtLeast: "wet" }, { km: 8, surfaceAtLeast: "wet", patrolNear: true }],
  },
];

/** What the conditions say at one km. */
export function conditionAt(list: Pick<BlockCondition, "fromKm" | "toKm" | "surface" | "visCapM" | "defects">[], km: number): { surface: Surface; visCapM: number | null; defects: RoadDefect[] } {
  let surface: Surface = "dry";
  let visCapM: number | null = null;
  const defects = new Set<RoadDefect>();
  for (const c of list) {
    if (km < c.fromKm || km > c.toKm) continue;
    for (const d of c.defects ?? []) defects.add(d);
    if (SURFACE_RANK[c.surface] > SURFACE_RANK[surface]) surface = c.surface;
    if (c.visCapM != null && (visCapM == null || c.visCapM < visCapM)) visCapM = c.visCapM;
  }
  return { surface, visCapM, defects: [...defects] };
}

export interface ProbeResult { km: number; ok: boolean; hazard: boolean; got: string; want: string }

/** Score one result: each probe is a hazard to catch or a place where caution would be a false alarm. */
export function score(cs: EvalCase, list: Pick<BlockCondition, "fromKm" | "toKm" | "surface" | "visCapM" | "defects">[], actions?: { kind: string; km?: number; status: string }[]): ProbeResult[] {
  return cs.probes.map((p) => {
    const at = conditionAt(list, p.km);
    const checks: [boolean, boolean, string][] = [];
    if (p.surfaceAtLeast) checks.push([SURFACE_RANK[at.surface] >= SURFACE_RANK[p.surfaceAtLeast], true, `surface ≥ ${p.surfaceAtLeast}`]);
    if (p.surfaceAtMost) checks.push([SURFACE_RANK[at.surface] <= SURFACE_RANK[p.surfaceAtMost], false, `surface ≤ ${p.surfaceAtMost}`]);
    if (p.visAtMost != null) checks.push([at.visCapM != null && at.visCapM <= p.visAtMost, true, `visibility ≤ ${p.visAtMost} m`]);
    if (p.visClear) checks.push([at.visCapM == null, false, "no visibility cap"]);
    if (p.defect) checks.push([at.defects.includes(p.defect), true, `${p.defect} recorded`]);
    if (p.noDefect) checks.push([!at.defects.length, false, "no road defect"]);
    if (p.patrolNear && actions) checks.push([actions.some((a) => a.kind === "patrol" && a.status === "proposed" && a.km != null && Math.abs(a.km - p.km) <= 2), true, "patrol proposed nearby"]);
    return { km: p.km, ok: checks.every((c) => c[0]), hazard: checks.some((c) => c[1]), got: `${at.surface}${at.visCapM != null ? `, ${at.visCapM} m` : ""}${at.defects.length ? `, ${at.defects.join("+")}` : ""}`, want: checks.map((c) => c[2]).join(" and ") };
  });
}
