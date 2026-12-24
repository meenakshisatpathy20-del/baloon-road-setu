/**
 * The AI around the signal, each part with a fixed job and a rule-based fallback. None of them sets a signal:
 *  1. Fog-risk briefing: airport weather → the fog-onset forecaster (machine learning, ml/train_fog.py)
 *     and the observations decide whether to propose fog watch; the language model only words it.
 *  2. Shift summary: the audit log → a short handover note for the next officer.
 *  3. Voice understanding: words the fixed phrase matcher did not catch → one fixed intent, or none.
 *  4. The Setu agent: gathers facts with read-only tools, the model words the answer, a fact check guards it.
 * The language model runs on our own server (src/llm.ts); with none reachable, the rules write everything.
 */
import { chat, draft, llmBusy, llmConfig, llmStatus } from "./llm.js";
import type { World } from "./world.js";
import { FOG_MODEL, fogOnsetExplain, type FogDriver } from "./fogModel.js";
import { isVisibilityReport, visibilityFromWords, triageRules, TRIAGE_CUES, TRIAGE_INTENTS, virtualTailLight, type Triage, type TriageIntent } from "@roadsetu/brain";

// ---------- 1. Fog-risk briefing ----------

export interface Metar {
  station: string;
  raw: string;
  visM: number | null;
  tempC: number | null;
  dewC: number | null;
  windKt: number | null;
  fog: boolean;
  /** Day and time of the observation, "DDHHMM" UTC, when the report carries it. */
  timeZ?: string;
  /** The same station about 3 hours earlier, for the forecaster's trends. */
  earlier?: Metar | null;
}

/** Parse an Indian METAR (visibility in metres, 4 digits after the wind group). */
export function parseMetar(raw: string): Metar {
  const t = raw.trim().split(/\s+/);
  const station = t[0] === "METAR" || t[0] === "SPECI" ? t[1] : t[0];
  let visM: number | null = null;
  let windKt: number | null = null;
  let tempC: number | null = null;
  let dewC: number | null = null;
  const wi = t.findIndex((x) => /^(\d{3}|VRB)\d{2,3}(G\d{2,3})?(KT|MPS)$/.test(x));
  if (wi >= 0) {
    const m = /^(?:\d{3}|VRB)(\d{2,3})(?:G\d{2,3})?(KT|MPS)$/.exec(t[wi])!;
    windKt = m[2] === "MPS" ? Math.round(Number(m[1]) * 1.944) : Number(m[1]);
    for (let i = wi + 1; i < Math.min(t.length, wi + 4); i++) {
      if (/^\d{3}V\d{3}$/.test(t[i])) continue;
      if (/^\d{4}$/.test(t[i])) { visM = Number(t[i]) === 9999 ? 10_000 : Number(t[i]); break; }
      if (t[i] === "CAVOK") { visM = 10_000; break; }
    }
  }
  const td = t.find((x) => /^M?\d{2}\/M?\d{2}$/.test(x));
  if (td) {
    const [a, b] = td.split("/").map((x) => (x.startsWith("M") ? -Number(x.slice(1)) : Number(x)));
    tempC = a;
    dewC = b;
  }
  const fog = t.some((x) => /^(\+|-)?(MI|BC|PR|FZ)?FG$/.test(x));
  const tz = t.find((x) => /^\d{6}Z$/.test(x));
  return { station, raw, visM, tempC, dewC, windKt, fog, timeZ: tz ? tz.slice(0, 6) : undefined };
}

/**
 * Fog now (observed at the airport), or fog coming: the forecaster trained on seven winters of airport
 * weather gives the chance of dense fog within 3 hours. Either puts a proposal in front of a person.
 */
export interface StationForecast {
  station: string;
  p: number;
  /** The three readings that pushed hardest towards fog, with their share of the log-odds (explainable AI). */
  drivers: FogDriver[];
}

export function fogRisk(obs: Metar[], istHour: number): { risk: boolean; evidence: string[]; forecast: StationForecast[] } {
  const evidence: string[] = [];
  const forecast: StationForecast[] = [];
  for (const o of obs) {
    const x = fogOnsetExplain(o, istHour, o.earlier);
    const p = x?.p ?? null;
    if (x) forecast.push({ station: o.station, p: Math.round(x.p * 100) / 100, drivers: x.drivers.slice(0, 3) });
    if (o.visM != null && o.visM < 1000) evidence.push(`${o.station}: visibility ${o.visM} m`);
    else if (o.fog) evidence.push(`${o.station}: fog reported`);
    else if (p != null && p >= FOG_MODEL.threshold)
      evidence.push(`${o.station}: dense fog likely within 3 h (forecaster ${Math.round(p * 100)}%; air ${o.tempC}/${o.dewC} °C, wind ${o.windKt ?? "?"} kt)`);
  }
  return { risk: evidence.length > 0, evidence, forecast };
}

/** Airports either side of the corridor: Agra (VIAG) and Delhi (VIDP). */
export const FOG_STATIONS = ["VIAG", "VIDP"];

/** Latest METAR per station: aviationweather.gov (NOAA), else the Iowa Environmental Mesonet archive. */
export async function fetchMetars(): Promise<Metar[]> {
  const latest = new Map<string, Metar>();
  const all: Metar[] = [];
  try {
    const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${FOG_STATIONS.join(",")}&format=raw&hours=4`, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "roadsetu-prototype" } });
    if (!r.ok) throw new Error(`NOAA ${r.status}`);
    for (const line of (await r.text()).split("\n").map((l) => l.trim()).filter(Boolean)) {
      const m = parseMetar(line);
      all.push(m);
      if (!latest.has(m.station)) latest.set(m.station, m); // newest first
    }
  } catch {
    /* fall through to the Mesonet archive */
  }
  if (latest.size) return withEarlier([...latest.values()], all);
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16) + "Z";
  const q = FOG_STATIONS.map((s) => `station=${s}`).join("&");
  const r = await fetch(`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?${q}&data=metar&tz=Etc/UTC&format=onlycomma&sts=${iso(Date.now() - 4 * 3600_000)}&ets=${iso(Date.now())}&report_type=3&report_type=4`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Mesonet ${r.status}`);
  for (const row of (await r.text()).split("\n").slice(1)) {
    const raw = row.split(",").slice(2).join(",").trim();
    if (!raw) continue;
    const m = parseMetar(raw);
    all.push(m);
    latest.set(m.station, m); // oldest first: last wins
  }
  if (!latest.size) throw new Error("no recent METAR");
  return withEarlier([...latest.values()], all);
}

/** Minutes since the start of the month for a "DDHHMM" time group. */
const zMinutes = (z?: string) => (z ? Number(z.slice(0, 2)) * 1440 + Number(z.slice(2, 4)) * 60 + Number(z.slice(4, 6)) : NaN);

/** Attach to each latest report the same station's report closest to 3 hours before it. */
export function withEarlier(latest: Metar[], all: Metar[]): Metar[] {
  return latest.map((m) => {
    const t = zMinutes(m.timeZ);
    let best: Metar | null = null, gap = Infinity;
    for (const o of all) {
      if (o.station !== m.station || o === m) continue;
      const g = Math.abs(t - zMinutes(o.timeZ) - 180);
      if (g < gap && g <= 60) { gap = g; best = o; }
    }
    return { ...m, earlier: best };
  });
}

/** The last airport weather fetched, so the fusion does not call NOAA on every look. */
let lastWeather: { at: number; metars: Metar[] } | null = null;
let weatherTry = 0;

/** Fetch airport weather in the background for the fusion, at most every 15 minutes; never blocks a request. */
export function refreshWeather(): void {
  if (Date.now() - weatherTry < 15 * 60_000 || (lastWeather && Date.now() - lastWeather.at < 30 * 60_000)) return;
  weatherTry = Date.now();
  fetchMetars().then((metars) => (lastWeather = { at: Date.now(), metars })).catch(() => {});
}

const istHourNow = () => new Date(Date.now() + 5.5 * 3600_000).getUTCHours();

/** Check the weather and, if the rule says so, put a fog-watch proposal in front of a person. */
export async function fogBriefing(w: World, obs?: Metar[]): Promise<{ risk: boolean; evidence: string[]; proposed: boolean; raw: string[]; forecast: StationForecast[]; model: { auc: unknown; recall: unknown; fewerAlarmsPct: number } }> {
  const metars = obs ?? (await fetchMetars());
  lastWeather = { at: Date.now(), metars };
  const { risk, evidence, forecast } = fogRisk(metars, istHourNow());
  const ev = FOG_MODEL.evaluation as { auc: number; model: { recall: number }; alertsPer100Hours: { model: number; oldRule: number } };
  const model = { auc: ev.auc, recall: ev.model.recall, fewerAlarmsPct: Math.round(100 * (1 - ev.alertsPer100Hours.model / ev.alertsPer100Hours.oldRule)) };
  // Fog likely: ask the roadside posts by SMS (at most once in 6 hours each).
  if (risk) w.askPosts("the fog forecaster sees dense fog likely");
  // Dawn fog notice to schools: before the morning run (03:00–07:30 IST) or the evening before (18:00–22:00).
  const h = new Date(w.clock() + 5.5 * 3600_000).getUTCHours() + new Date(w.clock()).getUTCMinutes() / 60;
  if (risk && ((h >= 3 && h < 7.5) || (h >= 18 && h < 22))) w.notifySchools("the fog forecaster sees dense fog likely");
  if (!risk || w.fogWatchActive) return { risk, evidence, proposed: false, raw: metars.map((m) => m.raw), forecast, model };
  const rules = `Fog risk on the corridor: ${evidence.join("; ")}. Turn fog watch on so no block shows green without fresh evidence.`;
  const ai = await draft(
    "You write a fog-risk briefing for a highway control-room officer in India. Two short sentences, plain English. Use only the observations given; never invent numbers or places. Say what was observed and why fog watch would help. Do not decide for the officer.",
    `Corridor: ${w.corridor.name}.\nObservations (METAR):\n${metars.map((m) => m.raw).join("\n")}\nRule findings: ${evidence.join("; ")}`,
    160,
  );
  const p = w.proposeFogWatch(ai ? `Turn fog watch on? ${ai}` : `Turn fog watch on? ${rules}`, evidence, ai ? "model" : "rules");
  return { risk, evidence, proposed: !!p, raw: metars.map((m) => m.raw), forecast, model };
}

// ---------- 2. Shift summary ----------

export async function shiftSummary(w: World): Promise<{ text: string; by: "model" | "rules" }> {
  const st = w.publicState();
  const counts: Record<string, number> = {};
  for (const s of st.snapshot.signals) counts[s.state] = (counts[s.state] ?? 0) + 1;
  const open = st.proposals.filter((p) => p.status === "open").length;
  const rules = [
    `Fog watch ${st.fogWatchActive ? "ON" : "off"}.`,
    `Blocks: ${counts.danger ?? 0} red, ${counts.hold ?? 0} hold, ${counts.slow ?? 0} yellow, ${counts.nodata ?? 0} no data, ${counts.clear ?? 0} green.`,
    `${open} decision${open === 1 ? "" : "s"} waiting; ${st.broadcasts.length} public alert${st.broadcasts.length === 1 ? "" : "s"} issued.`,
    `Speed compliance in yellow and red: ${st.compliance.inScope ? Math.round((100 * st.compliance.within) / st.compliance.inScope) + "%" : "no vehicles"}.`,
    st.hotspots.top.length
      ? `Speeding hotspots, last ${st.hotspots.windowMin} min: ${st.hotspots.top
          .map((h) => `km ${h.kmStart}–${h.kmEnd} ${h.dir === "up" ? "→" : "←"} ${Math.round((100 * h.overSecs) / h.secs)}% over the ${h.reason}`)
          .join("; ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const log = st.audit.slice(-40).map((l) => `${new Date(l.at).toISOString().slice(11, 19)} ${l.kind}: ${l.text}`).join("\n");
  const ai = await draft(
    "You write a handover note for the next highway control-room officer. At most 5 short bullet lines, plain English. Use only facts in the log and counts; never invent. Start with anything that needs a decision now.",
    `Counts: ${rules}\nAudit log (UTC):\n${log}`,
    300,
  );
  return ai ? { text: ai, by: "model" } : { text: rules, by: "rules" };
}

// ---------- 3. Voice fallback ----------

export const INTENTS = ["ack", "ahead", "report_stop", "confirm_crash", "help", "visibility"] as const;
export type Intent = (typeof INTENTS)[number];

/**
 * Words that must be in what the driver said before an intent is accepted. A small model can map
 * "gaana chalao" (play a song) to "vehicle stopped"; this list catches that. The model may paraphrase,
 * the lexicon decides. Hindi (Devanagari), Hinglish and English.
 */
export const INTENT_CUES: Record<Exclude<Intent, "visibility">, RegExp> = {
  ack: /\b(ok|okay|theek|thik|samajh|haan|ha|ji|sun|got it|understood|done)\b|ठीक|समझ|हाँ|हां|जी/i,
  ahead: /aage|aagey|ahead|road|rasta|raasta|sadak|kya hai|kaisa|status|आगे|रास्ता|सड़क|कैसा/i,
  report_stop: /ruk|khadi|khada|khari|band|kharab|breakdown|broke|stopped|stuck|jam|fasa|fansa|park|रुक|खड़ी|खड़ा|खराब|बंद|जाम|फंस/i,
  confirm_crash: /accident|crash|takkar|takraa|takra|tako|collision|hadsa|durghatna|ulat|palat|एक्सीडेंट|टक्कर|हादसा|दुर्घटना|पलट/i,
  help: /madad|help|bachao|emergency|ambulance|hurt|chot|ghayal|injur|sos|मदद|बचाओ|एम्बुलेंस|चोट|घायल/i,
};

/**
 * Free speech → one fixed intent (and, for visibility, the metres), or nothing.
 * 1. The rules first: a number of metres with "dikh / see" is a visibility report, no model needed.
 * 2. The model picks a label from a fixed list (with examples, temperature 0).
 * 3. The label stands only if the driver's words contain a cue for it; otherwise nothing, and the cab
 *    shows the buttons. A wrong "stopped" or "crash" would warn drivers behind, so this is strict.
 */
export async function understand(text: string): Promise<{ intent: Intent; visM?: number; by: "rules" | "model" } | null> {
  const t = text.slice(0, 200);
  const v = visibilityFromWords(t);
  if (v != null && isVisibilityReport(t)) return { intent: "visibility", visM: v, by: "rules" };
  const r = await chat(
    [
      {
        role: "system",
        content: `You label what a driver said to a road-safety app (Hindi, Hinglish or English). Reply with JSON only: {"intent": LABEL}.
LABEL is exactly one of: ack, ahead, report_stop, confirm_crash, help, none.
ack = okay / understood. ahead = asking what is on the road ahead. report_stop = a vehicle is stopped, broken down or stuck on the road.
confirm_crash = an accident or collision happened. help = the driver needs help or an emergency service. none = anything else.`,
      },
      { role: "user", content: "theek hai samajh gaya" },
      { role: "assistant", content: '{"intent": "ack"}' },
      { role: "user", content: "aage ek truck kharab khada hai" },
      { role: "assistant", content: '{"intent": "report_stop"}' },
      { role: "user", content: "gaana chalao" },
      { role: "assistant", content: '{"intent": "none"}' },
      { role: "user", content: "do gaadiyon ki takkar ho gayi" },
      { role: "assistant", content: '{"intent": "confirm_crash"}' },
      { role: "user", content: "bhai madad chahiye, chot lagi hai" },
      { role: "assistant", content: '{"intent": "help"}' },
      { role: "user", content: "aage rasta kaisa hai" },
      { role: "assistant", content: '{"intent": "ahead"}' },
      { role: "user", content: t },
    ],
    // A driver is waiting: 4 s, then the rules (cue words) or the buttons.
    { maxTokens: 20, temperature: 0, json: true, timeoutMs: 4000 },
  );
  const ai = r?.content;
  if (!ai) return onlyCue(t);
  try {
    const j = JSON.parse(ai.slice(ai.indexOf("{"), ai.lastIndexOf("}") + 1)) as { intent?: string };
    const label = String(j.intent ?? "").toLowerCase() as Exclude<Intent, "visibility">;
    if (label in INTENT_CUES && INTENT_CUES[label].test(t)) return { intent: label, by: "model" };
    return onlyCue(t); // the words do not back the label: one clear cue still counts, else nothing
  } catch {
    return onlyCue(t);
  }
}

/** The intent when exactly one cue family is in the words (ignoring "aage", which goes with everything). */
function onlyCue(t: string): { intent: Intent; by: "rules" } | null {
  const hits = (Object.keys(INTENT_CUES) as Exclude<Intent, "visibility">[]).filter((k) => INTENT_CUES[k].test(t));
  const strong = hits.length > 1 ? hits.filter((k) => k !== "ahead") : hits;
  return strong.length === 1 ? { intent: strong[0], by: "rules" } : null;
}

// ---------- 4. The Setu agent ----------


/** The tools run here, on the server's own data. Only propose_patrol changes anything, and only as a proposal. */
export async function runTool(w: World, name: string, args: Record<string, unknown>, metars?: Metar[]): Promise<unknown> {
  const st = w.publicState();
  switch (name) {
    case "road_status": {
      const counts: Record<string, number> = {};
      for (const s of st.snapshot.signals) counts[s.state] = (counts[s.state] ?? 0) + 1;
      const red = st.snapshot.signals.filter((s) => s.state === "danger" || s.state === "hold").map((s) => `km ${s.kmStart}-${s.kmEnd} ${s.dir}`);
      return { corridor: w.corridor.name, fogWatch: st.fogWatchActive, blocks: counts, redOrHold: red.slice(0, 12), openDecisions: st.proposals.filter((p) => p.status === "open").map((p) => p.text), activeAlerts: st.broadcasts.filter((b) => st.serverTime < b.expires).length };
    }
    case "block": {
      const km = Number(args.km), dir = args.dir === "down" ? "down" : "up";
      const s = st.snapshot.signals.find((x) => x.dir === dir && km >= x.kmStart && km < x.kmEnd);
      return s ? { km: `${s.kmStart}-${s.kmEnd}`, dir, state: s.state, reason: s.reason, visibilityM: s.visM, maxKmh: s.maxKmh } : { error: "No block at that km" };
    }
    case "speed_hotspots":
      return st.hotspots.top.map((h) => ({ km: `${h.kmStart}-${h.kmEnd}`, dir: h.dir, overPct: Math.round((100 * h.overSecs) / h.secs), limit: h.reason }));
    case "recent_reports":
      return st.readings.slice(-10).map((r) => ({ source: r.source, kind: r.kind, km: r.km, dir: r.dir, visM: r.visM ?? null, minutesAgo: Math.round((st.serverTime - r.at) / 60_000) }));
    case "fog_forecast": {
      const obs = metars ?? (await fetchMetars().catch(() => []));
      const r = fogRisk(obs, istHourNow());
      return { forecast: r.forecast, findings: r.evidence };
    }
    case "propose_patrol": {
      const p = w.proposePatrol(Number(args.km), args.dir === "down" ? "down" : "up", String(args.reason ?? "").slice(0, 240), ["Setu agent"]);
      return p ? { proposed: true, id: p.id, note: "Waiting for the officer" } : { proposed: false, note: "Not proposed: outside the corridor or already open" };
    }
    default:
      return { error: "Unknown tool" };
  }
}

export interface AgentAnswer {
  answer: string;
  by: "model" | "rules";
  /** Which tools the agent used, in order, so the officer can see what it looked at. */
  used: string[];
  /** Why the rules answered although a model replied. */
  note?: string;
}

/** Which language the officer asked in, so the answer comes back in the same one. */
export function questionLanguage(q: string): "hi" | "hinglish" | "en" {
  if (/[\u0900-\u097F]/.test(q)) return "hi";
  if (/\b(kahan|kya|kaise|kaisa|hai|hain|bhej|bhejun|kitne|kitna|kaun|abhi|aage|batao|kyon|kyun|lagaun|chahiye)\b/i.test(q)) return "hinglish";
  return "en";
}

/** Every "km N" the answer names must be within 1 km of a km in the facts; otherwise the answer is not used. */
export function kmClaimsSupported(answer: string, factKms: number[]): boolean {
  for (const m of answer.matchAll(/km\s*(\d{1,3}(?:\.\d)?)(?:\s*[-–]\s*(\d{1,3}(?:\.\d)?))?/gi)) {
    for (const g of [m[1], m[2]]) {
      if (g == null) continue;
      const k = Number(g);
      if (!factKms.some((f) => Math.abs(f - k) <= 1)) return false;
    }
  }
  return true;
}

/** The rules' choice of where a patrol should go: a stopped vehicle first, then the worst speeding stretch, then the longest gap in reports. */
function patrolPick(w: World): { km: number; dir: "up" | "down"; why: string } | null {
  const st = w.publicState();
  const red = st.snapshot.signals.find((x) => x.state === "danger" || x.state === "hold");
  if (red) return { km: (red.kmStart + red.kmEnd) / 2, dir: red.dir, why: `km ${red.kmStart}-${red.kmEnd} is ${red.state === "hold" ? "on hold" : "red"}: ${red.reason}. A patrol there confirms it and can clear it.` };
  const hot = st.hotspots.top.find((h) => h.secs > 0 && h.overSecs / h.secs >= 0.1);
  if (hot) return { km: (hot.kmStart + hot.kmEnd) / 2, dir: hot.dir, why: `Drivers break the limit most at km ${hot.kmStart}-${hot.kmEnd}: ${Math.round((100 * hot.overSecs) / hot.secs)}% of moving time over the ${hot.reason}.` };
  let gap: { dir: "up" | "down"; km: number; len: number } | null = null;
  for (const dir of ["up", "down"] as const) {
    let run = 0;
    for (const b of st.snapshot.signals.filter((x) => x.dir === dir)) {
      run = b.state === "nodata" ? run + 1 : 0;
      if (run > (gap?.len ?? 0)) gap = { dir, km: b.kmStart - (run - 1) / 2, len: run };
    }
  }
  if (gap && gap.len >= 3) return { km: gap.km, dir: gap.dir, why: `${gap.len} km in a row have no fresh report; one patrol report there turns them from grey into a real signal.` };
  return null;
}

/**
 * The officer asks in plain words ("Where should patrol go?", "Patrol kahan bhejun?"). A small model
 * that runs on a laptop is not reliable at choosing tools or at numbers, so the work is split:
 *  - the code gathers the facts with the same read-only tools, every time, and the rules choose any patrol;
 *  - the model writes two or three sentences from those facts, in the officer's language;
 *  - the answer is used only if every km it names is in the facts; otherwise the rules answer.
 */
export async function askAgent(w: World, question: string, opts: { metars?: Metar[]; maxSteps?: number; useModel?: boolean } = {}): Promise<AgentAnswer> {
  const q = question.slice(0, 300);
  const lang = questionLanguage(q);
  const wantsPatrol = /patrol|गश्त|पेट्रोल|police|pcr|kahan bhej|where.*send/i.test(q);
  const wantsFog = /fog|dhund|धुंध|kohr|visib|mausam|weather|forecast/i.test(q);
  const wantsRisk = /risk|assess|khatra|खतरा|hazard|why|kyon|kyun|fusion|situation|halat/i.test(q);

  // 1. Facts, from the tools.
  const used = ["road_status", "speed_hotspots", "recent_reports"];
  const status = (await runTool(w, "road_status", {})) as { fogWatch: boolean; blocks: Record<string, number>; redOrHold: string[]; openDecisions: string[]; activeAlerts: number };
  const hotspots = (await runTool(w, "speed_hotspots", {})) as { km: string; dir: string; overPct: number; limit: string }[];
  const reports = (await runTool(w, "recent_reports", {})) as { source: string; kind: string; km: number; dir: string; visM: number | null; minutesAgo: number }[];
  const st = w.publicState();
  const redBlocks = st.snapshot.signals
    .filter((s) => s.state === "danger" || s.state === "hold")
    .slice(0, 6)
    .map((s) => ({ km: `${s.kmStart}-${s.kmEnd}`, towards: w.corridor.dirNames?.[s.dir] ?? s.dir, state: s.state === "hold" ? "hold" : "red", why: s.reason, maxKmh: s.maxKmh }));
  let forecast: unknown = undefined;
  if (wantsFog) {
    used.push("fog_forecast");
    forecast = await runTool(w, "fog_forecast", {}, opts.metars);
  }
  const pick = wantsPatrol ? patrolPick(w) : null;
  // Cross-modal synthesis from the same facts (rules only here: the agent's own answer is the model's turn).
  const fusion = wantsRisk ? await fusionBrief(w, { metars: opts.metars, useModel: false }) : null;
  if (fusion) used.push("fusion");
  const facts = {
    road: w.corridor.name,
    fogWatch: status.fogWatch,
    blockCounts: status.blocks,
    redOrHoldBlocks: redBlocks,
    speedingHotspots: hotspots.slice(0, 3),
    latestReports: reports.slice(-5),
    openDecisions: status.openDecisions.slice(0, 3),
    activePublicAlerts: status.activeAlerts,
    ...(forecast ? { fogForecast: forecast } : {}),
    ...(fusion ? { corridorRisk: { agreement: fusion.agreement.label, inputs: fusion.modalities.map((m) => `${m.label}: ${m.status} (${m.detail})`) } } : {}),
    ...(pick ? { patrolChoiceByRules: { km: Math.round(pick.km * 10) / 10, towards: w.corridor.dirNames?.[pick.dir] ?? pick.dir, why: pick.why } } : {}),
  };
  const factKms = [
    ...st.snapshot.signals.flatMap((s) => [s.kmStart, s.kmEnd]).filter((k) => k >= 0),
    ...reports.map((r) => r.km),
    ...(pick ? [pick.km] : []),
  ];
  // Only kms that carry information: red blocks, hotspots, reports, the patrol choice.
  const infoKms = [
    ...st.snapshot.signals.filter((s) => s.state !== "nodata").flatMap((s) => [s.kmStart, s.kmEnd]),
    ...hotspots.flatMap((h) => h.km.split("-").map(Number)),
    ...reports.map((r) => r.km),
    ...(pick ? [pick.km] : []),
  ];

  // 2. Any patrol is the rules' choice, proposed for a person to approve.
  let proposed = false;
  if (pick) {
    proposed = !!w.proposePatrol(pick.km, pick.dir, pick.why, ["Rules: stopped vehicles first, then speeding hotspots, then gaps in reports"], "rules");
    used.push("propose_patrol");
  }

  // Small open models write poor Hindi in Devanagari (tested with Qwen 2.5 1.5B and 3B), so a question in
  // Devanagari gets the rules' answer in Hindi, from the same facts.
  if (lang === "hi") {
    const toward = (d: string) => (d === "up" ? "→" : "←");
    const hi = [
      `फ़ॉग वॉच ${status.fogWatch ? "चालू" : "बंद"}। ${status.blocks.danger ?? 0} लाल, ${status.blocks.slow ?? 0} धीमे, ${status.blocks.nodata ?? 0} ब्लॉक में ताज़ा जानकारी नहीं।`,
      redBlocks.length ? `लाल या होल्ड: ${redBlocks.slice(0, 3).map((b) => `km ${b.km} (${b.towards} की ओर)`).join(", ")}।` : "",
      hotspots.length ? `सबसे ज़्यादा ओवर-स्पीड: km ${hotspots[0].km} ${toward(hotspots[0].dir)}, ${hotspots[0].overPct}% समय सीमा से ऊपर।` : "",
      wantsPatrol ? (pick ? `पेट्रोल: km ${pick.km.toFixed(1)} ${toward(pick.dir)} भेजें।${proposed ? " प्रस्ताव ऊपर आपकी मंज़ूरी के लिए है।" : ""}` : "अभी किसी एक जगह पेट्रोल की ज़्यादा ज़रूरत नहीं।") : "",
    ];
    return { answer: hi.filter(Boolean).join(" "), by: "rules", used };
  }

  // 3. The model writes; the fact check decides whether its words are used.
  const langLine = lang === "hinglish" ? "Answer in Hinglish: simple Hindi written in English letters." : "Answer in English.";
  const r = opts.useModel === false ? null : await chat(
    [
      {
        role: "system",
        content: `You are the Setu agent in a highway control room in India. Answer the officer in two or three short sentences. ${langLine} Use only the FACTS below; copy km numbers exactly from them and never invent one. If the facts include patrolChoiceByRules, recommend exactly that place in plain words (never write the key name) and say a proposal is waiting for approval. You cannot change a signal.\nFACTS: ${JSON.stringify(facts)}`,
      },
      { role: "user", content: q },
    ],
    { maxTokens: 160, temperature: 0.1 },
  );
  const text = r?.content?.trim();
  // A code name from the facts (camelCase, snake_case) in the reply means the model copied a key, not a fact.
  const leaksKey = !!text && /\b[a-z]+[A-Z][A-Za-z]*\b|\b[a-z]+_[a-z_]+\b/.test(text);
  if (text && !leaksKey && kmClaimsSupported(text, infoKms.length ? infoKms : factKms) && (!pick || text.includes(String(Math.round(pick.km))) || text.includes(pick.km.toFixed(1)))) {
    return { answer: text, by: "model", used };
  }

  // 4. The rules answer with the same facts.
  const hs = hotspots;
  const parts = [
    fusion ? `${fusion.agreement.label}. ${fusion.corridorRiskBrief}` : "",
    `Fog watch ${status.fogWatch ? "on" : "off"}; ${status.blocks.danger ?? 0} red, ${status.blocks.slow ?? 0} slow, ${status.blocks.nodata ?? 0} without a fresh report.`,
    redBlocks.length ? `Red or hold: ${redBlocks.slice(0, 3).map((b) => `km ${b.km} towards ${b.towards} (${b.why})`).join("; ")}.` : "",
    hs.length ? `Most speeding: km ${hs[0].km} ${hs[0].dir === "up" ? "→" : "←"}, ${hs[0].overPct}% of moving time over the ${hs[0].limit}.` : "",
    status.openDecisions.length ? `${status.openDecisions.length} decision${status.openDecisions.length > 1 ? "s" : ""} waiting.` : "",
    wantsPatrol ? (pick ? `Patrol: km ${pick.km.toFixed(1)} ${pick.dir === "up" ? "→" : "←"}. ${pick.why}${proposed ? " Proposal waiting above for you." : ""}` : "No place needs a patrol more than another right now.") : "",
  ];
  return { answer: parts.filter(Boolean).join(" "), by: "rules", used, ...(text ? { note: "The model's answer did not pass the fact check, so the rules answered." } : {}) };
}


// ---------- 5. Natural-language triage (drivers and roadside posts) ----------

/**
 * Free Hinglish → one structured intent, the metres if any, and a confidence.
 * 1. The rules (packages/brain, triage.ts) answer first, in well under a millisecond. A fixed SMS code
 *    or clear cue words end it there.
 * 2. Only an ambiguous message goes to the model, with a short limit; when the model is known to be
 *    down or busy it is not asked at all, so the rules' answer comes back at once.
 * 3. The model's label stands only if the message's own cue words back it, and its metres only if the
 *    words give the same number. A wrong "vehicle stopped" warns every driver behind.
 */
export async function triage(text: string, opts: { timeoutMs?: number } = {}): Promise<Triage & { ms: number }> {
  const t0 = performance.now();
  const t = text.slice(0, 300);
  const rules = triageRules(t);
  const done = (x: Triage) => ({ ...x, ms: Math.round((performance.now() - t0) * 10) / 10 });
  // Model busy (one request at a time) or off: the rules' answer at once, never a queue.
  if (rules.by === "code" || rules.confidence >= 0.85 || !llmConfig.on || llmBusy()) return done(rules);
  const hasCue = Object.values(TRIAGE_CUES).some((re) => re.test(t));
  if (!hasCue) return done(rules); // nothing a label could rest on
  const r = await chat(
    [
      {
        role: "system",
        content: `You triage a message to a road-safety service in India (Hindi, Hinglish or English). Reply with JSON only: {"intent": LABEL, "visibilityEst": metres or null}.
LABEL is exactly one of: ${TRIAGE_INTENTS.join(", ")}.
STOPPED_VEHICLE_AND_FOG = a vehicle is stopped or broken down AND it is hard to see. FOG = visibility only. CLEAR = it is clear. CRASH = an accident. HELP = someone needs help. UNKNOWN = anything else. Never guess metres the message does not say.`,
      },
      { role: "user", content: "aage truck kharab khada hai aur kuch dikh nahi raha" },
      { role: "assistant", content: '{"intent": "STOPPED_VEHICLE_AND_FOG", "visibilityEst": 20}' },
      { role: "user", content: "gaana chalao" },
      { role: "assistant", content: '{"intent": "UNKNOWN", "visibilityEst": null}' },
      { role: "user", content: t },
    ],
    { maxTokens: 40, temperature: 0, json: true, timeoutMs: opts.timeoutMs ?? 4000 },
  );
  const ai = r?.content;
  if (!ai) return done(rules);
  try {
    const j = JSON.parse(ai.slice(ai.indexOf("{"), ai.lastIndexOf("}") + 1)) as { intent?: string; visibilityEst?: unknown };
    const intent = String(j.intent ?? "") as TriageIntent;
    if (!TRIAGE_INTENTS.includes(intent) || intent === "UNKNOWN") return done(rules);
    const backed: Record<TriageIntent, boolean> = {
      STOPPED_VEHICLE_AND_FOG: (TRIAGE_CUES.stopped.test(t) || TRIAGE_CUES.crash.test(t)) && TRIAGE_CUES.fog.test(t),
      STOPPED_VEHICLE: TRIAGE_CUES.stopped.test(t),
      CRASH: TRIAGE_CUES.crash.test(t),
      FOG: TRIAGE_CUES.fog.test(t),
      CLEAR: TRIAGE_CUES.fog.test(t) || /saaf|साफ|clear/i.test(t),
      HELP: TRIAGE_CUES.help.test(t),
      UNKNOWN: false,
    };
    if (!backed[intent]) return done(rules);
    const words = visibilityFromWords(t);
    const visibilityEst = typeof j.visibilityEst === "number" && words != null && Math.abs(j.visibilityEst - words) <= 5 ? words : rules.visibilityEst;
    return done({ intent, visibilityEst, confidence: 0.75, by: "model" });
  } catch {
    return done(rules);
  }
}

// ---------- 6. Multi-modal fusion: four kinds of evidence, one brief ----------

export type ModalityKey = "weather" | "vision" | "kinematics" | "human";
export interface Modality {
  key: ModalityKey;
  label: string;
  /** "elevated": this input sees rising risk; "normal": it looked and sees none; "no_data": nothing to go on. */
  status: "elevated" | "normal" | "no_data";
  detail: string;
}
export interface Fusion {
  modalities: Modality[];
  agreement: { agree: number; of: number; label: string };
  /** agree / of: how many of the inputs that have data see rising risk. Not a probability. */
  aiConfidence: number;
  corridorRiskBrief: string;
  by: "model" | "rules";
  note?: string;
  /** Speeds never come from here: packages/brain's rules set every number a driver sees. */
  speedAuthority: string;
  at: number;
}

const WINDOW_MS = 20 * 60_000; // the same 20-minute life as any evidence

/** Gather the four inputs from the world (and the last airport weather), with the facts each rests on. */
export function fusionInputs(w: World, metars?: Metar[] | null): { modalities: Modality[]; numbers: number[]; kms: number[] } {
  const st = w.publicState();
  const now = st.serverTime;
  const numbers: number[] = [];
  const kms: number[] = [];
  const recent = st.readings.filter((r) => now - r.at < WINDOW_MS);
  const named = (km: number) => w.posts.find((p) => Math.abs(p.km - km) < 0.05)?.name;

  // 1. Predictive weather ML.
  const obs = metars ?? (lastWeather && Date.now() - lastWeather.at < 60 * 60_000 ? lastWeather.metars : null);
  let weather: Modality = { key: "weather", label: "Weather ML (fog forecaster)", status: "no_data", detail: "Airport weather not fetched yet" };
  if (obs && obs.length) {
    const r = fogRisk(obs, istHourNow());
    const top = [...r.forecast].sort((a, b) => b.p - a.p)[0];
    if (top) {
      const pct = Math.round(top.p * 100);
      numbers.push(pct);
      const why = top.drivers.filter((d) => d.contribution > 0).slice(0, 2).map((d) => d.label);
      for (const d of why) for (const m of d.matchAll(/\d+(?:\.\d+)?/g)) numbers.push(Number(m[0]));
      weather = { key: "weather", label: "Weather ML (fog forecaster)", status: r.risk ? "elevated" : "normal", detail: `${top.station}: ${pct}% chance of dense fog within 3 h${why.length ? ` (${why.join(", ")})` : ""}${r.risk && r.evidence.length ? `; ${r.evidence[0]}` : ""}` };
    } else weather = { ...weather, status: r.risk ? "elevated" : "normal", detail: r.evidence[0] ?? "Airport weather shows no fog" };
  }

  // 2. Edge computer vision: phone-camera readings, and frames refused for night or glare.
  const cam = recent.filter((r) => r.source === "phone_camera" && r.visM != null);
  const refused = w.cameraRefusals.filter((r) => now - r.at < WINDOW_MS);
  let vision: Modality = { key: "vision", label: "Edge CV (phone camera)", status: "no_data", detail: "No camera reading in the last 20 min" };
  if (cam.length) {
    const worst = cam.reduce((a, b) => (b.visM! < a.visM! ? b : a));
    numbers.push(worst.visM!, cam.length);
    kms.push(worst.km);
    const beta = (3 / worst.visM!).toFixed(3);
    vision = { key: "vision", label: "Edge CV (phone camera)", status: worst.visM! < 200 ? "elevated" : "normal", detail: `${cam.length} reading${cam.length > 1 ? "s" : ""}; lowest ${worst.visM} m at km ${worst.km} (β ≈ ${beta} per m)${refused.length ? `; ${refused.length} frame${refused.length > 1 ? "s" : ""} refused (${[...new Set(refused.map((r) => r.flag))].join(", ")})` : ""}` };
    numbers.push(Number(beta), refused.length);
  } else if (refused.length) {
    numbers.push(refused.length);
    vision = { ...vision, detail: `Camera blind: ${refused.length} frame${refused.length > 1 ? "s" : ""} refused (${[...new Set(refused.map((r) => r.flag))].join(", ")}); drivers answer by voice` };
  }

  // 3. Telematics and kinematics: virtual tail-light closures and hard-stop (auto-flare) clusters.
  const pos = [...w.positions.values()];
  const closures: { km: number; tti: number }[] = [];
  for (const me of pos) {
    const sig = st.snapshot.signals.find((s) => s.dir === me.dir && me.km >= s.kmStart && me.km < s.kmEnd);
    const a = virtualTailLight(me, pos, sig?.visM ?? null, now);
    if (a && a.closingKmh > 0) closures.push({ km: me.km, tti: Math.round(a.distanceM / (a.closingKmh / 3.6)) });
  }
  const flares = recent.filter((r) => r.source === "auto_flare");
  const flareKms = [...new Set(flares.map((r) => Math.round(r.km)))];
  let kin: Modality = { key: "kinematics", label: "Telematics (closing speed, hard stops)", status: pos.length ? "normal" : "no_data", detail: pos.length ? `${pos.length} vehicles tracked; no closing hazard, no hard stops` : "No vehicles on the road" };
  if (closures.length || flares.length) {
    const c = closures.sort((a, b) => a.tti - b.tti)[0];
    const parts: string[] = [];
    if (c) { parts.push(`${closures.length} tail-light warning${closures.length > 1 ? "s" : ""}, closest ${c.tti} s to impact near km ${Math.round(c.km)}`); numbers.push(closures.length, c.tti); kms.push(Math.round(c.km)); }
    if (flares.length) { parts.push(`hard stops at km ${flareKms.join(", ")}`); kms.push(...flareKms); }
    kin = { ...kin, status: "elevated", detail: parts.join("; ") };
  }

  // 4. The human sensor network: roadside posts by SMS and drivers by voice, with trust.
  const human = recent.filter((r) => r.source === "roadside_post" || r.source === "driver_voice");
  let hum: Modality = { key: "human", label: "Human sensors (roadside posts, drivers)", status: "no_data", detail: "No post or driver report in the last 20 min" };
  if (human.length) {
    const senders = new Set(human.map((r) => r.senderId)).size;
    const bad = human.filter((r) => r.kind === "stopped" || (r.kind === "visibility" && (r.visM ?? 1000) < 200));
    const say = bad.slice(-3).map((r) => {
      const km = Math.round(r.km * 10) / 10;
      kms.push(km);
      if (r.visM != null) numbers.push(r.visM);
      const who = r.source === "roadside_post" ? named(r.km) ?? "a roadside post" : "a driver";
      return `${who} reports ${r.kind === "stopped" ? "a stopped vehicle" : `${r.visM} m`} at km ${km}`;
    });
    numbers.push(senders);
    hum = { key: "human", label: "Human sensors (roadside posts, drivers)", status: bad.length ? "elevated" : "normal", detail: `${say.length ? say.join("; ") : "Reports say the road is clear"} (${senders} independent sender${senders > 1 ? "s" : ""}, medium trust each; two agree to confirm)` };
  }
  return { modalities: [weather, vision, kin, hum], numbers, kms };
}

/** The first clause of a detail, splitting on ";" only outside brackets so a note in brackets stays whole. */
function firstClause(detail: string): string {
  let depth = 0;
  for (let i = 0; i < detail.length; i++) {
    const c = detail[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ";" && depth === 0) return detail.slice(0, i);
  }
  return detail;
}

const SHORT: Record<ModalityKey, string> = { weather: "Weather ML", vision: "Camera CV", kinematics: "Physics", human: "SMS/driver sensors" };

/** Every number in the text must be one the facts carry (within 1), or the text is not used. */
export function numbersSupported(text: string, allowed: number[]): boolean {
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) {
    const n = Number(m[0]);
    if (!allowed.some((a) => Math.abs(a - n) <= Math.max(1, Math.abs(a) * 0.01))) return false;
  }
  return true;
}

/**
 * Cross-modal risk synthesis. The rules count which inputs agree and write the brief; the model may
 * reword it as JSON, and its words are used only if they are at most two sentences, name no speed,
 * and every km and number in them is one the facts carry. Speeds stay with packages/brain.
 */
export async function fusionBrief(w: World, opts: { metars?: Metar[] | null; useModel?: boolean; timeoutMs?: number } = {}): Promise<Fusion> {
  const { modalities, numbers, kms } = fusionInputs(w, opts.metars);
  const withData = modalities.filter((m) => m.status !== "no_data");
  const up = modalities.filter((m) => m.status === "elevated");
  const agreement = {
    agree: up.length,
    of: withData.length,
    label: withData.length === 0 ? "No input has data yet" : up.length === 0 ? `0/${withData.length} inputs see rising risk` : `${up.length}/${withData.length} inputs agree: ${up.map((m) => SHORT[m.key]).join(" + ")}`,
  };
  const st = w.publicState();
  const red = st.snapshot.signals.filter((s) => s.state === "danger" || s.state === "hold").length;
  const slow = st.snapshot.signals.filter((s) => s.state === "slow").length;
  numbers.push(up.length, withData.length, red, slow);
  const rules =
    (up.length
      ? `Risk is rising on ${up.length} of ${withData.length} inputs: ${up.map((m) => firstClause(m.detail)).join("; ")}.`
      : withData.length
        ? `No input sees rising risk (${withData.map((m) => SHORT[m.key]).join(", ")} checked).`
        : "No input has data yet: no weather, camera, vehicle or human report.") +
    ` The rules hold the speeds: ${red} block${red === 1 ? "" : "s"} red or on hold, ${slow} slow, fog watch ${st.fogWatchActive ? "on" : "off"}.`;
  const base: Fusion = { modalities, agreement, aiConfidence: withData.length ? Math.round((100 * up.length) / withData.length) / 100 : 0, corridorRiskBrief: rules, by: "rules", speedAuthority: "packages/brain rules (stopping-sight physics, 40 → 30 → 20 step-down)", at: st.serverTime };
  if (opts.useModel === false || !llmStatus().on) return base;
  const r = await chat(
    [
      {
        role: "system",
        content: `You brief a highway control-room officer in India. From the FACTS, write why corridor risk is or is not rising, combining the inputs. Reply with JSON only: {"corridorRiskBrief": "at most two sentences"}. Start with the inputs that see rising risk and what they report. Use exact counts, never "multiple" or "several". Use only numbers and km that appear in the FACTS. Never state a speed limit: the rules set speeds.\nFACTS: ${JSON.stringify({
          risingRisk: up.map((m) => `${SHORT[m.key]}: ${m.detail}`),
          normal: modalities.filter((m) => m.status === "normal").map((m) => `${SHORT[m.key]}: ${m.detail}`),
          noData: modalities.filter((m) => m.status === "no_data").map((m) => SHORT[m.key]),
          agreement: agreement.label,
          redOrHoldBlocks: red,
          slowBlocks: slow,
          fogWatch: st.fogWatchActive,
        })}`,
      },
      { role: "user", content: "Corridor risk brief." },
    ],
    { maxTokens: 140, temperature: 0.1, json: true, timeoutMs: opts.timeoutMs ?? 15_000 },
  );
  const ai = r?.content;
  if (!ai) return base;
  try {
    const j = JSON.parse(ai.slice(ai.indexOf("{"), ai.lastIndexOf("}") + 1)) as { corridorRiskBrief?: unknown };
    const text = String(j.corridorRiskBrief ?? "").trim();
    const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean).length;
    const factKms = [...kms, ...st.snapshot.signals.filter((s) => s.state !== "nodata").flatMap((s) => [s.kmStart, s.kmEnd])];
    // A brief that calls an input missing when it has data is wrong, however well worded.
    const MISSING = /(no|not|without|lack|missing|unavailable)[^.]{0,40}(data|input|report|reading)|not providing/i;
    const NAMES: Record<ModalityKey, RegExp> = { weather: /weather|forecast/i, vision: /camera|vision|cv\b/i, kinematics: /kinematic|physics|vehicle|telematic|traffic/i, human: /human|post|sms|driver/i };
    const wrongGap = MISSING.test(text) && modalities.some((m) => m.status !== "no_data" && text.split(/(?<=[.!?])\s+/).some((sen) => MISSING.test(sen) && NAMES[m.key].test(sen)));
    // The facts carry exact counts; "multiple" or "several" is where a small model exaggerates.
    const vague = /\b(multiple|several|many|numerous|various)\b/i.test(text);
    if (text && !wrongGap && !vague && sentences <= 2 && text.length <= 360 && !/km\s*\/\s*h|kmph|speed limit/i.test(text) && kmClaimsSupported(text, factKms.length ? factKms : [-99]) && numbersSupported(text.replace(/km\s*\d+(\.\d+)?/gi, ""), numbers))
      return { ...base, corridorRiskBrief: text, by: "model" };
    return { ...base, note: "The model's brief did not pass the fact check, so the rules wrote it." };
  } catch {
    return { ...base, note: "The model did not reply in JSON, so the rules wrote it." };
  }
}
