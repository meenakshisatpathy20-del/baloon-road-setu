/**
 * The Setu Crew: four AI agents, each with one job, that read the road in every season. A language
 * model (Azure OpenAI GPT-4.1-mini, with the local model as backup) reasons and calls tools; code
 * decides what is allowed; a person approves anything public.
 *
 *   1. Conditions  reads weather along the road, road notes and reports, and the fog forecaster, and
 *                  proposes conditions for stretches of road (surface: wet, snow, ice; visibility cap).
 *   2. Verifier    a second model reviews the proposal against the same facts and may only remove
 *                  items. Then the guard (code, not a model) checks every item: inside the road, at
 *                  least as cautious as the rules, every number in its reason found in the facts.
 *   3. Dispatcher  sees the new signals and proposes actions (patrol, public alert, school notice,
 *                  ask roadside posts) for the officer to approve. It cannot act alone.
 *   4. Messenger   drafts the driver message in Hindi and English. Every number must be one the
 *                  engine computed and the Hindi must be in Devanagari, or the template is used.
 *                  Punjabi and Bengali stay as reviewed templates.
 *
 * The speed itself always comes from packages/brain (stopping-distance physics, IMD bands, official
 * caps). An agent can only make the road slower, never faster. Every step is recorded in a trace.
 */
import { CORRIDORS, DEFECTS, rulesConditions, SEASONS, type RoadDefect, SURFACE_RANK, type BlockCondition, type BlockSignal, type Corridor, type SeasonId, type Surface, type Weather } from "@roadsetu/brain";
import { chat, llmConfig, type ChatMessage, type ToolSpec } from "./llm.js";
import { FOG_MODEL } from "./fogModel.js";
import { fetchMetars } from "./agents.js";
import type { World } from "./world.js";

export type AgentName = "Conditions" | "Verifier" | "Dispatcher" | "Messenger";

export interface TraceStep {
  agent: AgentName | "Guard" | "Engine";
  /** What happened, in one line, for the officer. */
  text: string;
  /** Tool the agent called, if any. */
  tool?: string;
  ms?: number;
  by?: "model" | "rules" | "code";
  ok?: boolean;
}

export interface CrewProposal {
  fromKm: number;
  toKm: number;
  surface: Surface;
  /** Road condition: potholes, unpaved, unmarked speed breaker, unlit. */
  defects?: RoadDefect[];
  visCapM: number | null;
  season: SeasonId;
  reason: string;
  confidence: number;
}

export interface CrewRun {
  id: string;
  at: number;
  corridorId: string;
  demo: string | null;
  /** Where the weather came from. */
  weatherSource: Weather["source"] | null;
  /** Which model answered, or "rules" when none did. */
  model: string;
  trace: TraceStep[];
  rules: CrewProposal[];
  proposed: CrewProposal[];
  removedByVerifier: { item: CrewProposal; why: string }[];
  blockedByGuard: { item: CrewProposal; why: string }[];
  /** Items the guard moved onto their evidence (an agent named the right hazard at the wrong place). */
  reanchored: { from: { fromKm: number; toKm: number }; to: { fromKm: number; toKm: number }; km: number }[];
  applied: BlockCondition[];
  actions: { kind: string; km?: number; text: string; status: "proposed" | "blocked"; why?: string }[];
  message: { hi: string; en: string; pa: string; bn: string; by: "model" | "rules"; rejected?: string } | null;
  ms: number;
  agentMs: Partial<Record<AgentName, number>>;
}

// ---------- Weather along the road ----------

/** Live weather at points along the road (Open-Meteo, no key), cached 30 minutes per corridor. */
const weatherCache = new Map<string, { at: number; points: Weather[] }>();

export async function liveWeather(c: Corridor, at: (km: number) => [number, number] | null): Promise<Weather[]> {
  const hit = weatherCache.get(c.id);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.points;
  try {
    return await openMeteo(c, at);
  } catch (e) {
    // Open-Meteo down or over its free limit: the nearest airport's report (aviationweather.gov) stands in.
    const metars = await fetchMetars();
    if (!metars.length) throw e;
    const m = metars[0];
    const raw = m.raw;
    const month = new Date(Date.now() + 5.5 * 3600_000).getUTCMonth() + 1;
    const hour = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
    const t = m.tempC ?? 15, d = m.dewC ?? 10;
    const rh = Math.round(100 * Math.exp((17.625 * d) / (243.04 + d) - (17.625 * t) / (243.04 + t)));
    const mid = Math.round((c.kmStart + c.kmEnd) / 2);
    const points: Weather[] = [{ km: mid, tempC: t, dewPointC: d, humidityPct: rh, precipMm: /\b[-+]?(RA|DZ|TSRA|SHRA)\b/.test(raw) ? 1 : 0, snowCm: /\b[-+]?SN\b/.test(raw) ? 0.5 : 0, visM: m.visM != null && m.visM < 5000 ? m.visM : null, windGustKmh: Math.round((m.windKt ?? 0) * 1.85), isDay: hour >= 7 && hour < 18, month, elevationM: elevationAt(c, mid), source: "airport" }];
    weatherCache.set(c.id, { at: Date.now(), points });
    return points;
  }
}

async function openMeteo(c: Corridor, at: (km: number) => [number, number] | null): Promise<Weather[]> {
  const n = 5;
  const kms = Array.from({ length: n }, (_, i) => Math.round(c.kmStart + ((c.kmEnd - c.kmStart) * (i + 0.5)) / n));
  const pts = kms.map((km) => ({ km, p: at(km) })).filter((x): x is { km: number; p: [number, number] } => !!x.p);
  if (!pts.length) return [];
  const q = new URLSearchParams({
    latitude: pts.map((x) => x.p[1].toFixed(4)).join(","),
    longitude: pts.map((x) => x.p[0].toFixed(4)).join(","),
    current: "temperature_2m,dew_point_2m,relative_humidity_2m,precipitation,snowfall,visibility,wind_gusts_10m,is_day",
    timezone: "Asia/Kolkata",
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}&elevation=nan`, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "RoadSetu-prototype/0.1" } });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const raw = (await r.json()) as unknown;
  const list = (Array.isArray(raw) ? raw : [raw]) as { elevation?: number; current?: Record<string, number> }[];
  const month = new Date(Date.now() + 5.5 * 3600_000).getUTCMonth() + 1;
  const points: Weather[] = list.map((d, i) => {
    const cur = d.current ?? {};
    return {
      km: pts[i]?.km ?? kms[i],
      tempC: cur.temperature_2m ?? 20,
      dewPointC: cur.dew_point_2m ?? 10,
      humidityPct: cur.relative_humidity_2m ?? 50,
      precipMm: cur.precipitation ?? 0,
      snowCm: cur.snowfall ?? 0,
      visM: cur.visibility ?? null,
      windGustKmh: cur.wind_gusts_10m ?? 0,
      isDay: cur.is_day === 1,
      month,
      elevationM: d.elevation ?? 200,
      source: "open-meteo" as const,
    };
  });
  weatherCache.set(c.id, { at: Date.now(), points });
  return points;
}

// ---------- Demo seasons (labelled "demo" everywhere they show) ----------

export interface DemoSeason {
  id: string;
  /** The kinds of road this season makes sense on (all, if absent). */
  only?: ("plains" | "hill" | "ghat" | "desert")[];
  label: string;
  season: SeasonId;
  /** Weather points, as km offsets from the corridor start. */
  weather: (c: Corridor) => Weather[];
  /** Free-text notes a roadside post or patrol might send, as km offsets. */
  notes: (c: Corridor) => { km: number; text: string; from: string }[];
}

/** Height at a km: from the road's waypoints (hill roads), else plains. */
export function elevationAt(c: Corridor, km: number): number {
  const w = c.waypoints;
  if (!w?.length) return 220;
  const i = w.findIndex((p) => p.km >= km);
  if (i <= 0) return w[Math.max(0, i)].elevationM;
  const a = w[i - 1], b = w[i];
  return Math.round(a.elevationM + ((b.elevationM - a.elevationM) * (km - a.km)) / (b.km - a.km || 1));
}

/** A point on the road from its waypoints (when no road line is loaded). */
export function waypointAt(c: Corridor, km: number): [number, number] | null {
  const w = c.waypoints;
  if (!w?.length) return null;
  const i = Math.max(1, w.findIndex((p) => p.km >= km));
  const a = w[Math.min(i, w.length - 1) - 1], b = w[Math.min(i, w.length - 1)];
  const t = Math.max(0, Math.min(1, (km - a.km) / (b.km - a.km || 1)));
  return [a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t];
}

const w0 = (c: Corridor, off: number, o: Partial<Weather>): Weather => {
  const km = c.kmStart + off;
  // On a hill road, temperature falls about 6.5 °C per 1,000 m above the first point.
  const lapse = c.hill ? ((elevationAt(c, km) - elevationAt(c, c.kmStart)) * 6.5) / 1000 : 0;
  const base = { km, tempC: 18, dewPointC: 8, humidityPct: 50, precipMm: 0, snowCm: 0, visM: null, windGustKmh: 10, isDay: true, month: 1, elevationM: elevationAt(c, km), source: "demo" as const, ...o };
  return { ...base, tempC: Math.round((base.tempC - lapse) * 10) / 10, dewPointC: Math.round((base.dewPointC - lapse) * 10) / 10 };
};
const span = (c: Corridor) => c.kmEnd - c.kmStart;

export const DEMO_SEASONS: DemoSeason[] = [
  {
    id: "winter_fog",
    label: "Winter dawn: a fog bank on part of the road",
    season: "winter_fog",
    weather: (c) => [w0(c, span(c) * 0.15, { tempC: 9, dewPointC: 7, humidityPct: 88, isDay: false }), w0(c, span(c) * 0.45, { tempC: 7, dewPointC: 6.8, humidityPct: 99, visM: 150, isDay: false }), w0(c, span(c) * 0.75, { tempC: 8, dewPointC: 6, humidityPct: 92, visM: 700, isDay: false })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.5, text: "dhund bahut ghani hai, 40 meter bhi nahi dikh raha", from: "Dhaba post" }],
  },
  {
    id: "cold_ice",
    label: "Cold wave: frost after drizzle (black ice in shade)",
    season: "black_ice",
    weather: (c) => [w0(c, span(c) * 0.2, { tempC: 3, dewPointC: 1, humidityPct: 85, isDay: false }), w0(c, span(c) * 0.55, { tempC: 1, dewPointC: 0.5, humidityPct: 97, precipMm: 0.2, isDay: false }), w0(c, span(c) * 0.85, { tempC: 2.5, dewPointC: 0, humidityPct: 82, isDay: false })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.3, text: "pul ke upar road chikni hai, bike fisli", from: "Patrol" }],
  },
  {
    id: "hill_snow",
    only: ["hill"],
    label: "Hill road: fresh snow near the tunnel, black ice lower down",
    season: "snow",
    weather: (c) => [w0(c, span(c) * 0.1, { tempC: 3, dewPointC: 1, humidityPct: 80, isDay: true }), w0(c, span(c) * 0.5, { tempC: 3, dewPointC: 2.5, humidityPct: 96, precipMm: 0.3 }), w0(c, span(c) * 0.9, { tempC: 2, dewPointC: 1.5, humidityPct: 98, snowCm: 2.5, visM: 300 })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.56, text: "Palchan pul ke aage chhaon wale mod pe paala, gaadi fisli", from: "Patrol" }],
  },
  {
    id: "ghat_monsoon",
    only: ["ghat"],
    label: "Ghat monsoon: cloudburst, mist at the top, rocks on the road",
    season: "monsoon",
    weather: (c) => [w0(c, span(c) * 0.15, { month: 7, tempC: 26, dewPointC: 25, humidityPct: 96, precipMm: 22 }), w0(c, span(c) * 0.55, { month: 7, tempC: 23, dewPointC: 22.8, humidityPct: 99, precipMm: 35, visM: 120 }), w0(c, span(c) * 0.9, { month: 7, tempC: 22, dewPointC: 21.9, humidityPct: 99, precipMm: 18, visM: 60 })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.45, text: "Amrutanjan pul ke paas pahad se pathar gire hain, ek lane mein malba", from: "Highway police" }],
  },
  {
    id: "monsoon",
    label: "Monsoon: heavy rain and a waterlogged stretch",
    season: "monsoon",
    weather: (c) => [w0(c, span(c) * 0.2, { month: 7, tempC: 28, dewPointC: 26, humidityPct: 94, precipMm: 1 }), w0(c, span(c) * 0.5, { month: 7, tempC: 27, dewPointC: 26, humidityPct: 98, precipMm: 18, visM: 900 }), w0(c, span(c) * 0.8, { month: 7, tempC: 29, dewPointC: 25, humidityPct: 90, precipMm: 0 })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.62, text: "underpass ke paas ghutne tak paani bhara hai", from: "Petrol pump post" }],
  },
  {
    id: "dust",
    only: ["plains", "desert"],
    label: "Summer afternoon: dust storm and 44 °C",
    season: "dust_storm",
    weather: (c) => [w0(c, span(c) * 0.25, { month: 5, tempC: 44, dewPointC: 5, humidityPct: 12, windGustKmh: 35 }), w0(c, span(c) * 0.6, { month: 5, tempC: 41, dewPointC: 8, humidityPct: 20, windGustKmh: 65, visM: 120 }), w0(c, span(c) * 0.85, { month: 5, tempC: 43, dewPointC: 6, humidityPct: 15, windGustKmh: 30 })],
    notes: (c) => [],
  },
  {
    id: "night",
    label: "Clear night: unlit tractors and harvest traffic",
    season: "night",
    weather: (c) => [w0(c, span(c) * 0.3, { month: 10, tempC: 22, dewPointC: 14, humidityPct: 60, isDay: false }), w0(c, span(c) * 0.7, { month: 10, tempC: 21, dewPointC: 14, humidityPct: 62, isDay: false })],
    notes: (c) => [{ km: c.kmStart + span(c) * 0.4, text: "ganne ki trolley bina light ke chal rahi hain", from: "Dhaba post" }],
  },
];

// ---------- Rules baseline ----------

/** Each weather point covers the road half-way to its neighbours. */
export function rulesBaseline(c: Corridor, weather: Weather[]): CrewProposal[] {
  const pts = [...weather].sort((a, b) => a.km - b.km);
  return pts.map((w, i) => {
    const from = i === 0 ? c.kmStart : (pts[i - 1].km + w.km) / 2;
    const to = i === pts.length - 1 ? c.kmEnd : (w.km + pts[i + 1].km) / 2;
    const r = rulesConditions(w);
    return { fromKm: Math.round(from * 10) / 10, toKm: Math.round(to * 10) / 10, surface: r.surface, visCapM: r.visM, season: r.season, reason: r.reasons.join("; "), confidence: r.confidence };
  });
}

/** The rules' call at one km (the guard compares each agent item with this). */
function rulesAt(rules: CrewProposal[], km: number): CrewProposal | null {
  return rules.find((r) => km >= r.fromKm && km <= r.toKm) ?? null;
}

// ---------- The guard (code) ----------

/** Numbers a reason may carry: those in the facts. */
export function factNumbers(facts: unknown): number[] {
  const out = new Set<number>();
  JSON.stringify(facts).replace(/-?\d+(?:\.\d+)?/g, (m) => (out.add(Math.abs(Number(m))), m));
  return [...out];
}

export function guardCheck(c: Corridor, item: CrewProposal, rules: CrewProposal[], allowedNumbers: number[]): string | null {
  const lo = Math.min(c.kmStart, c.kmEnd), hi = Math.max(c.kmStart, c.kmEnd);
  if (!(item.fromKm >= lo - 0.01 && item.toKm <= hi + 0.01 && item.fromKm < item.toKm)) return `km ${item.fromKm}–${item.toKm} is not inside the road (${lo}–${hi})`;
  const hazard = item.surface !== "dry" || item.visCapM != null || !!item.defects?.length;
  if (hazard && item.toKm - item.fromKm > Math.max(30, (hi - lo) * 0.6)) return "stretch too long for one condition";
  if (!(item.surface in SURFACE_RANK)) return `unknown surface "${item.surface}"`;
  if (item.visCapM != null && !(item.visCapM >= 10 && item.visCapM <= 1000)) return `visibility cap ${item.visCapM} m is outside 10–1000 m`;
  // Never less cautious than the rules anywhere on the stretch.
  // Sample inside the stretch (a shared end km belongs to both neighbours).
  const len = item.toKm - item.fromKm;
  for (const km of [item.fromKm + Math.min(0.05, len / 4), item.fromKm + len / 2, item.toKm - Math.min(0.05, len / 4)]) {
    const r = rulesAt(rules, km);
    if (!r) continue;
    if (SURFACE_RANK[item.surface] < SURFACE_RANK[r.surface]) return `less cautious than the rules at km ${km.toFixed(1)}: ${item.surface} where the rules say ${r.surface}`;
    if (r.visCapM != null && (item.visCapM == null || item.visCapM > r.visCapM)) return `less cautious than the rules at km ${km.toFixed(1)}: visibility ${item.visCapM ?? "clear"} where the rules say ${r.visCapM} m`;
  }
  // Every number in the reason must come from the facts (no invented 3 °C or 40 m), or be the item's own
  // stretch and caps ("km 14–16", "80 m"), which the checks above have already tested.
  const own = [item.fromKm, item.toKm, ...(item.visCapM != null ? [item.visCapM] : [])];
  for (const m of item.reason.matchAll(/\d+(?:\.\d+)?/g)) {
    const n = Number(m[0]);
    if (![...allowedNumbers, ...own].some((a) => Math.abs(a - n) <= Math.max(0.6, a * 0.02))) return `reason names ${m[0]}, which is not in the facts`;
  }
  if (item.reason.trim().length < 8) return "no reason given";
  return null;
}

/** Do the rules (the weather) already back this much caution in the middle of the stretch? */
function rulesSupports(item: CrewProposal, rules: CrewProposal[]): boolean {
  const r = rulesAt(rules, (item.fromKm + item.toKm) / 2);
  return !!r && (r.surface !== "dry" || r.visCapM != null) && !addsCaution(item, rules);
}

/** Is the item more cautious than the rules somewhere (so it adds information)? */
function addsCaution(item: CrewProposal, rules: CrewProposal[]): boolean {
  const r = rulesAt(rules, (item.fromKm + item.toKm) / 2);
  if (!r) return true;
  return SURFACE_RANK[item.surface] > SURFACE_RANK[r.surface] || (item.visCapM != null && (r.visCapM == null || item.visCapM < r.visCapM)) || !!item.defects?.length;
}

// ---------- Tools ----------

const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolSpec => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
});

const PROPOSAL_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      fromKm: { type: "number" },
      toKm: { type: "number" },
      surface: { type: "string", enum: ["dry", "wet", "snow", "ice"] },
      visCapM: { type: ["number", "null"], description: "Visibility to plan with, metres (null = clear air)" },
      season: { type: "string", enum: Object.keys(SEASONS) },
      defects: { type: "array", items: { type: "string", enum: DEFECTS }, description: "Road condition from notes: potholes, unpaved (kachchi, gravel), unmarked_breaker, unlit. Empty if none." },
      reason: { type: "string", description: "One short sentence about the evidence for this stretch only; every number must come from a tool result" },
      confidence: { type: "number" },
    },
    required: ["fromKm", "toKm", "surface", "visCapM", "season", "defects", "reason", "confidence"],
    additionalProperties: false,
  },
};

const CONDITIONS_TOOLS: ToolSpec[] = [
  tool("get_weather", "Weather at points along the road: temperature, dew point, humidity, rain and snow in the last hour, model visibility, gusts, day or night, elevation."),
  tool("get_road_notes", "Free-text notes from roadside posts, patrol and drivers in the last 2 hours (Hinglish), with km."),
  tool("get_reports", "Structured reports in the last 30 minutes: visibility readings, stopped vehicles, with source and trust."),
  tool("get_fog_forecast", "The machine-learning fog-onset forecaster on airport weather (probability of dense fog in the next 3 hours)."),
  tool("get_rules_baseline", "What the fixed rules conclude from the weather alone, per stretch. Your proposal may never be less cautious than this."),
  tool("submit_conditions", "Submit the final conditions for the road. Include every stretch that needs one (copy the rules' stretches you agree with).", { conditions: PROPOSAL_SCHEMA, summary: { type: "string" } }, ["conditions", "summary"]),
];

const DISPATCH_TOOLS: ToolSpec[] = [
  tool("propose_patrol", "Ask the officer to send a patrol to a km.", { km: { type: "number" }, reason: { type: "string" } }, ["km", "reason"]),
  tool("propose_public_alert", "Ask the officer to approve a public alert (SMS, cell broadcast) for a stretch with a hold or danger signal.", { fromKm: { type: "number" }, toKm: { type: "number" }, reason: { type: "string" } }, ["fromKm", "toKm", "reason"]),
  tool("notify_schools", "Ask the officer to text school principals and van drivers on the road (before school hours, fog or ice).", { reason: { type: "string" } }, ["reason"]),
  tool("ask_roadside_posts", "Text the registered roadside posts (dhaba, petrol pump) to report what they see. Use when weather and reports disagree or data is missing.", { reason: { type: "string" } }, ["reason"]),
  tool("done", "Finish: no more actions.", { summary: { type: "string" } }, ["summary"]),
];

// ---------- One agent loop ----------

async function agentLoop(
  agent: AgentName,
  system: string,
  user: string,
  tools: ToolSpec[],
  run: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown,
  finish: string[],
  trace: TraceStep[],
  maxSteps = 6,
): Promise<{ final: { name: string; args: Record<string, unknown> } | null; model: string | null; ms: number }> {
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const t0 = Date.now();
  let model: string | null = null;
  for (let step = 0; step < maxSteps; step++) {
    const r = await chat(messages, { tools, toolChoice: "required", maxTokens: 900, temperature: 0, timeoutMs: 20_000 });
    if (!r || r.provider !== "primary") {
      // The backup model on a small server is not reliable at multi-step tool use: the rules stand.
      trace.push({ agent, text: r ? "Only the backup model answered: the rules decide this step" : "No model answered: the rules decide this step", by: "rules", ok: false });
      return { final: null, model, ms: Date.now() - t0 };
    }
    model = r.model;
    if (!r.toolCalls.length) {
      trace.push({ agent, text: "Answered without a tool call: ignored", by: "model", ok: false, ms: r.ms });
      return { final: null, model, ms: Date.now() - t0 };
    }
    messages.push({ role: "assistant", content: r.content, tool_calls: r.toolCalls });
    for (const call of r.toolCalls) {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
      if (finish.includes(call.function.name)) {
        trace.push({ agent, tool: call.function.name, text: String(args.summary ?? args.reason ?? "Finished").slice(0, 220), by: "model", ms: r.ms });
        return { final: { name: call.function.name, args }, model, ms: Date.now() - t0 };
      }
      const out = await run(call.function.name, args);
      trace.push({ agent, tool: call.function.name, text: describeCall(call.function.name, args, out), by: "model", ms: r.ms });
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out).slice(0, 6000) });
    }
  }
  trace.push({ agent, text: `Stopped after ${maxSteps} steps without finishing: the rules stand`, by: "code", ok: false });
  return { final: null, model, ms: Date.now() - t0 };
}

function describeCall(name: string, args: Record<string, unknown>, out: unknown): string {
  const n = Array.isArray(out) ? out.length : null;
  switch (name) {
    case "get_weather": return `Read the weather at ${n} point${n === 1 ? "" : "s"} along the road`;
    case "get_road_notes": return n ? `Read ${n} road note${n > 1 ? "s" : ""}` : "No road notes";
    case "get_reports": return n ? `Read ${n} report${n > 1 ? "s" : ""}` : "No fresh reports";
    case "get_fog_forecast": return "Checked the fog-onset forecaster";
    case "get_rules_baseline": return "Compared with the rules' baseline";
    case "propose_patrol": return `Proposed a patrol to km ${args.km}: ${String(args.reason ?? "").slice(0, 140)}`;
    case "propose_public_alert": return `Pointed at a public alert, km ${args.fromKm}–${args.toKm}: ${String(args.reason ?? "").slice(0, 120)}`;
    case "notify_schools": return `Proposed a notice to schools and van drivers: ${String(args.reason ?? "").slice(0, 140)}`;
    case "ask_roadside_posts": return `Proposed asking the roadside posts: ${String(args.reason ?? "").slice(0, 140)}`;
    default: return `${name}(${JSON.stringify(args).slice(0, 120)})`;
  }
}

// ---------- The crew ----------

export interface CrewInput {
  weather: Weather[];
  notes: { at?: number; km: number; text: string; from: string }[];
  fogForecast?: unknown;
  /** Apply the result to the world (false in the scorecard and tests that only read). */
  apply?: boolean;
  /** Skip the model (rules only), for the scorecard's comparison. */
  useModel?: boolean;
  /** Skip the Dispatcher and Messenger (the scorecard's conditions-only run). */
  conditionsOnly?: boolean;
}

let runSeq = 0;

export async function runCrew(w: World, input: CrewInput): Promise<CrewRun> {
  const t0 = Date.now();
  const c = w.corridor;
  const trace: TraceStep[] = [];
  const agentMs: CrewRun["agentMs"] = {};
  const now = w.clock();
  const st = w.publicState();
  const reports = st.readings.slice(-20).map((r) => ({ kind: r.kind, source: r.source, km: r.km, dir: r.dir, visM: r.visM ?? null, minutesAgo: Math.round((now - r.at) / 60_000) }));
  const notes = input.notes.map((n) => ({ km: Math.round(n.km * 10) / 10, text: n.text, from: n.from }));
  const rules = rulesBaseline(c, input.weather);
  const lo = Math.min(c.kmStart, c.kmEnd), hi = Math.max(c.kmStart, c.kmEnd);
  const reanchored: CrewRun["reanchored"] = [];
  const facts = { weather: input.weather, notes, reports, fogForecast: input.fogForecast ?? null, rules, road: { kmStart: c.kmStart, kmEnd: c.kmEnd } };
  const allowed = [...factNumbers(facts), ...[0, 1, 2, 3, 4, 5, 10]];
  const useModel = input.useModel !== false && llmConfig.on;
  trace.push({ agent: "Engine", text: `Rules read ${input.weather.length} weather point${input.weather.length === 1 ? "" : "s"}: ${summarise(rules)}`, by: "rules" });

  // 1. Conditions agent.
  let proposed: CrewProposal[] = rules;
  let model = "rules";
  if (useModel) {
    const res = await agentLoop(
      "Conditions",
      `You are the Conditions agent of RoadSetu, a road-safety system for a ${c.layout === "divided" ? "divided expressway" : "two-way rural road"} in India (${c.name}, km ${c.kmStart}–${c.kmEnd}). Decide the road surface (dry, wet, snow, ice) and the visibility to plan with for each stretch, in every season: fog, black ice, snow, rain and waterlogging, dust storms, night.
Method: call the tools to gather facts, then submit_conditions. Also record road condition in "defects" when a note says so: potholes (gaddhe, tooti sadak), unpaved (kachchi sadak, bajri, gravel), unmarked_breaker (speed breaker with no paint or sign), unlit (no lights, andhera). Weather models miss local hazards: a road note or a report from someone on the road (\"road chikni hai\", \"paani bhara hai\", \"40 meter nahi dikh raha\") is evidence for that place; use it for about 1 km either side. Never be less cautious than get_rules_baseline anywhere. Do not add caution without evidence. In each reason, every number must come from a tool result. Keep stretches within km ${c.kmStart}–${c.kmEnd}.`,
      "Read the road now and submit the conditions.",
      CONDITIONS_TOOLS,
      (name) => (name === "get_weather" ? input.weather : name === "get_road_notes" ? notes : name === "get_reports" ? reports : name === "get_fog_forecast" ? (input.fogForecast ?? { note: "No airport forecast available" }) : name === "get_rules_baseline" ? rules : { error: "unknown tool" }),
      ["submit_conditions"],
      trace,
    );
    agentMs.Conditions = res.ms;
    if (res.model) model = res.model;
    const list = res.final?.args.conditions;
    if (Array.isArray(list)) proposed = list.map(cleanItem).filter((x): x is CrewProposal => !!x);
  }

  // 1b. Anchor (code): caution that only people on the road report (not the weather) belongs where they
  // are. An item whose evidence is a note or report at km K must cover K and stay within 1.5 km of it.
  const spots = [...notes.map((n) => n.km), ...reports.filter((r) => r.kind !== "flowing").map((r) => r.km)];
  proposed = proposed.map((p) => {
    if (!addsCaution(p, rules) || rulesSupports(p, rules) || !spots.length) return p;
    const cited = [...p.reason.matchAll(/km\s*(\d+(?:\.\d+)?)/gi)].map((m) => Number(m[1])).find((k) => spots.some((s) => Math.abs(s - k) <= 0.6));
    const k = cited ?? spots.find((s) => s >= p.fromKm - 0.5 && s <= p.toKm + 0.5) ?? null;
    if (k == null) return p;
    const inside = k >= p.fromKm && k <= p.toKm;
    if (inside && k - p.fromKm <= 1.5 && p.toKm - k <= 1.5) return p;
    const fixed = { ...p, fromKm: Math.max(lo, Math.round((k - 1.5) * 10) / 10), toKm: Math.min(hi, Math.round((k + 1.5) * 10) / 10) };
    trace.push({ agent: "Guard", text: `Re-anchored km ${p.fromKm}–${p.toKm} to km ${fixed.fromKm}–${fixed.toKm}: its evidence is at km ${k}`, by: "code", ok: false });
    reanchored.push({ from: { fromKm: p.fromKm, toKm: p.toKm }, to: { fromKm: fixed.fromKm, toKm: fixed.toKm }, km: k });
    return fixed;
  });

  // 2. Verifier agent (a second model): may only remove items.
  const removedByVerifier: CrewRun["removedByVerifier"] = [];
  const extra = proposed.filter((p) => addsCaution(p, rules));
  if (useModel && model !== "rules" && extra.length) {
    const t1 = Date.now();
    const r = await chat(
      [
        { role: "system", content: `You are the Verifier agent. Another agent proposed road conditions beyond what the weather rules found. For each numbered item, decide if the FACTS support it (a note or report near that km, or weather that fits). Reply as JSON {"verdicts":[{"i":0,"keep":true,"why":"..."}]}. Reject anything not supported, a stretch far from its evidence, a past event ("kal", "yesterday", "ab saaf hai"), or a surface the temperatures make impossible. Road physics to apply: bridge decks, culverts and shaded stretches can frost or freeze when the air is up to about 4 °C on a clear night, so a direct report of frost or slipping there is strong evidence; above about 6 °C ice is impossible. Spilled oil, diesel or flooding make a road slippery whatever the weather: treat as wet. Smoke from burning fields lowers visibility like fog.\nFACTS: ${JSON.stringify({ weather: input.weather, notes, reports })}` },
        { role: "user", content: JSON.stringify(extra.map((p, i) => ({ i, ...p }))) },
      ],
      { json: true, maxTokens: 500, temperature: 0, timeoutMs: 15_000 },
    );
    agentMs.Verifier = Date.now() - t1;
    let verdicts: { i: number; keep: boolean; why?: string }[] = [];
    try { verdicts = (JSON.parse(r?.content ?? "{}") as { verdicts?: typeof verdicts }).verdicts ?? []; } catch { /* no verdicts: keep, the guard still checks */ }
    for (const v of verdicts) {
      const item = extra[v.i];
      if (item && v.keep === false) {
        removedByVerifier.push({ item, why: String(v.why ?? "not supported").slice(0, 200) });
        proposed = proposed.filter((p) => p !== item);
      }
    }
    trace.push({ agent: "Verifier", text: r ? `Checked ${extra.length} added item${extra.length > 1 ? "s" : ""}: kept ${extra.length - removedByVerifier.length}, removed ${removedByVerifier.length}${removedByVerifier[0] ? ` (${removedByVerifier[0].why})` : ""}` : "No answer: the guard checks alone", by: r ? "model" : "code", ms: agentMs.Verifier });
  }

  // 2c. The guard (code).
  const blockedByGuard: CrewRun["blockedByGuard"] = [];
  const passed: CrewProposal[] = [];
  const sensed = w.sensorConditions(now);
  for (const p0 of proposed) {
    const why = guardCheck(c, p0, rules, allowed);
    if (why) { blockedByGuard.push({ item: p0, why }); continue; }
    // Road damage lasts for days and slows everyone, so one anonymous voice is not enough: it needs a second
    // driver, a registered roadside post or patrol, or 3 phones that felt the jolt. Placed within 1 km of them.
    let p = p0;
    if (p.defects?.length && !rules.includes(p)) {
      const near = notes.filter((n) => n.km >= p.fromKm - 1 && n.km <= p.toKm + 1);
      const weight = new Set(near.filter((n) => n.from.startsWith("Driver voice")).map((n) => n.text)).size + 2 * near.filter((n) => !n.from.startsWith("Driver voice")).length;
      const felt = sensed.some((x) => x.toKm > p.fromKm && x.fromKm < p.toKm);
      if (weight < 2 && !felt) {
        const rest = { ...p, defects: undefined };
        blockedByGuard.push({ item: p, why: "road damage from one driver's words only: waits for a second driver, a roadside post or 3 phones feeling the jolt" });
        if (rest.surface !== "dry" || rest.visCapM != null) passed.push(rest);
        continue;
      }
      if (near.length) {
        const from = Math.max(p.fromKm, Math.min(...near.map((n) => n.km)) - 1), to = Math.min(p.toKm, Math.max(...near.map((n) => n.km)) + 1);
        if (to > from) p = { ...p, fromKm: Math.round(from * 10) / 10, toKm: Math.round(to * 10) / 10 };
      }
    }
    passed.push(p);
  }
  // The rules' own items always stand where nothing stricter passed (an agent cannot drop them).
  for (const r of rules) if (!passed.some((p) => p.fromKm <= r.fromKm + 0.01 && p.toKm >= r.toKm - 0.01 && !lessCautious(p, r))) passed.push(r);
  trace.push({ agent: "Guard", text: blockedByGuard.length ? `Blocked ${blockedByGuard.length}: ${blockedByGuard[0].why}` : `All ${proposed.length} item${proposed.length === 1 ? "" : "s"} pass: inside the road, never less cautious than the rules, every number from the facts`, by: "code", ok: !blockedByGuard.length });

  const until = now + 60 * 60_000;
  const applied: BlockCondition[] = passed
    .filter((p) => p.surface !== "dry" || p.visCapM != null || !!p.defects?.length)
    .map((p) => ({ fromKm: p.fromKm, toKm: p.toKm, surface: p.surface, ...(p.defects?.length ? { defects: p.defects } : {}), visCapM: p.visCapM, season: p.season, reason: p.reason.slice(0, 160), by: rules.some((r) => r === p) ? "rules" : "agent", confidence: p.confidence, until }));
  const run: CrewRun = { id: `crew-${++runSeq}-${now}`, at: now, corridorId: c.id, demo: w.demoSeason, weatherSource: input.weather[0]?.source ?? null, model, trace, rules, proposed, removedByVerifier, blockedByGuard, reanchored, applied, actions: [], message: null, ms: 0, agentMs };
  if (input.apply === false || input.conditionsOnly) { run.ms = Date.now() - t0; return run; }

  w.setConditions(applied, ["rules", "agent"]);
  const after = w.publicState().snapshot.signals;
  const worst = worstStretches(after);
  trace.push({ agent: "Engine", text: worst.length ? `Signals recomputed: ${worst.map((s) => `km ${s.kmStart}–${s.kmEnd} ${s.state}${s.maxKmh?.car != null ? ` (car ${s.maxKmh.car}, truck ${s.maxKmh.truck})` : ""}`).slice(0, 3).join("; ")}` : "Signals recomputed: no stretch slowed", by: "code" });

  // 3 and 4. Dispatcher and Messenger work at the same time (neither needs the other).
  const dispatcher = async () => {
    if (!(useModel && model !== "rules" && worst.length)) return;
    const ctx = { conditions: applied, worstBlocks: worst.slice(0, 8).map((s) => ({ km: `${s.kmStart}-${s.kmEnd}`, dir: s.dir, state: s.state, reason: s.reason, car: s.maxKmh?.car ?? null, truck: s.maxKmh?.truck ?? null })), schoolsRegistered: st.schools.length, roadsidePostsRegistered: st.posts.length, openProposals: st.proposals.filter((p) => p.status === "open").map((p) => p.text.slice(0, 80)), istHour: new Date(now + 5.5 * 3600_000).getUTCHours() };
    const res = await agentLoop(
      "Dispatcher",
      `You are the Dispatcher agent in a highway control room in India. From the situation, propose at most 3 actions for the officer to approve, then call done. Patrol where a hazard needs a person on the spot (ice, waterlogging, a hold). A public alert only for a hold or danger stretch. Schools only if schoolsRegistered > 0, between 05:00 and 09:00 or for ice or fog. Ask roadside posts only if roadsidePostsRegistered > 0 and evidence is thin. Never repeat an action or an open proposal.\nSITUATION: ${JSON.stringify(ctx)}`,
      "Propose the actions.",
      DISPATCH_TOOLS,
      (name, args) => dispatch(w, run, name, args, worst),
      ["done"],
      trace,
      5,
    );
    agentMs.Dispatcher = res.ms;
  };
  const [, message] = await Promise.all([dispatcher(), messenger(w, run, worst, useModel && model !== "rules", trace, agentMs)]);
  run.message = message;
  run.ms = Date.now() - t0;
  return run;
}

function lessCautious(p: CrewProposal, r: CrewProposal): boolean {
  return SURFACE_RANK[p.surface] < SURFACE_RANK[r.surface] || (r.visCapM != null && (p.visCapM == null || p.visCapM > r.visCapM));
}

function cleanItem(x: unknown): CrewProposal | null {
  const o = x as Record<string, unknown>;
  const fromKm = Number(o?.fromKm), toKm = Number(o?.toKm);
  if (!Number.isFinite(fromKm) || !Number.isFinite(toKm)) return null;
  const surface = (["dry", "wet", "snow", "ice"].includes(String(o.surface)) ? o.surface : "dry") as Surface;
  const visCapM = o.visCapM == null || o.visCapM === "" ? null : Number(o.visCapM);
  const season = (String(o.season) in SEASONS ? o.season : "clear") as SeasonId;
  const defects = Array.isArray(o.defects) ? (o.defects as unknown[]).map(String).filter((d): d is RoadDefect => (DEFECTS as string[]).includes(d)) : [];
  return { fromKm: Math.min(fromKm, toKm), toKm: Math.max(fromKm, toKm), surface, ...(defects.length ? { defects } : {}), // Air clearer than 1 km is no visibility limit: drop that number, keep the rest of the item.
    visCapM: Number.isFinite(visCapM as number) && (visCapM as number) <= 1000 ? visCapM : null, season, reason: String(o.reason ?? "").slice(0, 240), confidence: Math.max(0, Math.min(1, Number(o.confidence) || 0.5)) };
}

function summarise(items: CrewProposal[]): string {
  const bad = items.filter((r) => r.surface !== "dry" || r.visCapM != null);
  if (!bad.length) return "no weather hazard";
  return bad.map((r) => `km ${r.fromKm}–${r.toKm} ${r.surface}${r.visCapM != null ? `, ${r.visCapM} m` : ""}`).join("; ");
}

/** Blocks that are not clear, worst first, one direction (the other mirrors weather). */
function worstStretches(signals: BlockSignal[]): BlockSignal[] {
  const rank: Record<string, number> = { hold: 4, danger: 3, slow: 2 };
  return signals.filter((s) => s.dir === "up" && rank[s.state]).sort((a, b) => rank[b.state] - rank[a.state] || (a.maxKmh?.car ?? 0) - (b.maxKmh?.car ?? 0));
}

function dispatch(w: World, run: CrewRun, name: string, args: Record<string, unknown>, worst: BlockSignal[]): unknown {
  const c = w.corridor;
  const lo = Math.min(c.kmStart, c.kmEnd), hi = Math.max(c.kmStart, c.kmEnd);
  const reason = String(args.reason ?? "").slice(0, 200);
  const record = (kind: string, text: string, ok: boolean, why?: string, km?: number) => {
    run.actions.push({ kind, km, text, status: ok ? "proposed" : "blocked", why });
    return ok ? { proposed: true, note: "Waiting for the officer" } : { proposed: false, why };
  };
  if (name === "propose_patrol") {
    const km = Number(args.km);
    if (!(km >= lo && km <= hi)) return record("patrol", reason, false, "km outside the road", km);
    const p = w.proposePatrol(km, "up", reason, ["Setu Crew: Dispatcher agent"], "model", "Setu Crew");
    return record("patrol", `Patrol to km ${km.toFixed(1)}: ${reason}`, !!p, p ? undefined : "already open", km);
  }
  if (name === "propose_public_alert") {
    const from = Number(args.fromKm), to = Number(args.toKm);
    const red = worst.some((s) => (s.state === "hold" || s.state === "danger") && s.kmEnd > Math.min(from, to) && s.kmStart < Math.max(from, to));
    // Public alerts are proposed by the engine's own SOP when a hold or danger stretch exists; the agent can only point at one.
    if (!red) return record("alert", reason, false, "no hold or danger signal on that stretch: a public alert needs one");
    return record("alert", `Public alert km ${from}–${to}: ${reason} (the alert SOP proposal is in the decisions list)`, true);
  }
  if (name === "notify_schools") {
    if (!w.schools.length) return record("schools", reason, false, "no schools registered on this road");
    const p = w.proposePatrol(w.schools[0].km, "up", reason, ["Setu Crew: Dispatcher agent"], "model", "Setu Crew", `Text school principals and school-van drivers on this road (${w.schools.length} school${w.schools.length === 1 ? "" : "s"})?`);
    return record("schools", `School notice: ${reason}`, !!p, p ? undefined : "already open");
  }
  if (name === "ask_roadside_posts") {
    if (!w.posts.length) return record("posts", reason, false, "no roadside posts registered");
    const sent = w.askPosts(`Setu Crew: ${reason}`);
    return record("posts", `Asked ${sent.length} roadside post${sent.length === 1 ? "" : "s"}: ${reason}`, sent.length > 0, sent.length ? undefined : "asked recently");
  }
  return { error: "unknown tool" };
}

// ---------- Messenger ----------

const SURF_HI: Record<Surface, string> = { dry: "", wet: "सड़क गीली है", snow: "सड़क पर बर्फ़ है", ice: "सड़क पर जमी बर्फ़ से फिसलन हो सकती है" };
const SURF_PA: Record<Surface, string> = { dry: "", wet: "ਸੜਕ ਗਿੱਲੀ ਹੈ", snow: "ਸੜਕ ਉੱਤੇ ਬਰਫ਼ ਹੈ", ice: "ਸੜਕ ਉੱਤੇ ਕਾਲੀ ਬਰਫ਼ ਹੋ ਸਕਦੀ ਹੈ" };
const SURF_BN: Record<Surface, string> = { dry: "", wet: "রাস্তা ভেজা", snow: "রাস্তায় বরফ", ice: "রাস্তায় কালো বরফ থাকতে পারে" };

export function templateMessage(s: BlockSignal | undefined, season: SeasonId, stretch?: { fromKm: number; toKm: number }): { hi: string; en: string; pa: string; bn: string } {
  const prof = SEASONS[season] ?? SEASONS.clear;
  if (!s) return { hi: prof.tipHi, en: prof.tipEn, pa: prof.tipEn, bn: prof.tipEn };
  const km = stretch ? `km ${stretch.fromKm}–${stretch.toKm}` : `km ${s.kmStart}–${s.kmEnd}`;
  const surf = (s.surface ?? "dry") as Surface;
  if (s.state === "hold")
    return {
      hi: `${km}: 50 मीटर से कम दिख रहा है। रुकें, काफ़िले का इंतज़ार करें। ${prof.tipHi}`,
      en: `${km}: visibility under 50 m. Stop safely and wait for the convoy. ${prof.tipEn}`,
      pa: `${km}: 50 ਮੀਟਰ ਤੋਂ ਘੱਟ ਦਿਖ ਰਿਹਾ ਹੈ। ਸੁਰੱਖਿਅਤ ਰੁਕੋ।`,
      bn: `${km}: ৫০ মিটারের কম দেখা যাচ্ছে। নিরাপদে থামুন।`,
    };
  const car = s.maxKmh?.car, truck = s.maxKmh?.truck;
  return {
    hi: `${km}: कार ${car} और ट्रक ${truck} किमी/घंटा से ज़्यादा नहीं। ${prof.tipHi}`,
    en: `${km}: cars ${car}, trucks ${truck} km/h at most. ${prof.tipEn}`,
    pa: `${km}: ${SURF_PA[surf] ? SURF_PA[surf] + "। " : ""}ਕਾਰ ${car}, ਟਰੱਕ ${truck} ਕਿ.ਮੀ./ਘੰਟਾ ਤੋਂ ਵੱਧ ਨਹੀਂ।`,
    bn: `${km}: ${SURF_BN[surf] ? SURF_BN[surf] + "। " : ""}গাড়ি ${car}, ট্রাক ${truck} কিমি/ঘণ্টার বেশি নয়।`,
  };
}

/** The message's numbers must all be ones the engine computed or the km range; Hindi must be Devanagari. */
export function messageCheck(text: { hi: string; en: string }, s: BlockSignal, stretch?: { fromKm: number; toKm: number }): string | null {
  const allowed = [s.kmStart, s.kmEnd, stretch?.fromKm, stretch?.toKm, s.maxKmh?.car, s.maxKmh?.truck, s.maxKmh?.two_wheeler, s.maxKmh?.bus, s.maxKmh?.school_van, s.maxKmh?.tractor, s.visM, s.ahead?.distKm, 50, 112].filter((n): n is number => n != null);
  for (const [lang, t] of Object.entries(text)) {
    if (!t || t.length > 260) return `${lang}: empty or too long`;
    for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) if (!allowed.includes(Number(m[0]))) return `${lang} names ${m[0]}, which the engine did not compute`;
  }
  if (!/[\u0900-\u097F]/.test(text.hi) || /[A-Za-z]{4,}/.test(text.hi.replace(/km/g, ""))) return "Hindi is not in Devanagari";
  if (s.maxKmh?.car != null && !text.en.includes(String(s.maxKmh.car))) return "English leaves out the car speed";
  if (s.state === "hold" && /\b\d+\s*km\/h/.test(text.en)) return "a hold must not give a speed";
  return null;
}

async function messenger(w: World, run: CrewRun, worst: BlockSignal[], useModel: boolean, trace: TraceStep[], agentMs: CrewRun["agentMs"]): Promise<CrewRun["message"]> {
  const s = worst[0];
  if (!s) return null;
  const cond = run.applied
    .filter((a) => a.fromKm < s.kmEnd && a.toKm > s.kmStart)
    .sort((a, b) => SURFACE_RANK[b.surface] - SURFACE_RANK[a.surface] || (a.visCapM ?? 9999) - (b.visCapM ?? 9999))[0];
  const season = (cond?.season ?? run.applied[0]?.season ?? "clear") as SeasonId;
  // Name the whole stretch only when the block is inside it (a hold block names itself).
  const stretch = cond && s.state !== "hold" && !s.ahead ? { fromKm: cond.fromKm, toKm: cond.toKm } : undefined;
  const tpl = templateMessage(s, season, stretch);
  if (!useModel) {
    trace.push({ agent: "Messenger", text: "Template message (rules)", by: "rules" });
    return { ...tpl, by: "rules" };
  }
  const t1 = Date.now();
  const surfaceWords = { dry: "dry", wet: "wet or slippery", snow: "snow", ice: "black ice possible" }[(s.surface ?? "dry") as Surface];
  const facts = { surfaceWords, km: stretch ? `${stretch.fromKm}-${stretch.toKm}` : `${s.kmStart}-${s.kmEnd}`, state: s.state, reason: s.reason, carKmh: s.maxKmh?.car ?? null, truckKmh: s.maxKmh?.truck ?? null, surface: s.surface ?? "dry", visibilityM: s.visM, aheadKm: s.ahead?.distKm ?? null, season: SEASONS[season].label, tips: SEASONS[season].tipEn };
  const r = await chat(
    [
      { role: "system", content: `You are the Messenger agent. Write the message a driver hears in the cab: Hindi in Devanagari (simple spoken Hindi as a highway announcer says it, numbers as digits; correct gender: "सड़क पर जमी बर्फ़", "फिसलन है", "सड़क गीली है", "धुंध घनी है"; never word-for-word English) and English, each at most 2 short sentences. Name the km, the car and truck speed exactly as given (for a hold: no speed, tell them to stop safely). Add one practical tip for the season. Use only numbers in FACTS. Reply as JSON {"hi":"...","en":"..."}.\nFACTS: ${JSON.stringify(facts)}` },
      { role: "user", content: "Write it." },
    ],
    { json: true, maxTokens: 300, temperature: 0.2, timeoutMs: 15_000 },
  );
  agentMs.Messenger = Date.now() - t1;
  let draft: { hi: string; en: string } | null = null;
  try { const j = JSON.parse(r?.content ?? "null"); if (j?.hi && j?.en) draft = { hi: String(j.hi), en: String(j.en) }; } catch { draft = null; }
  const why = draft ? messageCheck(draft, s, stretch) : "no draft";
  if (draft && !why) {
    trace.push({ agent: "Messenger", text: `Drafted Hindi and English; every number checked against the engine`, by: "model", ms: agentMs.Messenger, ok: true });
    return { hi: draft.hi, en: draft.en, pa: tpl.pa, bn: tpl.bn, by: "model" };
  }
  trace.push({ agent: "Messenger", text: `Draft rejected (${why}): the template is used`, by: "code", ms: agentMs.Messenger, ok: false });
  return { ...tpl, by: "rules", rejected: why ?? undefined };
}

/** Fog forecast facts for the Conditions agent (the trained model's figures, not a new forecast). */
export function forecasterFacts(forecast: unknown) {
  return { model: "logistic regression on airport weather", testAuc: (FOG_MODEL as { auc?: number }).auc ?? null, forecast };
}

export const crewCorridors = () => Object.keys(CORRIDORS);
