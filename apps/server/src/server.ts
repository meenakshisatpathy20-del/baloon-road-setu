import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { chainage, CORRIDORS, pointAtKm, terrainOf, directionOf, distanceAheadM, limitHere, locate, OFF_ROAD_M, postedNow, roundDist, type Chainage, type Dir, type Lang, L, LANGS, type RoadLine, type VehicleKind } from "@roadsetu/brain";
import { SCHOOLS } from "./schools.js";
import { askAgent, fogBriefing, fusionBrief, refreshWeather, shiftSummary, triage, understand, type Fusion } from "./agents.js";
import { aiHealth } from "./llm.js";
import { DEMO_SEASONS, liveWeather, runCrew, waypointAt } from "./crew.js";
import { llmConfig, llmStatus } from "./llm.js";
import { FleetSim, foggyMorning, ruralNight, ScenarioRunner } from "./sim.js";
import { ALERT_SOP, FEEDBACK_ISSUES, World, type WorldState } from "./world.js";

/** Ids of offline-queued reports already applied, so a resync never counts one twice. */
const seenQueued = new Set<string>();
import { applyPayment, boardFrame, boardHeartbeat, boardList, boardText, charge, createFleet, createOrder, fleetByKey, fleetView, PACKS, SANDBOX_VPA, sandboxGatewayEvent, tripReward, claimReward, wallet, REWARD, leaderboard, noteSync, syncStats } from "./devices.js";

const PORT = Number(process.env.PORT ?? 8080);
const WEB_DIST = resolve(fileURLToPath(new URL("../../web/dist", import.meta.url)));
const MAX_WORLDS = 60;

/**
 * The real road line for GPS mode, one per corridor: the OpenStreetMap centrelines shipped in road/
 * (ROAD_FILE replaces the expressway line with another one, such as the road authority's own survey).
 */
const roadFile = (name: string) => resolve(fileURLToPath(new URL(`../road/${name}`, import.meta.url)));
const ROAD_FILES: Record<string, string> = {
  "yamuna-mathura": process.env.ROAD_FILE ?? roadFile("yamuna-osm.json"),
  "rural-sugar-belt": roadFile("rural-osm.json"),
};
const roads = new Map<string, { line: RoadLine; ch: Chainage }>();
for (const [corridorId, file] of Object.entries(ROAD_FILES)) {
  if (!existsSync(file)) continue;
  try {
    const line = JSON.parse(readFileSync(file, "utf8")) as RoadLine;
    const ch = chainage(line);
    roads.set(corridorId, { line, ch });
    console.log(`Road line ${line.id}: ${(ch.lengthM / 1000).toFixed(1)} km from ${line.source}`);
  } catch (e) {
    console.warn(`Road line ${file} not loaded: ${(e as Error).message}`);
  }
}
const road = roads.get("yamuna-mathura") ?? null;
/** Last GPS km per phone, to tell the carriageway when the heading is unknown. */
const lastGpsKm = new Map<string, number>();

/** Simple per-address rate limit for paid calls (voice, AI). */
const hits = new Map<string, { n: number; t: number }>();
function limited(req: IncomingMessage, key: string, perMin: number): boolean {
  const k = `${key}:${citizenId(req)}`;
  const now = Date.now();
  const h = hits.get(k);
  if (!h || now - h.t > 60_000) { hits.set(k, { n: 1, t: now }); return false; }
  h.n++;
  return h.n > perMin;
}
const IDLE_MS = 30 * 60_000;

interface Entry {
  /** Code that toll staff, patrol and camera operators must send. Citizens report without it, as medium trust. */
  staffCode: string;
  world: World;
  sim: FleetSim;
  runner: ScenarioRunner;
}
const worlds = new Map<string, Entry>();

/**
 * Texts to roadside posts. A pilot sets SMS_OUTBOUND_URL to its SMS gateway, which receives
 * POST {to, text}; without it the text is only shown in the control room's outbox.
 */
async function sendSms(phone: string, text: string): Promise<boolean> {
  const url = process.env.SMS_OUTBOUND_URL;
  if (!url) return false;
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(process.env.SMS_OUTBOUND_KEY ? { authorization: `Bearer ${process.env.SMS_OUTBOUND_KEY}` } : {}) }, body: JSON.stringify({ to: phone, text }), signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

function createWorld(id: string, corridorId = "yamuna-mathura"): Entry {
  const world = new World(id, corridorId);
  world.sendSms = sendSms;
  const sim = new FleetSim(world, corridorId === "yamuna-mathura" ? 70 : 30);
  sim.start(1000);
  const staffCode = id === "public" ? process.env.STAFF_CODE ?? "setu-1033" : String(Math.floor(1000 + Math.random() * 9000));
  const e = { staffCode, world, sim, runner: new ScenarioRunner() };
  // The rural road has no toll plaza, camera or patrol: example roadside posts stand in for the ones
  // the road authority registers (each texts from a basic phone). Marked as examples everywhere.
  const EXAMPLE_POSTS: Record<string, [string, number, string][]> = {
    "rural-sugar-belt": [
      ["Banat school gate", 3.6, "9000000101"],
      ["Butrara panchayat office", 10.2, "9000000102"],
      ["Petrol pump, km 18", 18.1, "9000000103"],
      ["Highway dhaba, km 27", 27.4, "9000000104"],
      ["PHC, near Muzaffarnagar", 35.8, "9000000105"],
    ],
    "khandala-ghat": [
      ["Khandala ghat police post", 9, "9000000401"],
      ["Food court, km 4", 4, "9000000402"],
    ],
    "jaisalmer-desert": [
      ["Dhaba, km 18", 18, "9000000501"],
      ["Petrol pump, km 36", 36, "9000000502"],
      ["Chandhan panchayat office", 54, "9000000503"],
    ],
    "manali-atal": [
      ["Palchan dhaba", 10, "9000000301"],
      ["Solang taxi stand", 14, "9000000302"],
      ["Dhundi road maintenance camp", 22, "9000000303"],
    ],
  };
  for (const [name, km, phone] of EXAMPLE_POSTS[corridorId] ?? []) world.registerPost({ name, km, phone, example: true });
  // Schools along the road (real ones from OpenStreetMap where mapped; phones are placeholders until the district registers them).
  for (const s of SCHOOLS[corridorId] ?? []) world.registerSchool(s);
  worlds.set(id, e);
  return e;
}

function getWorld(id: string | null | undefined): Entry | null {
  const e = worlds.get(id || "public");
  if (e) e.world.lastTouched = Date.now();
  return e ?? null;
}

/** For the public world: when the replay started and when the next one starts, so a visitor is never surprised by a reset. */
function replayInfo(e: { runner: ScenarioRunner; world: World }) {
  return e.world.id === "public" && process.env.PUBLIC_REPLAY !== "off" ? { startedAt: e.runner.startedAt, everyMs: PUBLIC_REPLAY_MS } : null;
}
const PUBLIC_REPLAY_MS = 120_000;

/**
 * Restarts must not erase the road: every world that changed is written to disk every 10 s and on
 * shutdown, and restored on start if it is less than 30 minutes old (older evidence has expired).
 */
const STATE_DIR = process.env.STATE_DIR ?? resolve(fileURLToPath(new URL("../data/state", import.meta.url)));
const STATE_MAX_AGE_MS = 30 * 60_000;
const savedVersion = new Map<string, number>();
function saveWorlds(all = false) {
  mkdirSync(STATE_DIR, { recursive: true });
  for (const [id, e] of worlds) {
    if (!all && savedVersion.get(id) === e.world.version) continue;
    const file = resolve(STATE_DIR, `${id}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify({ staffCode: e.staffCode, state: e.world.saveState() }));
    renameSync(`${file}.tmp`, file);
    savedVersion.set(id, e.world.version);
  }
}
function restoreWorlds() {
  if (!existsSync(STATE_DIR)) return;
  for (const f of readdirSync(STATE_DIR).filter((x) => /^[\w-]+\.json$/.test(x))) {
    const id = f.slice(0, -5);
    try {
      const { staffCode, state } = JSON.parse(readFileSync(resolve(STATE_DIR, f), "utf8")) as { staffCode: string; state: WorldState };
      if (Date.now() - state.savedAt > STATE_MAX_AGE_MS || (id === "public" && process.env.PUBLIC_REPLAY !== "off")) { unlinkSync(resolve(STATE_DIR, f)); continue; }
      const e = worlds.get(id) ?? createWorld(id, state.corridorId);
      if (id !== "public") e.staffCode = staffCode;
      e.world.loadState(state);
      console.log(`Restored world ${id}: ${state.readings.length} reports, ${state.broadcasts.length} alerts`);
    } catch (err) {
      console.warn(`Could not restore ${f}: ${(err as Error).message}`);
    }
  }
}

const pub = createWorld("public");
// A real deployment (no replay): the Crew watches the road on its own from the start.
if (process.env.PUBLIC_REPLAY === "off") pub.world.autoCrew = true;
/** The public world replays the foggy morning every 2 minutes, so a visitor never lands on an empty road. */
function replayPublic() {
  pub.sim.vehicles = pub.sim.vehicles.filter((v) => !v.id.includes("HERO"));
  pub.world.positions.delete("sim-truck-HERO");
  pub.world.reset();
  pub.runner.run(pub.world, pub.sim, foggyMorning(), 1);
}
if (process.env.PUBLIC_REPLAY !== "off") {
  replayPublic();
  setInterval(replayPublic, PUBLIC_REPLAY_MS);
}
/** Optional: check airport weather every N minutes and propose fog watch to the control room. */
const FOG_CHECK_MIN = Number(process.env.FOG_CHECK_MIN ?? 0);
if (FOG_CHECK_MIN > 0 && process.env.PUBLIC_REPLAY === "off")
  setInterval(() => fogBriefing(pub.world).catch((e) => console.warn(`fog check: ${(e as Error).message}`)), FOG_CHECK_MIN * 60_000);
function closeWorld(id: string, e: Entry) {
  e.sim.stop();
  e.runner.cancel();
  worlds.delete(id);
  savedVersion.delete(id);
  try { unlinkSync(resolve(STATE_DIR, `${id}.json`)); } catch { /* never saved */ }
}
setInterval(() => {
  for (const [id, e] of worlds) {
    if (id !== "public" && Date.now() - e.world.lastTouched > IDLE_MS) closeWorld(id, e);
  }
}, 60_000);

/** One Setu Crew run on a world: a demo season, live weather, or "off" to clear. */
async function crewRun(e: Entry, season: string): Promise<{ status: number; body: unknown }> {
  const w = e.world;
  if (season === "off") {
    w.clearDemo();
    w.setConditions([], ["rules", "agent"]);
    w.log("system", "Season conditions cleared");
    return { status: 200, body: { cleared: true } };
  }
  const demo = DEMO_SEASONS.find((d) => d.id === season);
  if (demo?.only && !demo.only.includes(terrainOf(w.corridor))) return { status: 400, body: { error: `${demo.label} does not happen on a ${terrainOf(w.corridor)} road` } };
  if (w.demoSeason && w.demoSeason !== demo?.id) w.clearDemo();
  let weather;
  if (demo) {
    w.demoSeason = demo.id;
    // A demo season sets fog watch to match its own weather: no "fog warning" on an icy or rainy demo road.
    const foggy = demo.weather(w.corridor).some((x) => x.visM != null && x.visM < 1000);
    if (w.fogWatchActive !== foggy) w.setFogWatch(foggy);
    for (const n of demo.notes(w.corridor)) if (!w.roadNotes.some((x) => x.text === n.text)) w.addNote(n.km, "up", n.text, `${n.from} (demo)`);
    weather = demo.weather(w.corridor);
  } else {
    const r = roads.get(w.corridor.id);
    try {
      weather = await liveWeather(w.corridor, (km) => (r ? pointAtKm(r.line, r.ch, km) : waypointAt(w.corridor, km)));
    } catch (err) {
      return { status: 502, body: { error: `Live weather not available: ${(err as Error).message}` } };
    }
    if (!weather.length) return { status: 502, body: { error: "No road line for live weather on this road" } };
  }
  w.log("system", `Setu Crew run: ${demo ? `${demo.label} (demo)` : "live weather"}`);
  const run = await runCrew(w, { weather, notes: w.roadNotes });
  w.lastCrew = run;
  w.lastAutoCrew = Date.now();
  w.log("system", `Setu Crew (${run.model}): ${run.applied.length} condition${run.applied.length === 1 ? "" : "s"} applied, ${run.blockedByGuard.length} blocked by the guard, ${run.actions.filter((a) => a.status === "proposed").length} action${run.actions.length === 1 ? "" : "s"} for approval`);
  return { status: 200, body: run };
}

/**
 * Nobody presses a button at 3 am. With automatic runs on, the Crew reads live weather every AUTO_CREW_MIN
 * minutes, and about 2 minutes after a new road report (a driver's words, a roadside post), so a pothole or a
 * flooded underpass is placed on the road without waiting for the officer. It still only proposes actions.
 */
const AUTO_CREW_MIN = Number(process.env.AUTO_CREW_MIN ?? 20);
const crewBusy = new Set<string>();
setInterval(() => {
  if (!llmConfig.on) return;
  const now = Date.now();
  for (const [id, e] of worlds) {
    const w = e.world;
    if (!w.autoCrew || w.demoSeason || crewBusy.has(id)) continue;
    const newReport = w.roadNotes.some((n) => n.at > w.lastAutoCrew && !n.from.endsWith("(demo)"));
    const due = now - w.lastAutoCrew > AUTO_CREW_MIN * 60_000 || (newReport && now - w.lastAutoCrew > 2 * 60_000);
    if (!due) continue;
    crewBusy.add(id);
    crewRun(e, "live")
      .then((r) => r.status !== 200 && w.log("system", `Automatic Crew run skipped: ${(r.body as { error?: string }).error ?? r.status}`))
      .catch((err) => console.warn(`auto crew ${id}: ${(err as Error).message}`))
      .finally(() => { w.lastAutoCrew = Date.now(); crewBusy.delete(id); });
  }
}, 30_000).unref();

/** A judge's demo drive runs at 4× real time so it reaches the hazard within a short video. */
const DEMO_TIME_SCALE = Number(process.env.DEMO_TIME_SCALE ?? 4);
const KINDS: VehicleKind[] = ["car", "truck", "bus", "two_wheeler", "tractor", "school_van"];
const REPORT_SOURCES = ["toll", "patrol", "camera", "phone_line"] as const;
/** High-trust sources: only staff with the code may use them. Driver voice reports go through /api/voice. */
const STAFF_SOURCES = ["toll", "patrol", "camera"];

/** One sender per network address for citizen reports, so one person cannot pose as two by changing an id. */
/** Random per process and never stored: a sender's IP cannot be recovered from its id, even by hashing every address. */
const ID_SALT = randomBytes(16);
function citizenId(req: IncomingMessage): string {
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  const ip = fwd || req.socket.remoteAddress || "unknown";
  return `citizen:${createHash("sha256").update(ID_SALT).update(ip).digest("hex").slice(0, 12)}`;
}
const REPORT_KINDS = ["visibility", "stopped", "clear"] as const;

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64_000) throw new Error("Body too large");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const num = (x: unknown, lo: number, hi: number) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
const isDir = (x: unknown): x is Dir => x === "up" || x === "down";

/** Spoken answer to "aage kya hai?" (what's ahead?): the next 3 km, from the block states only. */
function aheadSummary(e: Entry, vehicleId: string, lang: Lang): string {
  const me = e.world.positions.get(vehicleId);
  if (!me) return L(lang, { hi: "Aapki location nahin mili.", en: "Your location is not known.", pa: "ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਨਹੀਂ ਮਿਲੀ।", bn: "আপনার অবস্থান পাওয়া যায়নি।" });
  const ahead = e.world.snapshot.signals
    .filter((s) => s.dir === me.dir)
    .map((s) => ({ s, d: distanceAheadM(me.dir, me.km, me.dir === "up" ? s.kmStart : s.kmEnd) }))
    .filter((x) => x.d > -1000 && x.d <= 3000)
    .sort((a, b) => a.d - b.d);
  const danger = ahead.find((x) => x.s.state === "danger" && x.s.hazardKm != null);
  if (danger) {
    const d = roundDist(distanceAheadM(me.dir, me.km, danger.s.hazardKm!));
    const mine = e.world.signalAt(me.km, me.dir);
    const max = mine?.state === "danger" ? mine.maxKmh?.[me.kind] : null;
    if (!max)
      return L(lang, { hi: `Aage ${d} metre par vaahan ruka hai. Abhi se dheere ho jaayein.`, en: `A vehicle has stopped ${d} metres ahead. Start slowing down now.`, pa: `ਅੱਗੇ ${d} ਮੀਟਰ 'ਤੇ ਗੱਡੀ ਰੁਕੀ ਹੈ। ਹੁਣੇ ਤੋਂ ਹੌਲੀ ਹੋ ਜਾਓ।`, bn: `${d} মিটার সামনে একটি গাড়ি থেমে আছে। এখনই গতি কমান।` });
    const hiNum: Record<number, string> = { 20: "bees", 30: "tees", 40: "chaalis" };
    return L(lang, { hi: `Aage ${d} metre par vaahan ruka hai. Speed ${hiNum[max] ?? max} tak rakhein.`, en: `A vehicle has stopped ${d} metres ahead. Keep to ${max}.`, pa: `ਅੱਗੇ ${d} ਮੀਟਰ 'ਤੇ ਗੱਡੀ ਰੁਕੀ ਹੈ। ਸਪੀਡ ${max} ਤੱਕ ਰੱਖੋ।`, bn: `${d} মিটার সামনে একটি গাড়ি থেমে আছে। গতি ${max}-এর মধ্যে রাখুন।` });
  }
  const hold = ahead.find((x) => x.s.state === "hold");
  if (hold) return L(lang, { hi: "Aage dekhne ki doori pachaas metre se kam hai. Convoy ke saath chalein.", en: "Visibility under fifty metres ahead. Follow the convoy.", pa: "ਅੱਗੇ ਦਿੱਖ ਪੰਜਾਹ ਮੀਟਰ ਤੋਂ ਘੱਟ ਹੈ। ਕਾਨਵਾਏ ਦੇ ਨਾਲ ਚੱਲੋ।", bn: "সামনে দৃশ্যমানতা পঞ্চাশ মিটারের কম। কনভয়ের সঙ্গে চলুন।" });
  const slow = ahead.find((x) => x.s.state === "slow");
  if (slow) {
    const max = slow.s.maxKmh?.[me.kind];
    return L(lang, { hi: `Aage dheema chalna hai${max ? `, ${max} se zyada nahin` : ""}.`, en: `Slow ahead${max ? `, not more than ${max}` : ""}.`, pa: `ਅੱਗੇ ਹੌਲੀ ਚੱਲਣਾ ਹੈ${max ? `, ${max} ਤੋਂ ਵੱਧ ਨਹੀਂ` : ""}।`, bn: `সামনে ধীরে চালাতে হবে${max ? `, ${max}-এর বেশি নয়` : ""}।` });
  }
  const nodata = ahead.find((x) => x.s.state === "nodata");
  if (nodata) return L(lang, { hi: "Aage ki taaza jaankari nahin hai. Dhyaan se chalein.", en: "No fresh information ahead. Drive carefully.", pa: "ਅੱਗੇ ਦੀ ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਨਹੀਂ ਹੈ। ਧਿਆਨ ਨਾਲ ਚੱਲੋ।", bn: "সামনের নতুন তথ্য নেই। সাবধানে চালান।" });
  return L(lang, { hi: "Agle teen kilometre saaf hain.", en: "The next three kilometres are clear.", pa: "ਅਗਲੇ ਤਿੰਨ ਕਿਲੋਮੀਟਰ ਸਾਫ਼ ਹਨ।", bn: "পরের তিন কিলোমিটার পরিষ্কার।" });
}

/** The public origin of this server as the caller sees it (a reverse proxy such as Caddy sets the forwarded headers). */
function origin(req: IncomingMessage): string {
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost");
  const proto = String(req.headers["x-forwarded-proto"] ?? (host.startsWith("localhost") ? "http" : "https"));
  return `${proto}://${host}`;
}

/** The forwardable page of one public alert. */
function alertLink(req: IncomingMessage, world: string, id: string): string {
  return `${origin(req)}/alert?world=${encodeURIComponent(world)}&id=${encodeURIComponent(id)}`;
}

/** One fusion brief per world every 30 s at most, so a room of open screens asks the model once. */
const fusionCache = new Map<string, { at: number; value: Promise<Fusion> }>();

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const path = url.pathname;
  if (req.method === "GET" && path === "/api/health") return json(res, 200, { ok: true, worlds: worlds.size });
  // What this server offers: GPS road lines, and whether the language model is answering.
  if (req.method === "GET" && path === "/api/status") return json(res, 200, { gps: roads.size > 0, model: llmStatus(), alertWebhook: !!process.env.ALERT_WEBHOOK_URL, persistent: !!process.env.STATE_DIR });

  // Is the language model answering right now? One tiny request, 1.5 s at most; the page shows a badge.
  if (req.method === "GET" && path === "/api/health/ai") return json(res, 200, await aiHealth(1500));

  // The Setu Crew's measured scorecard (scripts/eval-crew.ts writes it; the page shows it as measured).
  if (req.method === "GET" && path === "/api/scorecard") {
    const f = fileURLToPath(new URL("../eval/crew-scorecard.json", import.meta.url));
    if (!existsSync(f)) return json(res, 404, { error: "No scorecard yet: run npm run eval-crew" });
    return json(res, 200, JSON.parse(readFileSync(f, "utf8")));
  }

  if (req.method === "GET" && path === "/api/corridors") return json(res, 200, Object.values(CORRIDORS));

  if (req.method === "GET" && path === "/api/state") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    return json(res, 200, { ...e.world.publicState(), scenario: e.runner.done, replay: replayInfo(e) });
  }

  if (req.method === "GET" && path === "/api/feed") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    const w = e.world;
    return json(res, 200, {
      feed: "roadsetu-block-signals",
      version: 1,
      corridor: w.corridor.id,
      generatedAt: new Date(w.clock()).toISOString(),
      advisory: "Advisory only. Never show a block as clear unless state is clear.",
      blocks: w.snapshot.signals.map((s) => ({
        id: s.blockId,
        dir: s.dir,
        kmFrom: s.kmStart,
        kmTo: s.kmEnd,
        state: s.state,
        maxKmh: s.maxKmh,
        visibilityM: s.visM,
        hazardKm: s.hazardKm,
        evidenceAt: s.dataAt ? new Date(s.dataAt).toISOString() : null,
      })),
    });
  }

  // Approved public alerts as CAP 1.2 XML (the format of India's SACHET integrated alert system).
  if (req.method === "GET" && path === "/api/cap") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    const id = url.searchParams.get("id");
    const b = id ? e.world.broadcasts.find((x) => x.id === id) : e.world.broadcasts[e.world.broadcasts.length - 1];
    if (!b) return json(res, 404, { error: "No public alert issued yet" });
    res.writeHead(200, { "content-type": "application/cap+xml; charset=utf-8", "cache-control": "no-store" });
    return res.end(e.world.capFor(b, alertLink(req, e.world.id, b.id)));
  }

  // One public alert for its forwardable page: the alert, its deadline, and the same stretch now.
  if (req.method === "GET" && path === "/api/alert") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    const v = e.world.alertView(String(url.searchParams.get("id") ?? ""));
    return v ? json(res, 200, v) : json(res, 404, { error: "No alert with this id" });
  }

  // The four-input fusion card in Setu Control: rules always, the model's wording when it passes the check.
  if (req.method === "GET" && path === "/api/fusion") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    refreshWeather();
    // model=0: the rules' brief at once (the 1-click test shows it without waiting for the model).
    if (url.searchParams.get("model") === "0") return json(res, 200, await fusionBrief(e.world, { useModel: false }));
    const now = Date.now();
    const c = fusionCache.get(e.world.id);
    if (c && now - c.at < 30_000) return json(res, 200, await c.value);
    const value = fusionBrief(e.world, { timeoutMs: 10_000 });
    fusionCache.set(e.world.id, { at: now, value });
    return json(res, 200, await value);
  }

  // For apps drivers already open (a highway app, a map, a fleet tracker): the safe speed for one spot,
  // with no trip to join. By km and direction, or by GPS position (matched to the road line).
  if (req.method === "GET" && path === "/api/speed") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    if (limited(req, "speed", 240)) return json(res, 429, { error: "Too many lookups" });
    const w = e.world;
    const q = (k: string) => (url.searchParams.get(k) === null ? NaN : Number(url.searchParams.get(k)));
    const kindQ = url.searchParams.get("kind") as VehicleKind;
    const kind: VehicleKind = KINDS.includes(kindQ) ? kindQ : "car";
    let km = q("km");
    if (!Number.isFinite(km) && Number.isFinite(q("lat")) && Number.isFinite(q("lon"))) {
      const road = roads.get(w.corridor.id);
      const loc = road ? locate(road.line, road.ch, q("lat"), q("lon")) : null;
      if (!loc || loc.offsetM > OFF_ROAD_M) return json(res, 200, { onRoad: false });
      km = loc.km;
    }
    if (!(km >= w.corridor.kmStart && km <= w.corridor.kmEnd)) return json(res, 400, { error: "Give km (on this corridor) or lat and lon" });
    const dirQ = url.searchParams.get("dir");
    const dirs: Dir[] = dirQ === "up" || dirQ === "down" ? [dirQ] : ["up", "down"];
    const now = w.clock();
    return json(res, 200, {
      onRoad: true,
      corridor: w.corridor.id,
      km: Math.round(km * 10) / 10,
      kind,
      advisory: "Advisory only. Road signs and police instructions come first.",
      directions: dirs.map((dir) => {
        const sig = w.signalAt(km, dir);
        const { kmh: maxKmh, why } = w.speedAdvice(sig, km, kind, now);
        return { dir, towards: w.corridor.dirNames?.[dir] ?? dir, state: sig?.state ?? "nodata", maxKmh, why, reason: sig?.reason ?? null };
      }),
    });
  }

  // A roadside signboard node (ESP32, or the same node simulated in a browser) asks what to show at its km.
  // format=txt gives one short line a microcontroller can split on "|"; each poll is also the node's heartbeat.
  if (req.method === "GET" && path === "/api/board") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    if (limited(req, "board", 600)) return json(res, 429, { error: "Too many polls" });
    const w = e.world;
    const km = Number(url.searchParams.get("km"));
    if (!(km >= w.corridor.kmStart && km <= w.corridor.kmEnd)) return json(res, 400, { error: `km must be ${w.corridor.kmStart}–${w.corridor.kmEnd}` });
    const dir: Dir = url.searchParams.get("dir") === "up" ? "up" : "down";
    const f = boardFrame(w, km, dir);
    const node = url.searchParams.get("node");
    if (node) boardHeartbeat(w.id, node, km, dir, f.frameId, url.searchParams);
    if (url.searchParams.get("format") === "txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
      return res.end(boardText(f) + "\n");
    }
    return json(res, 200, f);
  }

  // Safe-driving reward for one trip: the server's own record of this phone, never the phone's claim.
  if (req.method === "GET" && path === "/api/rewards/trip") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    return json(res, 200, { ...tripReward(e.world.driveRecord.get(String(url.searchParams.get("vehicleId") ?? ""))), rule: REWARD });
  }

  if (req.method === "GET" && path === "/api/rewards/wallet") {
    const w = wallet(String(url.searchParams.get("vrn") ?? ""));
    return w ? json(res, 200, { ...w, sandbox: true }) : json(res, 400, { error: "Give a vehicle number like UP12AT4471" });
  }

  if (req.method === "GET" && path === "/api/rewards/leaderboard") {
    const b = leaderboard();
    const vrn = String(url.searchParams.get("vrn") ?? "").toUpperCase().replace(/\s/g, "");
    return json(res, 200, { rows: b.rows, total: b.total, yourRank: vrn ? b.rankOf(vrn) || null : null, sandbox: true });
  }

  if (req.method === "GET" && path === "/api/sync") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    return json(res, 200, syncStats(e.world.id));
  }

  // Every board node of a world with its health, for the control room.
  if (req.method === "GET" && path === "/api/boards") {
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    return json(res, 200, { boards: boardList(e.world.id, (km, dir) => boardFrame(e.world, km, dir).frameId) });
  }

  // Fleet operators: balance, ledger and orders of one API key (sandbox billing).
  if (req.method === "GET" && path === "/api/fleet/account") {
    const f = fleetByKey(url.searchParams.get("key"));
    return f ? json(res, 200, { ...fleetView(f), packs: PACKS, vpa: SANDBOX_VPA }) : json(res, 404, { error: "Unknown API key" });
  }

  // Pay-per-use safe speed for fleet trackers: 1 lookup is taken from the balance; an empty balance answers 402.
  if (req.method === "GET" && path === "/api/fleet/speed") {
    const f = fleetByKey(url.searchParams.get("key") ?? String(req.headers["x-api-key"] ?? ""));
    if (!f) return json(res, 401, { error: "Give a fleet API key (key=… or the X-Api-Key header)" });
    const e = getWorld(url.searchParams.get("world"));
    if (!e) return json(res, 404, { error: "Unknown world" });
    if (limited(req, "fleet", 240)) return json(res, 429, { error: "Too many lookups" });
    const w = e.world;
    const km = Number(url.searchParams.get("km"));
    if (!(km >= w.corridor.kmStart && km <= w.corridor.kmEnd)) return json(res, 400, { error: `km must be ${w.corridor.kmStart}–${w.corridor.kmEnd}` });
    const dir: Dir = url.searchParams.get("dir") === "up" ? "up" : "down";
    const kindQ = url.searchParams.get("kind") as VehicleKind;
    const kind: VehicleKind = KINDS.includes(kindQ) ? kindQ : "truck";
    const vehicle = String(url.searchParams.get("vehicle") ?? "").replace(/[^A-Za-z0-9 -]/g, "").slice(0, 16);
    if (!charge(f, `km ${Math.round(km)} ${kind}${vehicle ? " · " + vehicle : ""}`))
      return json(res, 402, { error: "Payment required: the balance is empty. Top up over UPI.", credits: 0 });
    const sig = w.signalAt(km, dir);
    const { kmh, why } = w.speedAdvice(sig, km, kind, w.clock());
    return json(res, 200, { km: Math.round(km * 10) / 10, dir, kind, state: sig?.state ?? "nodata", maxKmh: kmh, why, reason: sig?.reason ?? null, creditsLeft: f.credits, advisory: "Advisory only." });
  }

  if (req.method === "GET" && path === "/api/cab") {
    const e = getWorld(url.searchParams.get("world"));
    const st = e?.world.cabState(String(url.searchParams.get("vehicleId") ?? ""));
    return st ? json(res, 200, st) : json(res, 404, { error: "Unknown vehicle" });
  }

  if (req.method !== "POST") return json(res, 404, { error: "Not found" });
  const body = await readBody(req);

  if (path === "/api/rewards/claim") {
    const e = getWorld(body?.world);
    if (!e) return json(res, 404, { error: "Unknown world" });
    if (limited(req, "reward", 20)) return json(res, 429, { error: "Too many claims" });
    const vid = String(body?.vehicleId ?? "");
    const r = claimReward(`${e.world.id}:${vid}`, String(body?.vrn ?? ""), e.world.driveRecord.get(vid));
    return r.ok ? json(res, 200, r) : json(res, 400, r);
  }

  if (path === "/api/fleet/signup") {
    if (limited(req, "signup", 20)) return json(res, 429, { error: "Too many sign-ups" });
    return json(res, 200, fleetView(createFleet(String(body?.name ?? ""))));
  }

  // A UPI order for one pack: returns the upi:// link the fleet's UPI app would open (sandbox payee).
  if (path === "/api/fleet/order") {
    const f = fleetByKey(body?.key);
    if (!f) return json(res, 401, { error: "Unknown API key" });
    const o = createOrder(f, Number(body?.rupees));
    return o ? json(res, 200, o) : json(res, 400, { error: `Packs: ${PACKS.map((p) => "₹" + p.rupees).join(", ")}` });
  }

  // Sandbox gateway: plays the bank's part (the payer approves or declines in their UPI app), then sends the
  // signed callback to our webhook, exactly as a real gateway would. No money moves.
  if (path === "/api/fleet/pay") {
    const outcome = body?.outcome === "failure" ? "failure" : "success";
    const ev = sandboxGatewayEvent(String(body?.orderId ?? ""), outcome);
    const r = applyPayment(ev.body, ev.signature);
    return r.ok ? json(res, 200, { gatewayEvent: JSON.parse(ev.body), signature: ev.signature.slice(0, 16) + "…", verified: true, order: r.order }) : json(res, 400, { error: r.error });
  }

  // The webhook itself: a callback with a wrong signature is refused, a repeated one never credits twice.
  if (path === "/api/fleet/webhook") {
    const r = applyPayment(JSON.stringify(body ?? {}), String(req.headers["x-signature"] ?? ""));
    return r.ok ? json(res, 200, { ok: true, order: r.order }) : json(res, 400, { error: r.error });
  }

  if (path === "/api/worlds") {
    if (worlds.size >= MAX_WORLDS) {
      // Full: make room by closing the sandbox nobody has used for longest, if it has been idle 5 min.
      let oldest: [string, Entry] | null = null;
      for (const kv of worlds) if (kv[0] !== "public" && (!oldest || kv[1].world.lastTouched < oldest[1].world.lastTouched)) oldest = kv;
      if (oldest && Date.now() - oldest[1].world.lastTouched > 5 * 60_000) closeWorld(oldest[0], oldest[1]);
      else return json(res, 503, { error: "Too many demo sandboxes right now. Please use the public world." });
    }
    const corridor = typeof body.corridor === "string" && CORRIDORS[body.corridor] ? body.corridor : "yamuna-mathura";
    const id = `j-${Math.random().toString(36).slice(2, 8)}`;
    const created = createWorld(id, corridor);
    // The sandbox's staff code goes only to the visitor who created it.
    return json(res, 201, { world: id, staffCode: created.staffCode });
  }

  const e = getWorld(body.world);
  if (!e) return json(res, 404, { error: "Unknown world" });
  const c = e.world.corridor;

  // Roadside posts: the road authority registers a fixed reporter once (staff code).
  if (path === "/api/posts") {
    if (body.staffCode !== e.staffCode) return json(res, 403, { error: "Staff code needed to register a roadside post" });
    if (!num(body.km, c.kmStart, c.kmEnd) || typeof body.name !== "string" || !/\d{10}/.test(String(body.phone ?? "").replace(/\D/g, ""))) return json(res, 400, { error: "Name, km and a 10-digit phone are needed" });
    const p = e.world.registerPost({ name: body.name.slice(0, 60), km: body.km, phone: String(body.phone) });
    return json(res, 201, { id: p.id, name: p.name, km: p.km });
  }

  // A text from a basic phone, forwarded by any SMS gateway (form or JSON: from, text). In a pilot the
  // gateway signs its calls with SMS_INBOUND_KEY; the demo's "simulate a text" button uses the staff code.
  if (path === "/api/posts/ask") {
    if (body.staffCode !== e.staffCode) return json(res, 403, { error: "Staff code needed" });
    const sent = e.world.askPosts("asked from the control room");
    return json(res, 200, { asked: sent.length, gateway: !!process.env.SMS_OUTBOUND_URL, texts: sent });
  }

  // Schools: the district registers a school once (staff code); the control room can send the dawn fog notice by hand.
  if (path === "/api/schools") {
    if (body.staffCode !== e.staffCode) return json(res, 403, { error: "Staff code needed to register a school" });
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    if (!num(body.km, c.kmStart, c.kmEnd) || typeof body.name !== "string" || !/\d{10}/.test(phone)) return json(res, 400, { error: "Name, km and a 10-digit principal's phone are needed" });
    const vans = (Array.isArray(body.vanPhones) ? body.vanPhones : []).map((p: unknown) => String(p).replace(/\D/g, "").slice(-10)).filter((p: string) => p.length === 10).slice(0, 20);
    const s = e.world.registerSchool({ name: body.name.slice(0, 80), km: body.km, phone, vanPhones: vans, source: "example" });
    return json(res, 201, { id: s.id, name: s.name, km: s.km, vans: s.vanPhones.length });
  }
  if (path === "/api/schools/notify") {
    if (body.staffCode !== e.staffCode) return json(res, 403, { error: "Staff code needed" });
    const sent = e.world.notifySchools("sent from the control room", true);
    return json(res, 200, { sent: sent.length, gateway: !!process.env.SMS_OUTBOUND_URL, texts: sent });
  }

  if (path === "/api/sms/inbound") {
    const keyOk = process.env.SMS_INBOUND_KEY ? req.headers["x-sms-key"] === process.env.SMS_INBOUND_KEY : false;
    if (!keyOk && body.staffCode !== e.staffCode) return json(res, 403, { error: "Unsigned SMS" });
    if (limited(req, "sms", 30)) return json(res, 429, { error: "Too many texts" });
    // "SAFE" from any number, a basic phone with no app included: the live road in one SMS.
    if (/^\s*(SAFE|SPEED|SURAKSHIT|सुरक्षित)(\s|$)/i.test(String(body.text ?? ""))) {
      e.world.log("report", "SMS SAFE: a phone asked for the live road; one reply sent");
      return json(res, 200, { reply: e.world.roadSummarySms(String(body.text)), accepted: false });
    }
    // The control room's "simulate a text" names the post; a real gateway gives the sender's number.
    const from = !keyOk && typeof body.postId === "string" ? e.world.posts.find((p) => p.id === body.postId)?.phone ?? "" : String(body.from ?? "");
    if (!e.world.posts.some((p) => p.phone === from.replace(/\D/g, "").slice(-10))) return json(res, 404, { reply: "RoadSetu: yeh number kisi roadside post ka nahin hai." });
    const text = String(body.text ?? "").slice(0, 160);
    // A one-digit answer to RoadSetu's fog question needs no triage.
    const t = /^\s*[123]\s*$/.test(text) ? undefined : await triage(text, { timeoutMs: 3000 });
    const out = e.world.postSms(from, text, t);
    if (!out) return json(res, 404, { reply: "RoadSetu: yeh number kisi roadside post ka nahin hai." });
    return json(res, 200, { reply: out.reply, accepted: !!out.reading, triage: t ?? (out.triage ? { ...out.triage, ms: 0 } : undefined) });
  }

  if (path === "/api/reports") {
    if (!REPORT_SOURCES.includes(body.source)) return json(res, 400, { error: "Bad source" });
    if (!REPORT_KINDS.includes(body.kind)) return json(res, 400, { error: "Bad kind" });
    if (!num(body.km, c.kmStart, c.kmEnd) || !isDir(body.dir)) return json(res, 400, { error: "Bad location" });
    if (body.kind === "visibility" && !num(body.visM, 1, 5000)) return json(res, 400, { error: "Bad visibility" });
    const staff = STAFF_SOURCES.includes(body.source);
    // One citizen cannot flood a block: 6 reports a minute per address (staff are not limited).
    if (!staff && limited(req, "report", 6)) return json(res, 429, { error: "Too many reports from this phone; wait a minute" });
    if (staff && body.staffCode !== e.staffCode) return json(res, 403, { error: "Staff code needed for toll, patrol and camera reports" });
    if (!staff && body.kind === "clear") return json(res, 403, { error: "Only toll staff or patrol can report a road clear" });
    const r = e.world.addReading({
      kind: body.kind,
      source: body.source,
      senderId: staff ? `${body.source}:${String(body.senderId ?? "staff").slice(0, 40)}` : citizenId(req),
      km: body.km,
      dir: body.dir,
      visM: body.visM,
    });
    return json(res, 201, r);
  }

  if (path === "/api/cab/join") {
    const kind: VehicleKind = KINDS.includes(body.kind) ? body.kind : "car";
    if (kind === "tractor" && c.layout === "divided") return json(res, 400, { error: "Tractors are not allowed on expressways. Try the rural road." });
    const lang: Lang = LANGS.includes(body.lang) ? body.lang : "hi";
    if (e.sim.vehicles.filter((v) => v.id.startsWith("phone-")).length >= MAX_DEMO_PHONES) return json(res, 503, { error: "This road is full of demo phones right now. Open your own sandbox from the home page." });
    const vehicleId = `phone-${kind}-${Math.random().toString(36).slice(2, 7)}`;
    if (kind === "school_van") {
      const school = e.world.schools.find((s) => s.id === body.schoolId) ?? e.world.nearestSchool(num(body.km, c.kmStart, c.kmEnd) ? body.km : c.demoStartKm ?? c.kmStart);
      if (school) e.world.vanSchool.set(vehicleId, school.id);
    }
    const km = num(body.km, c.kmStart, c.kmEnd) ? body.km : c.demoStartKm ?? c.kmStart + (c.kmEnd - c.kmStart) * 0.5;
    const dir: Dir = isDir(body.dir) ? body.dir : c.demoDir ?? "up";
    // Demo mode: the phone's drive is simulated along the corridor. GPS mode: the phone posts its own positions.
    // ?hurry: the demo driver ignores the advice and keeps near the posted limit (shows the over-speed nudge).
    const hurry = body.hurry === true;
    const demo = body.mode !== "gps";
    e.sim.add({ id: vehicleId, kind, km, dir, speedKmh: 50, desiredKmh: postedNow(c, Date.now())[kind] * (hurry ? 0.95 : 0.8), complies: !hurry, stopped: false, manual: !demo, timeScale: demo ? DEMO_TIME_SCALE : 1 });
    e.world.updateVehicle({ vehicleId, kind, km, dir, speedKmh: 50, lang });
    e.world.recompute();
    return json(res, 201, { vehicleId, demo, timeScale: demo ? DEMO_TIME_SCALE : 1, state: e.world.cabState(vehicleId) });
  }

  // GPS mode: the phone sends its fix; the server finds the km and carriageway on the real road line.
  if (path === "/api/cab/gps") {
    const id = String(body.vehicleId ?? "");
    if (!id.startsWith("phone-")) return json(res, 400, { error: "Unknown vehicle" });
    const road = roads.get(c.id);
    if (!road) return json(res, 503, { error: "GPS mode needs a road line for this corridor. Use the demo drive." });
    if (!num(body.lat, -90, 90) || !num(body.lon, -180, 180)) return json(res, 400, { error: "Bad fix" });
    const speedKmh = num(body.speedKmh, 0, 250) ? body.speedKmh : 0;
    const loc = locate(road.line, road.ch, body.lat, body.lon);
    if (!loc || loc.offsetM > OFF_ROAD_M) return json(res, 200, { onRoad: false, offsetM: loc ? Math.round(loc.offsetM) : null });
    const prev = e.world.positions.get(id);
    const dir = directionOf(loc, num(body.heading, 0, 360) ? body.heading : null, speedKmh, lastGpsKm.get(id) ?? null) ?? prev?.dir ?? "up";
    lastGpsKm.set(id, loc.km);
    const kind: VehicleKind = prev?.kind ?? (KINDS.includes(body.kind) ? body.kind : "car");
    const km = Math.round(loc.km * 1000) / 1000;
    const v = e.sim.get(id);
    if (v) Object.assign(v, { km, dir, speedKmh });
    e.world.updateVehicle({ vehicleId: id, kind, km, dir, speedKmh, samples: Array.isArray(body.samples) ? body.samples.slice(-20) : undefined });
    e.world.scheduleRecompute();
    const inPilot = km >= c.kmStart && km <= c.kmEnd;
    return json(res, 200, { onRoad: true, inPilot, km, dir, offsetM: Math.round(loc.offsetM), state: e.world.cabState(id) });
  }

  // Unmatched voice words → one of the fixed intents (the language model on our server), or nothing.
  if (path === "/api/voice/understand") {
    if (limited(req, "understand", 20)) return json(res, 429, { intent: null });
    const u = await understand(String(body.text ?? ""));
    return json(res, 200, { intent: u?.intent ?? null, visM: u?.visM ?? null });
  }

  // Free Hinglish → structured intent, for drivers' words and posts' texts (rules first, model if ambiguous).
  if (path === "/api/triage") {
    if (limited(req, "triage", 20)) return json(res, 429, { error: "Too many" });
    return json(res, 200, await triage(String(body.text ?? ""), { timeoutMs: 4000 }));
  }

  if (path === "/api/vehicles") {
    const id = String(body.vehicleId ?? "");
    if (!id.startsWith("phone-")) return json(res, 400, { error: "Unknown vehicle" });
    if (!num(body.km, c.kmStart, c.kmEnd) || !isDir(body.dir) || !num(body.speedKmh, 0, 250)) return json(res, 400, { error: "Bad position" });
    const kind: VehicleKind = KINDS.includes(body.kind) ? body.kind : "car";
    const v = e.sim.get(id);
    if (v) Object.assign(v, { km: body.km, dir: body.dir, speedKmh: body.speedKmh });
    e.world.updateVehicle({ vehicleId: id, kind, km: body.km, dir: body.dir, speedKmh: body.speedKmh, samples: Array.isArray(body.samples) ? body.samples.slice(-20) : undefined });
    e.world.scheduleRecompute();
    return json(res, 200, e.world.cabState(id));
  }

  // After a trip: was it useful? Real-use evidence for a pilot, kept apart from the simulated fleet.
  if (path === "/api/feedback") {
    if (limited(req, "feedback", 6)) return json(res, 429, { error: "Thank you, we have your answer." });
    const issue = FEEDBACK_ISSUES.includes(body.issue) ? body.issue : null;
    e.world.addFeedback({
      mode: body.mode === "gps" ? "gps" : "demo",
      kind: KINDS.includes(body.kind) ? body.kind : "car",
      useful: body.useful === true,
      issue,
      warnings: num(body.warnings, 0, 1000) ? Math.round(body.warnings) : 0,
      withinPct: num(body.withinPct, 0, 100) ? Math.round(body.withinPct) : null,
      minutes: num(body.minutes, 0, 600) ? Math.round(body.minutes) : 0,
    });
    return json(res, 200, { ok: true });
  }

  if (path === "/api/voice") {
    const id = String(body.vehicleId ?? "");
    const lang: Lang = LANGS.includes(body.lang) ? body.lang : "hi";
    const live = e.world.positions.get(id);
    if (!live) return json(res, 404, { error: "Unknown vehicle" });
    // A report the phone saved while offline (store-and-forward). It counts at the km where it was made,
    // only if it is recent (10 min) and plausible (within 5 km of where the vehicle is now), and only once.
    let me = live;
    if (body.queued) {
      const qid = String(body.queueId ?? "").slice(0, 40);
      const ago = Number(body.agoS), qkm = Number(body.km);
      if (!qid || seenQueued.has(qid)) { noteSync(e.world.id, "duplicates"); return json(res, 200, { reply: "", duplicate: true }); }
      if (!(ago >= 0 && ago <= 600) || !Number.isFinite(qkm) || Math.abs(qkm - live.km) > 5) { noteSync(e.world.id, "dropped"); return json(res, 422, { error: "Queued report too old or too far from this vehicle", dropped: true }); }
      seenQueued.add(qid);
      noteSync(e.world.id, "synced", ago);
      if (seenQueued.size > 5000) seenQueued.clear();
      me = { ...live, km: qkm };
      e.world.log("voice", `Synced a report ${me.km.toFixed(1)} km, made ${Math.round(ago)} s ago while ${id} was offline`);
    }
    switch (body.intent) {
      case "ack":
        e.world.acknowledge(id);
        return json(res, 200, { reply: L(lang, { hi: "Theek hai, dhyaan se.", en: "Acknowledged. Drive carefully.", pa: "ਠੀਕ ਹੈ, ਧਿਆਨ ਨਾਲ।", bn: "ঠিক আছে, সাবধানে চালান।" }) });
      case "ahead":
        e.world.log("voice", `"Aage kya hai?" from ${id}`);
        return json(res, 200, { reply: aheadSummary(e, id, lang) });
      case "report_stop":
        e.world.addReading({ kind: "stopped", source: "driver_voice", senderId: e.world.senderFor(id, me.km, citizenId(req)).senderId, km: Math.round((me.km + (me.dir === "up" ? 0.1 : -0.1)) * 10) / 10, dir: me.dir });
        return json(res, 200, { reply: L(lang, { hi: "Dhanyavaad. Peeche ki gaadiyon ko bata diya jaayega. Aap ruke hain to hazard light jalayen aur railing ke peeche jaayein.", en: "Thank you. Vehicles behind will be warned. If you stop, hazard lights on and get behind the barrier.", pa: "ਧੰਨਵਾਦ। ਪਿੱਛੇ ਦੀਆਂ ਗੱਡੀਆਂ ਨੂੰ ਦੱਸਿਆ ਜਾਵੇਗਾ। ਜੇ ਤੁਸੀਂ ਰੁਕੇ ਹੋ ਤਾਂ ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ ਅਤੇ ਰੇਲਿੰਗ ਦੇ ਪਿੱਛੇ ਜਾਓ।", bn: "ধন্যবাদ। পিছনের গাড়িগুলিকে জানানো হবে। থেমে থাকলে হ্যাজার্ড লাইট জ্বালান এবং রেলিংয়ের পিছনে যান।" }) });
      case "confirm_crash":
        e.world.addReading({ kind: "stopped", source: "driver_voice", senderId: e.world.senderFor(id, me.km, citizenId(req)).senderId, km: me.km, dir: me.dir });
        // First the warning behind, then what keeps this driver alive: out of the vehicle, behind the barrier.
        return json(res, 200, {
          reply: L(lang, {
            hi: `Peeche ki gaadiyon ko khatra bataya ja raha hai. ${me.kind === "bus" ? "Yatriyon ko" : "Sab log"} baayein darwaze se utar kar railing ke peeche jaayein. Gaadi ke peeche khade na hon. 112 par call karein.`,
            en: `Warning vehicles behind you. ${me.kind === "bus" ? "Get passengers" : "Everyone"} out by the left door and behind the crash barrier. Do not stand behind the vehicle. Call 112.`,
            pa: `ਪਿੱਛੇ ਦੀਆਂ ਗੱਡੀਆਂ ਨੂੰ ਖ਼ਤਰਾ ਦੱਸਿਆ ਜਾ ਰਿਹਾ ਹੈ। ${me.kind === "bus" ? "ਸਵਾਰੀਆਂ ਨੂੰ" : "ਸਾਰੇ"} ਖੱਬੇ ਦਰਵਾਜ਼ੇ ਤੋਂ ਉਤਰ ਕੇ ਰੇਲਿੰਗ ਦੇ ਪਿੱਛੇ ਜਾਓ। ਗੱਡੀ ਦੇ ਪਿੱਛੇ ਨਾ ਖੜ੍ਹੋ। 112 'ਤੇ ਕਾਲ ਕਰੋ।`,
            bn: `পিছনের গাড়িগুলিকে বিপদের কথা জানানো হচ্ছে। ${me.kind === "bus" ? "যাত্রীদের" : "সবাই"} বাঁ দরজা দিয়ে নেমে রেলিংয়ের পিছনে যান। গাড়ির পিছনে দাঁড়াবেন না। 112-এ ফোন করুন।`,
          }),
        });
      case "road_defect": {
        // A driver's words about the road surface: a note for the Conditions agent, which must place it and
        // pass the guard; one voice never changes a speed by itself.
        if (limited(req, "road_defect", 4)) return json(res, 429, { reply: L(lang, { hi: "Aapki jaankari mil chuki hai. Dhanyavaad.", en: "We already have your report. Thank you.", pa: "ਤੁਹਾਡੀ ਜਾਣਕਾਰੀ ਮਿਲ ਚੁੱਕੀ ਹੈ। ਧੰਨਵਾਦ।", bn: "আপনার তথ্য পেয়েছি। ধন্যবাদ।" }) });
        const text = String(body.text ?? "").slice(0, 160);
        e.world.addNote(Math.round(me.km * 10) / 10, me.dir, `km ${me.km.toFixed(1)}: ${text}`, `Driver voice (${me.kind})`);
        e.world.log("voice", `Road condition from ${id} at km ${me.km.toFixed(1)}: "${text}"`);
        return json(res, 200, { reply: L(lang, { hi: "Dhanyavaad. Sadak ki haalat control room ko bhej di. Dhyaan se chalayein.", en: "Thank you. The road condition is sent to the control room. Drive carefully.", pa: "ਧੰਨਵਾਦ। ਸੜਕ ਦੀ ਹਾਲਤ ਕੰਟਰੋਲ ਰੂਮ ਨੂੰ ਭੇਜ ਦਿੱਤੀ। ਧਿਆਨ ਨਾਲ ਚਲਾਓ।", bn: "ধন্যবাদ। রাস্তার অবস্থা কন্ট্রোল রুমে পাঠানো হয়েছে। সাবধানে চালান।" }) });
      }
      case "visibility": {
        const visM = Number(body.visM);
        const camera = body.camera === true;
        const r = e.world.reportVisibility(id, visM, citizenId(req), camera ? "phone_camera" : "driver_voice", body.queued ? me.km : undefined);
        if (!r) return json(res, 429, { reply: L(lang, { hi: "Aapki jaankari mil chuki hai. Dhanyavaad.", en: "We already have your report. Thank you.", pa: "ਤੁਹਾਡੀ ਜਾਣਕਾਰੀ ਮਿਲ ਚੁੱਕੀ ਹੈ। ਧੰਨਵਾਦ।", bn: "আপনার তথ্য পেয়েছি। ধন্যবাদ।" }) });
        return json(res, 200, {
          reply: L(lang, {
            hi: `${camera ? "Camera se" : "Dhanyavaad."} Lagbhag ${r.visM} meter. Doosri gaadi ki pushti par yeh peeche ki gaadiyon ko bataya jaayega.`,
            en: `${camera ? "Camera reading" : "Thank you"}: about ${r.visM} metres. Once another driver agrees, vehicles behind will be told.`,
            pa: `${camera ? "ਕੈਮਰੇ ਤੋਂ:" : "ਧੰਨਵਾਦ।"} ਲਗਭਗ ${r.visM} ਮੀਟਰ। ਦੂਜੀ ਗੱਡੀ ਦੀ ਪੁਸ਼ਟੀ 'ਤੇ ਪਿੱਛੇ ਦੀਆਂ ਗੱਡੀਆਂ ਨੂੰ ਦੱਸਿਆ ਜਾਵੇਗਾ।`,
            bn: `${camera ? "ক্যামেরা অনুযায়ী" : "ধন্যবাদ।"} প্রায় ${r.visM} মিটার। আরেকটি গাড়ি নিশ্চিত করলে পিছনের গাড়িগুলিকে জানানো হবে।`,
          }),
        });
      }
      case "camera_refused":
        // No reading: the fusion only learns that the camera is blind here (night or glare).
        e.world.noteCameraRefusal(id, body.flag === "glare" ? "glare" : "night");
        return json(res, 200, { ok: true });
      case "help":
        e.world.log("voice", `"Madad" from ${id} at km ${me.km.toFixed(1)}: control room alerted`);
        // The control room sees it as a decision waiting, not only a log line.
        e.world.proposePatrol(me.km, me.dir, "A driver asked for help (said “madad”). Call back through the helpline, or send the nearest patrol.", [`${id} at km ${me.km.toFixed(1)}`], "rules", "Driver's help request");
        return json(res, 200, { reply: L(lang, { hi: "Control room ko bata diya hai. Emergency ke liye 112 par call karein.", en: "The control room has been told. For an emergency call 112.", pa: "ਕੰਟਰੋਲ ਰੂਮ ਨੂੰ ਦੱਸ ਦਿੱਤਾ ਹੈ। ਐਮਰਜੈਂਸੀ ਲਈ 112 'ਤੇ ਕਾਲ ਕਰੋ।", bn: "কন্ট্রোল রুমকে জানানো হয়েছে। জরুরি প্রয়োজনে 112-এ ফোন করুন।" }) });
      default:
        return json(res, 400, { error: "Unknown intent" });
    }
  }

  // Control-room actions need the staff code too.
  if (["/api/fogwatch", "/api/reset", "/api/proposals", "/api/scenario", "/api/summary", "/api/fogcheck", "/api/alert/withdraw", "/api/agent", "/api/crew"].includes(path) && body.staffCode !== e.staffCode)
    return json(res, 403, { error: "Staff code needed for control-room actions" });

  if (path === "/api/scenario") {
    e.sim.vehicles = e.sim.vehicles.filter((v) => !v.id.includes("HERO") && !v.id.includes("ripple"));
    e.world.positions.delete("sim-truck-HERO");
    e.world.positions.delete("sim-tractor-HERO");
    e.world.reset();
    e.runner.run(e.world, e.sim, c.layout === "two_way" ? ruralNight() : foggyMorning(), Number(body.speed) > 0 ? Math.min(4, Number(body.speed)) : 1);
    return json(res, 202, { steps: e.runner.steps.map((s) => ({ atS: s.atS, label: s.label })) });
  }

  if (path === "/api/summary") {
    if (limited(req, "summary", 10)) return json(res, 429, { error: "Too many requests" });
    return json(res, 200, await shiftSummary(e.world));
  }

  // The Setu agent: the officer's question, answered from the data through read-only tools.
  if (path === "/api/agent") {
    if (limited(req, "agent", 12)) return json(res, 429, { error: "Too many questions; wait a minute" });
    const q = String(body.question ?? "").trim();
    if (!q) return json(res, 400, { error: "Ask a question" });
    e.world.log("voice", `Officer asked the Setu agent: "${q.slice(0, 120)}"`);
    return json(res, 200, await askAgent(e.world, q, { useModel: body.useModel !== false }));
  }

  // The Setu Crew: four agents read the road for this season and propose; the guard and the officer decide.
  if (path === "/api/crew") {
    if (typeof body.auto === "boolean") {
      e.world.autoCrew = body.auto;
      e.world.log("system", `Setu Crew automatic runs ${body.auto ? `on: live weather every ${AUTO_CREW_MIN} min, and soon after any new road report` : "off"}`);
      e.world.recompute();
      return json(res, 200, { auto: e.world.autoCrew });
    }
    if (limited(req, "crew", 8)) return json(res, 429, { error: "The crew is busy; wait a minute" });
    const r = await crewRun(e, String(body.season ?? "live"));
    return json(res, r.status, r.body);
  }

  if (path === "/api/fogcheck") {
    try {
      return json(res, 200, await fogBriefing(e.world));
    } catch (err) {
      return json(res, 502, { error: `Airport weather not available: ${(err as Error).message}` });
    }
  }

  if (path === "/api/proposals") {
    // A public alert follows SOP RS-ALERT-01: the officer confirms the checklist, which is logged with the approval.
    const open = e.world.proposals.find((x) => x.id === String(body.id ?? "") && x.status === "open");
    const checks: string[] = Array.isArray(body.sop?.checks) ? body.sop.checks.map(String) : [];
    if (open?.kind === "broadcast" && body.approve === true && !ALERT_SOP.required.every((c) => checks.includes(c)))
      return json(res, 400, { error: `Confirm the ${ALERT_SOP.id} checklist before a public alert: ${ALERT_SOP.required.map((c) => ALERT_SOP.checks[c]).join("; ")}` });
    const p = e.world.decide(String(body.id ?? ""), body.approve === true, open?.kind === "broadcast" ? { checks, officer: typeof body.sop?.officer === "string" ? body.sop.officer : undefined } : undefined);
    if (!p) return json(res, 404, { error: "No open proposal with that id" });
    // An approved public alert can be handed to a real gateway (a SACHET or SMS provider endpoint)
    // that accepts CAP 1.2 XML: set ALERT_WEBHOOK_URL. Without it the alert stays an exercise.
    if (p.kind === "broadcast" && p.status === "approved" && process.env.ALERT_WEBHOOK_URL) {
      const b = e.world.broadcasts[e.world.broadcasts.length - 1];
      try {
        const r = await fetch(process.env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/cap+xml" }, body: e.world.capFor(b, alertLink(req, e.world.id, b.id)), signal: AbortSignal.timeout(8000) });
        if (r.ok) {
          b.delivered = { via: "alert gateway", ref: r.headers.get("x-message-id") ?? String(r.status) };
          e.world.log("policy", `Public alert ${b.id} handed to the alert gateway`);
        }
      } catch (err) {
        e.world.log("system", `Alert gateway not reachable: ${(err as Error).message}`);
      }
    }
    return json(res, 200, p);
  }

  // A person ends a public alert early (the road was reported clear): a CAP Cancel, and the page says so.
  if (path === "/api/alert/withdraw") {
    const b = e.world.withdraw(String(body.id ?? ""), String(body.reason ?? "road reported clear"));
    return b ? json(res, 200, { id: b.id, expires: b.expires, revision: b.revision }) : json(res, 404, { error: "No active alert with that id" });
  }

  if (path === "/api/fogwatch") {
    e.world.setFogWatch(!!body.on);
    return json(res, 200, { fogWatchActive: e.world.fogWatchActive });
  }

  if (path === "/api/reset") {
    e.runner.cancel();
    e.sim.vehicles = e.sim.vehicles.filter((v) => !v.id.includes("HERO") && !v.id.includes("ripple"));
    e.world.positions.delete("sim-truck-HERO");
    e.world.positions.delete("sim-tractor-HERO");
    e.world.reset();
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: "Not found" });
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ico": "image/x-icon",
};

function serveStatic(res: ServerResponse, pathname: string) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(WEB_DIST, safe);
  if (!file.startsWith(WEB_DIST)) return json(res, 403, { error: "Forbidden" });
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(WEB_DIST, "index.html");
  if (!existsSync(file)) {
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end("RoadSetu API is running. Build the web app with: npm run build -w @roadsetu/web");
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else serveStatic(res, url.pathname);
  } catch (err) {
    json(res, 400, { error: (err as Error).message });
  }
});

/** The control-room state is the same for every screen: serialise it once per change. */
const publicCache = new WeakMap<Entry, { v: number; done: number; json: string }>();
function publicJson(e: Entry): string {
  const hit = publicCache.get(e);
  if (hit && hit.v === e.world.version && hit.done === e.runner.done.length) return hit.json;
  const json = JSON.stringify({ ...e.world.publicState(), scenario: e.runner.done, replay: replayInfo(e) });
  publicCache.set(e, { v: e.world.version, done: e.runner.done.length, json });
  return json;
}

/** Open cab sockets per vehicle, so a demo car is removed once its phone has gone. */
const cabSockets = new Map<string, number>();
const CAB_GRACE_MS = 60_000;
/** At most this many demo phones per world (the public world is shared by every visitor). */
const MAX_DEMO_PHONES = 200;

const wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (ws: WebSocket, req) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const e = getWorld(url.searchParams.get("world"));
  if (!e) return ws.close(4004, "Unknown world");
  const role = url.searchParams.get("role");
  const vehicleId = url.searchParams.get("vehicleId") ?? "";
  let pending = false;
  let lastSent = "";
  const push = () => {
    if (pending || ws.readyState !== ws.OPEN) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      if (ws.readyState !== ws.OPEN) return;
      // A phone gets a message only when its own picture changed; the beat below keeps "signal lost" honest.
      const body = role === "cab" ? JSON.stringify(e.world.cabState(vehicleId)) : publicJson(e);
      if (body === lastSent) return;
      lastSent = body;
      ws.send(`{"type":"${role === "cab" ? "cab" : "state"}","serverTime":${Date.now()},"state":${body}}`);
    }, role === "cab" ? 50 : 400);
  };
  const off = e.world.onChange(push);
  if (role === "cab" && vehicleId) cabSockets.set(vehicleId, (cabSockets.get(vehicleId) ?? 0) + 1);
  // Heartbeat: the cab shows "signal lost" if beats stop.
  const beat = setInterval(() => {
    if (ws.readyState !== ws.OPEN) return;
    e.world.lastTouched = Date.now(); // an open page keeps its sandbox alive
    ws.send(JSON.stringify({ type: "beat", serverTime: Date.now() }));
  }, 5000);
  ws.on("close", () => {
    off();
    clearInterval(beat);
    if (role !== "cab" || !vehicleId) return;
    const left = (cabSockets.get(vehicleId) ?? 1) - 1;
    if (left > 0) return void cabSockets.set(vehicleId, left);
    cabSockets.delete(vehicleId);
    // A demo car whose phone has gone (tab closed, page left) leaves the road after a grace period.
    setTimeout(() => {
      if (cabSockets.has(vehicleId)) return;
      e.sim.vehicles = e.sim.vehicles.filter((v) => v.id !== vehicleId);
      e.world.positions.delete(vehicleId);
    }, CAB_GRACE_MS);
  });
  push();
});

restoreWorlds();
setInterval(() => { try { saveWorlds(); } catch (err) { console.warn(`State not saved: ${(err as Error).message}`); } }, 10_000).unref();
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    try { saveWorlds(true); console.log("State saved; shutting down"); } finally { process.exit(0); }
  });
}

server.listen(PORT, () => {
  console.log(`RoadSetu local server on http://localhost:${PORT}  (public world + judge sandboxes, simulated fleet 🎭)`);
});
