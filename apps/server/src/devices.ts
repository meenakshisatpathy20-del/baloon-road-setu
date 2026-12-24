import { createHmac, randomBytes } from "node:crypto";
import type { Dir, VehicleKind } from "@roadsetu/brain";
import type { World } from "./world.js";

/**
 * The physical layer: roadside signboard nodes (an ESP32 with a display, or the same node simulated in a browser)
 * and pay-per-use access to the live feed for fleet operators, billed over UPI.
 *
 * Both are in memory. The UPI side is a sandbox: no money moves, the "gateway" is this server, and every screen says so.
 */

// ───────────────────────────── Signboard nodes ─────────────────────────────

/** What one board shows: built from the same signal and the same speed rule as the cab. */
export interface BoardFrame {
  km: number;
  dir: Dir;
  towards: string;
  state: string;
  car: number;
  truck: number;
  /** Two short lines for the LED board, Hindi first, then English. */
  line1: string;
  line2: string;
  /** Board colour as hex, for an RGB LED or a TFT. */
  color: string;
  /** Seconds until the node should ask again. */
  pollS: number;
  /** A short checksum of what the board should show, so the control room can tell a stuck board. */
  frameId: string;
  at: string;
}

const COLORS: Record<string, string> = { clear: "#36d16b", slow: "#ffc21a", danger: "#ff4d3d", hold: "#c9a7ff", nodata: "#ffc21a" };

function ascii(s: string) {
  return s.replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();
}

export function boardFrame(w: World, km: number, dir: Dir): BoardFrame {
  const sig = w.signalAt(km, dir);
  const now = w.clock();
  const state = sig?.state ?? "nodata";
  const car = w.speedAdvice(sig, km, "car" as VehicleKind, now).kmh;
  const truck = w.speedAdvice(sig, km, "truck" as VehicleKind, now).kmh;
  let line1 = "सुरक्षित चलें";
  let line2 = "DRIVE SAFE";
  if (state === "danger") {
    const d = sig?.hazardDistM != null ? ` ${(Math.floor(sig.hazardDistM / 100) / 10).toFixed(1)} KM` : "";
    line1 = "खतरा आगे · वाहन रुका";
    line2 = `STOPPED VEHICLE${d}`;
  } else if (state === "hold") {
    line1 = "बहुत कम दृश्यता";
    line2 = "HOLD · WAIT FOR CONVOY";
  } else if (state === "slow") {
    const why = (sig?.reason ?? "").toLowerCase();
    if (sig?.visM) { line1 = `धुंध · ${sig.visM} m`; line2 = `FOG ${sig.visM} M · SLOW DOWN`; }
    else if (/tractor|slow vehicle|cart/.test(why)) { line1 = "आगे धीमा वाहन"; line2 = "SLOW VEHICLE AHEAD"; }
    else { line1 = "धीरे चलें"; line2 = "SLOW DOWN"; }
  } else if (state === "nodata") {
    line1 = "सावधानी से चलें";
    line2 = "NO FRESH DATA · CARE";
  }
  const frameId = createHmac("sha1", "frame").update(`${state}|${car}|${truck}|${line2}`).digest("hex").slice(0, 8);
  return {
    km: Math.round(km),
    dir,
    towards: w.corridor.dirNames?.[dir] ?? dir,
    state,
    car,
    truck,
    line1,
    line2,
    color: COLORS[state] ?? "#ffc21a",
    pollS: state === "clear" ? 5 : 2,
    frameId,
    at: new Date(now).toISOString(),
  };
}

/** One line for a small microcontroller: no JSON parser needed. */
export function boardText(f: BoardFrame): string {
  return [f.state.toUpperCase(), f.car, f.truck, ascii(f.line2), f.color.replace("#", ""), f.pollS, f.frameId].join("|");
}

export interface BoardNode {
  nodeId: string;
  world: string;
  km: number;
  dir: Dir;
  kind: "esp32" | "browser-sim";
  firstSeen: number;
  lastSeen: number;
  polls: number;
  /** The frame the node says it is showing (it reports it on each poll). */
  shown: string | null;
  /** The frame it should be showing now. */
  expected: string;
  rssi: number | null;
  uptimeS: number | null;
}

const nodes = new Map<string, BoardNode>();
const MAX_NODES = 400;

export function boardHeartbeat(world: string, nodeId: string, km: number, dir: Dir, expected: string, q: URLSearchParams) {
  const id = nodeId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  if (!id) return;
  const key = `${world}:${id}`;
  if (!nodes.has(key) && nodes.size >= MAX_NODES) {
    const oldest = [...nodes.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
    if (oldest) nodes.delete(oldest[0]);
  }
  const now = Date.now();
  const n = nodes.get(key) ?? { nodeId: id, world, km, dir, kind: "browser-sim", firstSeen: now, lastSeen: now, polls: 0, shown: null, expected, rssi: null, uptimeS: null };
  n.km = Math.round(km);
  n.dir = dir;
  n.kind = q.get("hw") === "esp32" ? "esp32" : "browser-sim";
  n.lastSeen = now;
  n.polls++;
  n.shown = q.get("shown")?.slice(0, 16) || null;
  n.expected = expected;
  const rssi = Number(q.get("rssi"));
  n.rssi = Number.isFinite(rssi) && q.get("rssi") !== null ? rssi : null;
  const up = Number(q.get("up"));
  n.uptimeS = Number.isFinite(up) && q.get("up") !== null ? up : null;
  nodes.set(key, n);
}

/** All boards of one world, with their health: online, stale (showing an old frame) or offline. */
export function boardList(world: string, frameNow: (km: number, dir: Dir) => string) {
  const now = Date.now();
  return [...nodes.values()]
    .filter((n) => n.world === world && now - n.lastSeen < 120_000) // a board silent for 2 min is forgotten
    .sort((a, b) => a.km - b.km)
    .map((n) => {
      const ageS = Math.round((now - n.lastSeen) / 1000);
      const expected = frameNow(n.km, n.dir);
      const health = ageS > 15 ? "offline" : n.shown && n.shown !== expected && ageS > 3 ? "stale" : "ok";
      return { ...n, expected, ageS, health };
    });
}

// ───────────────────────────── Fleet billing over UPI (sandbox) ─────────────────────────────

/** Price: 10 paise a lookup. Packs a fleet can buy. */
export const PACKS = [
  { rupees: 10, lookups: 100 },
  { rupees: 50, lookups: 600 },
  { rupees: 100, lookups: 1300 },
];

export const SANDBOX_VPA = "roadsetu.sandbox@nopay";

interface Fleet {
  fleetId: string;
  name: string;
  apiKey: string;
  credits: number;
  createdAt: number;
  used: number;
  ledger: { at: number; type: "topup" | "lookup" | "refused"; delta: number; note: string }[];
}

interface Order {
  orderId: string;
  fleetId: string;
  rupees: number;
  lookups: number;
  status: "pending" | "paid" | "failed";
  createdAt: number;
  paidAt?: number;
  utr?: string;
  upi: string;
}

const fleets = new Map<string, Fleet>(); // by apiKey
const orders = new Map<string, Order>();
const SECRET = randomBytes(16).toString("hex");
const MAX_FLEETS = 500;

function log(f: Fleet, type: Fleet["ledger"][number]["type"], delta: number, note: string) {
  f.ledger.unshift({ at: Date.now(), type, delta, note });
  if (f.ledger.length > 40) f.ledger.length = 40;
}

export function createFleet(name: string): Fleet {
  if (fleets.size >= MAX_FLEETS) {
    const oldest = [...fleets.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
    if (oldest) fleets.delete(oldest.apiKey);
  }
  const f: Fleet = {
    fleetId: "flt_" + randomBytes(4).toString("hex"),
    name: (name || "My fleet").replace(/[<>]/g, "").slice(0, 40),
    apiKey: "rs_test_" + randomBytes(12).toString("hex"),
    credits: 0,
    createdAt: Date.now(),
    used: 0,
    ledger: [],
  };
  fleets.set(f.apiKey, f);
  return f;
}

export function fleetByKey(key: string | null | undefined): Fleet | null {
  return key ? fleets.get(key) ?? null : null;
}

export function fleetView(f: Fleet) {
  return {
    fleetId: f.fleetId,
    name: f.name,
    apiKey: f.apiKey,
    credits: f.credits,
    used: f.used,
    ledger: f.ledger,
    orders: [...orders.values()].filter((o) => o.fleetId === f.fleetId).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10),
    sandbox: true,
  };
}

/** A UPI collect order. The link uses the standard UPI deep-link format with a sandbox payee, so no real app can pay it. */
export function createOrder(f: Fleet, rupees: number): Order | null {
  const pack = PACKS.find((p) => p.rupees === rupees);
  if (!pack) return null;
  const orderId = "ord_" + randomBytes(5).toString("hex");
  const upi =
    `upi://pay?pa=${encodeURIComponent(SANDBOX_VPA)}&pn=${encodeURIComponent("RoadSetu Sandbox")}` +
    `&am=${pack.rupees.toFixed(2)}&cu=INR&tr=${orderId}&tn=${encodeURIComponent("SANDBOX DO NOT PAY " + pack.lookups + " lookups")}`;
  const o: Order = { orderId, fleetId: f.fleetId, rupees: pack.rupees, lookups: pack.lookups, status: "pending", createdAt: Date.now(), upi };
  orders.set(orderId, o);
  if (orders.size > 2000) orders.delete(orders.keys().next().value!);
  return o;
}

/** The payment gateway's callback, signed as a real gateway would sign it. */
export function sandboxGatewayEvent(orderId: string, outcome: "success" | "failure") {
  const body = JSON.stringify({ orderId, outcome, utr: outcome === "success" ? String(Math.floor(1e11 + Math.random() * 9e11)) : null, at: Date.now() });
  const signature = createHmac("sha256", SECRET).update(body).digest("hex");
  return { body, signature };
}

/** Verifies the callback's signature, then credits the fleet exactly once. */
export function applyPayment(body: string, signature: string): { ok: boolean; error?: string; order?: Order } {
  const want = createHmac("sha256", SECRET).update(body).digest("hex");
  if (want !== signature) return { ok: false, error: "Bad signature" };
  const ev = JSON.parse(body) as { orderId: string; outcome: string; utr: string | null };
  const o = orders.get(ev.orderId);
  if (!o) return { ok: false, error: "Unknown order" };
  if (o.status !== "pending") return { ok: true, order: o }; // idempotent: a repeated callback never credits twice
  const f = [...fleets.values()].find((x) => x.fleetId === o.fleetId);
  if (!f) return { ok: false, error: "Unknown fleet" };
  if (ev.outcome === "success") {
    o.status = "paid";
    o.paidAt = Date.now();
    o.utr = ev.utr ?? undefined;
    f.credits += o.lookups;
    log(f, "topup", o.lookups, `UPI ₹${o.rupees} · UTR ${o.utr} (sandbox)`);
  } else {
    o.status = "failed";
    log(f, "topup", 0, `UPI ₹${o.rupees} failed (sandbox)`);
  }
  return { ok: true, order: o };
}

/** Takes one lookup. False when the balance is empty (the API then answers 402 Payment Required). */
export function charge(f: Fleet, note: string): boolean {
  if (f.credits <= 0) {
    log(f, "refused", 0, `${note}: no credits`);
    return false;
  }
  f.credits--;
  f.used++;
  log(f, "lookup", -1, note);
  return true;
}

// ───────────────────────────── Safe-driving rewards to FASTag (sandbox) ─────────────────────────────

/** A trip earns ₹2 per km (at most ₹50) when the driver kept within the advised speed at least 85% of the time over 2 km or more. */
export const REWARD = { perKm: 2, cap: 50, minKm: 2, minPct: 85 };

export interface TripRecord { sec: number; within: number; kmFirst: number; kmLast: number }

export function tripReward(t: TripRecord | undefined) {
  if (!t) return { eligible: false, km: 0, withinPct: null as number | null, rupees: 0, why: "No trip recorded for this phone" };
  const km = Math.round(Math.abs(t.kmLast - t.kmFirst) * 10) / 10;
  const withinPct = t.sec > 0 ? Math.round((100 * t.within) / t.sec) : null;
  const rupees = Math.min(REWARD.cap, Math.floor(km * REWARD.perKm));
  if (km < REWARD.minKm) return { eligible: false, km, withinPct, rupees: 0, why: `Drive at least ${REWARD.minKm} km` };
  if (withinPct == null || withinPct < REWARD.minPct) return { eligible: false, km, withinPct, rupees: 0, why: `Keep within the advised speed at least ${REWARD.minPct}% of the time` };
  return { eligible: true, km, withinPct, rupees, why: "Safe trip" };
}

/** India's vehicle registration number, e.g. UP12AT4471 or DL3CAB1234 (spaces allowed). */
export function validVrn(v: string): string | null {
  const s = v.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(s) ? s : null;
}

const wallets = new Map<string, { vrn: string; balance: number; trips?: number; km?: number; pctSum?: number; ledger: { at: number; rupees: number; txn: string; note: string }[] }>();
const claimed = new Set<string>();

/** Credits the reward to the vehicle's FASTag wallet once per trip (NETC-style transaction id; no money moves). */
export function claimReward(tripKey: string, vrnIn: string, t: TripRecord | undefined) {
  const vrn = validVrn(vrnIn);
  if (!vrn) return { ok: false as const, error: "Give a vehicle number like UP12AT4471" };
  if (claimed.has(tripKey)) return { ok: false as const, error: "This trip's reward is already claimed" };
  const r = tripReward(t);
  if (!r.eligible) return { ok: false as const, error: r.why, reward: r };
  claimed.add(tripKey);
  if (claimed.size > 5000) claimed.delete(claimed.values().next().value!);
  const w = wallets.get(vrn) ?? { vrn, balance: 0, ledger: [] };
  const txn = "NETC" + randomBytes(5).toString("hex").toUpperCase();
  w.balance += r.rupees;
  w.trips = (w.trips ?? 0) + 1;
  w.km = Math.round(((w.km ?? 0) + r.km) * 10) / 10;
  w.pctSum = (w.pctSum ?? 0) + (r.withinPct ?? 0);
  w.ledger.unshift({ at: Date.now(), rupees: r.rupees, txn, note: `Safe trip ${r.km} km, ${r.withinPct}% within advice (sandbox)` });
  w.ledger.length = Math.min(w.ledger.length, 20);
  wallets.set(vrn, w);
  if (wallets.size > 2000) wallets.delete(wallets.keys().next().value!);
  return { ok: true as const, vrn, txn, credited: r.rupees, balance: w.balance, reward: r, sandbox: true };
}

export function wallet(vrnIn: string) {
  const vrn = validVrn(vrnIn);
  return vrn ? wallets.get(vrn) ?? { vrn, balance: 0, ledger: [] } : null;
}

/** The safe-driving leaderboard: vehicles ranked by km driven within the advice. Numbers are masked (UP12••4471). */
export function leaderboard(limit = 10) {
  const mask = (v: string) => v.slice(0, 4) + "••" + v.slice(-4);
  const rows = [...wallets.values()]
    .filter((w) => (w.trips ?? 0) > 0)
    .map((w) => ({ vrn: w.vrn, who: mask(w.vrn), trips: w.trips ?? 0, km: w.km ?? 0, withinPct: Math.round((w.pctSum ?? 0) / (w.trips ?? 1)), earned: w.balance, score: Math.round((w.km ?? 0) * ((w.pctSum ?? 0) / (w.trips ?? 1)) / 10) }))
    .sort((a, b) => b.score - a.score || b.km - a.km);
  return { rows: rows.slice(0, limit).map(({ vrn, ...r }, i) => ({ rank: i + 1, ...r })), total: rows.length, rankOf: (vrn: string) => rows.findIndex((r) => r.vrn === vrn) + 1 };
}

/** Offline reports synced per world: how many arrived late, how late, how many were dropped. */
const syncs = new Map<string, { synced: number; dropped: number; duplicates: number; delays: number[] }>();
export function noteSync(world: string, what: "synced" | "dropped" | "duplicates", agoS = 0) {
  const s = syncs.get(world) ?? { synced: 0, dropped: 0, duplicates: 0, delays: [] };
  s[what]++;
  if (what === "synced") s.delays = [...s.delays, agoS].slice(-200);
  syncs.set(world, s);
}
export function syncStats(world: string) {
  const s = syncs.get(world) ?? { synced: 0, dropped: 0, duplicates: 0, delays: [] };
  const d = [...s.delays].sort((a, b) => a - b);
  return { synced: s.synced, dropped: s.dropped, duplicates: s.duplicates, medianOfflineS: d.length ? d[Math.floor(d.length / 2)] : null, maxOfflineS: d.length ? d[d.length - 1] : null };
}
