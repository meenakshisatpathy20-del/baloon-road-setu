/**
 * Impact simulation: the same foggy traffic, with and without RoadSetu.
 *
 * One carriageway of the Yamuna Expressway in dense fog. A vehicle stops suddenly at km 125
 * (as the first car did on 16 Dec 2025). Vehicles behind it see it only inside the visibility,
 * react after a delay and brake as hard as they can. We count rear-end impacts.
 *
 * With RoadSetu, a share of vehicles carry the app. Their phones post positions every 2 s to the
 * real RoadSetu World (the same code the server runs): trust rules, auto-flare, probes, block
 * signals, step-down speeds, the distant signal and the virtual tail-light all decide what each
 * of those drivers is told. Nothing here is a shortcut around the product's own rules.
 *
 * Run: npm run impact -w @roadsetu/server   (writes docs/impact.json and prints a table)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { VehicleKind } from "@roadsetu/brain";
import { World } from "../src/world.js";

const DT = 0.1; // s
const INCIDENT_KM = 125;
const SPAWN_KM = 112; // 13 km upstream: beyond the 5 km distant signal
const WARMUP_S = 600; // traffic reaches steady state before the incident
const AFTER_S = 900; // watch 15 minutes after the incident
const POST_EVERY_S = 2; // phones post like the real cab

export interface Assumptions {
  visM: number;
  flowPerHour: number;
  adoption: number; // share of vehicles with the app
  compliance: number; // share of app drivers who follow the advice
  reportShare: number; // share of stopped app drivers who say "gaadi ruki hai" by voice
  reactionS: number;
  hazardSight: number; // a vehicle flashing hazard lights is noticed this many times farther away
  warnedHeadwayS: number; // the gap an app driver keeps after "keep a gap" in a red zone
  headwayS: number; // the time gap drivers keep in fog (they bunch up to keep tail-lights in view)
  desired: Record<"car" | "truck" | "bus", [number, number]>; // mean, sd km/h in fog without warning
  brakeG: Record<"car" | "truck" | "bus", number>; // emergency braking
  mix: Record<"car" | "truck" | "bus", number>;
}

export const BASE: Assumptions = {
  visM: 40,
  flowPerHour: 900,
  adoption: 0,
  compliance: 0.8,
  reportShare: 0.5,
  reactionS: 1.5,
  hazardSight: 1,
  warnedHeadwayS: 0,
  headwayS: 1.2,
  desired: { car: [62, 8], truck: [50, 6], bus: [55, 6] },
  brakeG: { car: 0.6, truck: 0.45, bus: 0.45 },
  mix: { car: 0.65, truck: 0.25, bus: 0.1 },
};

interface Veh {
  id: string;
  kind: "car" | "truck" | "bus";
  x: number; // m from the spawn point, increasing downstream
  v: number; // m/s
  vDes: number;
  app: boolean;
  complies: boolean;
  reports: boolean;
  target: number; // m/s, what the app currently advises (Infinity if nothing)
  warned: boolean; // in or approaching a red zone, and following the advice: hazard flash + gap
  hist: { t: number; x: number; v: number }[];
  crashed: boolean;
  stoppedAt: number | null;
  reported: boolean;
  samples: { t: number; speedKmh: number; accelG: number }[];
  lastV: number;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function gauss(r: () => number, m: number, sd: number) {
  const u = Math.max(1e-9, r()), w = r();
  return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
}

export interface Outcome {
  impacts: number; // vehicle-to-vehicle rear-end impacts
  severe: number; // impacts at a closing speed of 30 km/h or more
  meanImpactKmh: number;
  maxImpactKmh: number;
  heavyInvolved: number; // trucks and buses in an impact
  firstWarningS: number | null; // after the incident, when the first app phone was told of danger
  warmupImpacts: number; // sanity check: must be 0 (no crashes without an incident)
}

export function runOnce(a: Assumptions, seed: number): Outcome {
  const traffic = rng(seed); // the traffic is identical across adoption levels
  const fleet = rng(seed * 7919 + 13); // who carries the app
  const now = { t: 0 };
  const T0 = Date.parse("2026-12-16T00:30:00Z"); // 06:00 IST, in the fog season
  const world = new World(`impact-${seed}`, "yamuna-mathura", () => T0 + now.t * 1000);
  const incidentX = (INCIDENT_KM - SPAWN_KM) * 1000;
  const vs: Veh[] = [];
  let nextSpawn = 0;
  let n = 0;
  let incidentVeh: Veh | null = null;
  const impacts: { kmh: number; heavy: number }[] = [];
  let warmupImpacts = 0;
  let firstWarning: number | null = null;
  const delaySteps = Math.round(a.reactionS / DT);
  const end = WARMUP_S + AFTER_S;

  const kmOf = (x: number) => SPAWN_KM + x / 1000;

  for (let step = 0; step * DT < end; step++) {
    now.t = step * DT;
    // Arrivals: shifted exponential headways, at least the following gap.
    if (now.t >= nextSpawn) {
      const last = vs[vs.length - 1];
      if (!last || last.x > 30) {
        const r = traffic();
        const kind = r < a.mix.car ? "car" : r < a.mix.car + a.mix.truck ? "truck" : "bus";
        const [m, sd] = a.desired[kind];
        const vDes = Math.max(25, gauss(traffic, m, sd)) / 3.6;
        const app = fleet() < a.adoption;
        const v0 = last ? Math.min(vDes, Math.max(last.v, 5)) : vDes;
        vs.push({ id: `phone-${kind}-${n++}`, kind, x: 0, v: v0, vDes, app, complies: app && fleet() < a.compliance, reports: app && fleet() < a.reportShare, target: Infinity, warned: false, hist: [], crashed: false, stoppedAt: null, reported: false, samples: [], lastV: v0 });
      }
      const mean = 3600 / a.flowPerHour;
      nextSpawn = now.t + Math.max(1.0, -Math.log(1 - traffic()) * (mean - 1.0) + 1.0);
    }

    // The incident: the first vehicle to pass the spot after warm-up stops suddenly.
    if (!incidentVeh && now.t >= WARMUP_S) {
      const cand = vs.filter((v) => v.x >= incidentX - 50 && v.x < incidentX).sort((p, q) => p.x - q.x)[0];
      if (cand) { incidentVeh = cand; cand.crashed = true; cand.v = 0; cand.stoppedAt = now.t; cand.samples.push({ t: T0 + now.t * 1000, speedKmh: 0, accelG: 3 }); }
    }

    // Record what each driver will perceive later (reaction delay).
    for (const v of vs) { v.hist.push({ t: now.t, x: v.x, v: v.v }); if (v.hist.length > delaySteps + 2) v.hist.shift(); }

    // Phones post every 2 s; the World recomputes; each app driver hears the cab state.
    if (step % Math.round(POST_EVERY_S / DT) === 0) {
      for (const v of vs) {
        if (!v.app || v.x < 0) continue;
        const samples = v.samples.filter((s) => s.t >= T0 + now.t * 1000 - 3000);
        world.updateVehicle({ vehicleId: v.id, kind: v.kind as VehicleKind, km: kmOf(v.x), dir: "up", speedKmh: v.v * 3.6, samples, lang: "en" });
        if (v.reports && !v.reported && v.stoppedAt != null && now.t - v.stoppedAt > 20) {
          v.reported = true;
          world.addReading({ kind: "stopped", source: "driver_voice", senderId: v.id, km: kmOf(v.x), dir: "up" });
        }
      }
      world.recompute();
      for (const v of vs) {
        if (!v.app) continue;
        const cab = world.cabState(v.id);
        if (!cab) continue;
        const toMs = (k: number) => k / 3.6;
        let target = Infinity;
        if (cab.message.maxKmh != null && (cab.message.state === "danger" || cab.message.state === "slow" || cab.message.state === "hold")) target = toMs(cab.message.maxKmh);
        if (cab.message.state === "hold") target = Math.min(target, toMs(20));
        if (cab.ahead) {
          // Distant signal: slow calmly (1.5 m/s²) so as to enter the red zone at 40 km/h, 2 km before the hazard.
          const d = Math.max(0, cab.ahead.distanceM - 2000);
          target = Math.min(target, Math.sqrt(toMs(40) ** 2 + 2 * 1.5 * d));
        }
        if (cab.message.state === "tail" && cab.message.big) {
          const d = parseFloat(cab.message.big) * (cab.message.big.includes("km") ? 1000 : 1);
          if (Number.isFinite(d)) target = Math.min(target, Math.sqrt(2 * 2 * Math.max(0, d - 30)));
        }
        if (firstWarning == null && incidentVeh && (cab.message.state === "danger" || cab.ahead)) firstWarning = now.t - WARMUP_S;
        v.target = v.complies ? target : Infinity;
        v.warned = v.complies && (cab.message.state === "danger" || cab.ahead != null);
      }
    }

    // Driving: each driver acts on what they saw reactionS ago (delayed car-following, sight-limited).
    const order = [...vs].sort((p, q) => q.x - p.x); // downstream first
    const acc = new Map<Veh, number>();
    for (let i = 0; i < order.length; i++) {
      const me = order[i];
      if (me.crashed) { acc.set(me, 0); continue; }
      const seen = me.hist[0];
      const leader = order[i - 1];
      const vWish = Math.min(me.vDes, me.target);
      const aMax = 1.0, bComf = 2.0, bMax = a.brakeG[me.kind] * 9.81;
      // Free road: approach the wished speed (calm braking if above it).
      let a1 = me.v <= vWish ? aMax * (1 - (me.v / Math.max(vWish, 0.1)) ** 4) : -Math.min(bComf, (me.v - vWish) * 0.5 + 0.3);
      if (leader) {
        const ls = leader.hist[0];
        const seenGap = ls.x - seen.x - 7; // bumper to bumper, as it was reactionS ago
        // A leader flashing hazard lights (told to by its cab) is noticed farther away in fog.
        const sight = leader.warned && leader.v < leader.lastV + 0.01 ? a.visM * a.hazardSight : a.visM;
        if (seenGap <= sight) {
          // Seen (reactionS ago). Like the Human Driver Model (Treiber et al., 2006), the driver
          // projects the leader forward at the speed they saw, so normal following stays stable,
          // but anything sudden (a stop, hard braking) is noticed only reactionS late.
          const gap = ls.x + ls.v * a.reactionS - me.x - 7;
          const dv = me.v - ls.v;
          const T = me.warned ? Math.max(a.headwayS, a.warnedHeadwayS) : a.headwayS;
          const sStar = 2 + Math.max(0, me.v * T + (me.v * dv) / (2 * Math.sqrt(aMax * bComf)));
          const aIdm = aMax * (1 - (me.v / Math.max(vWish, 0.1)) ** 4 - (sStar / Math.max(gap, 0.1)) ** 2);
          a1 = Math.min(a1, aIdm);
        }
      }
      acc.set(me, Math.max(-bMax, a1));
    }
    for (const v of vs) {
      if (v.crashed) continue;
      const aa = acc.get(v) ?? 0;
      v.lastV = v.v;
      v.v = Math.max(0, v.v + aa * DT);
      v.x += v.v * DT;
      if (v.app) v.samples.push({ t: T0 + now.t * 1000, speedKmh: v.v * 3.6, accelG: Math.abs(aa) / 9.81 });
      if (v.samples.length > 40) v.samples.splice(0, v.samples.length - 40);
      if (v.v < 0.8) { if (v.stoppedAt == null) v.stoppedAt = now.t; } else if (v.v > 4) v.stoppedAt = null;
    }
    // Collisions: a follower that reaches its leader's rear.
    const sorted = [...vs].sort((p, q) => q.x - p.x);
    for (let i = 1; i < sorted.length; i++) {
      const lead = sorted[i - 1], me = sorted[i];
      if (me.crashed) continue;
      if (lead.x - me.x < 5) {
        const closing = (me.v - lead.v) * 3.6;
        if (closing > 1) {
          if (now.t < WARMUP_S) warmupImpacts++;
          else {
            impacts.push({ kmh: closing, heavy: (me.kind !== "car" ? 1 : 0) + (lead.kind !== "car" ? 1 : 0) });
            if (process.env.DEBUG) console.error(`t+${Math.round(now.t - WARMUP_S)} ${me.app ? "APP" : "-"} ${me.kind} hit at ${kmOf(me.x).toFixed(3)} closing ${closing.toFixed(0)}`);
          }
          me.crashed = true; me.v = 0; me.x = lead.x - 5; me.stoppedAt = now.t;
          if (me.app) me.samples.push({ t: T0 + now.t * 1000, speedKmh: 0, accelG: 3 });
          if (process.env.DEBUG && me.app) console.error(`t+${Math.round(now.t - WARMUP_S)} app ${me.kind} crash at ${kmOf(me.x).toFixed(3)} closing ${closing.toFixed(0)}; samples ${JSON.stringify(me.samples.slice(-35).filter((_, i) => i % 5 === 0).map((x) => [Math.round(x.speedKmh), +x.accelG.toFixed(2)]))}`);
        } else { me.x = lead.x - 5; me.v = Math.min(me.v, lead.v); }
      }
    }
    // Vehicles past the end of the stretch leave.
    for (let i = vs.length - 1; i >= 0; i--) if (vs[i].x > incidentX + 3000) vs.splice(i, 1);
  }
  const sev = impacts.filter((i) => i.kmh >= 30);
  return {
    impacts: impacts.length,
    severe: sev.length,
    meanImpactKmh: impacts.length ? impacts.reduce((s, i) => s + i.kmh, 0) / impacts.length : 0,
    maxImpactKmh: impacts.length ? Math.max(...impacts.map((i) => i.kmh)) : 0,
    heavyInvolved: impacts.reduce((s, i) => s + i.heavy, 0),
    firstWarningS: firstWarning,
    warmupImpacts,
  };
}

export function runMany(a: Assumptions, seeds: number[]) {
  const outs = seeds.map((s) => runOnce(a, s));
  const mean = (f: (o: Outcome) => number) => outs.reduce((s, o) => s + f(o), 0) / outs.length;
  const warned = outs.map((o) => o.firstWarningS).filter((x): x is number => x != null).sort((p, q) => p - q);
  return {
    impacts: mean((o) => o.impacts),
    severe: mean((o) => o.severe),
    meanImpactKmh: mean((o) => o.meanImpactKmh),
    maxImpactKmh: mean((o) => o.maxImpactKmh),
    heavyInvolved: mean((o) => o.heavyInvolved),
    warmupImpacts: outs.reduce((s, o) => s + o.warmupImpacts, 0),
    firstWarningMedianS: warned.length ? warned[Math.floor(warned.length / 2)] : null,
    runs: outs.length,
  };
}

/** Hard conditions and changed assumptions: each row is the same traffic without and with 25% app users. */
export const ROBUSTNESS: [string, Partial<Assumptions>][] = [
  ["Base case (40 m fog)", {}],
  ["Only half of app drivers follow the advice", { compliance: 0.5 }],
  ["Slow reactions (2.5 s, the design value)", { reactionS: 2.5 }],
  ["Heavy traffic (1,200 vehicles/h)", { flowPerHour: 1200 }],
  ["Light traffic (500 vehicles/h)", { flowPerHour: 500 }],
  ["Night, no fog: unlit road, headlights show a dark obstacle at ~70 m; light traffic", { visM: 70, flowPerHour: 400, desired: { car: [75, 10], truck: [60, 6], bus: [65, 6] } }],
  ["Heavy rain: ~150 m visibility, wet-road braking", { visM: 150, desired: { car: [70, 10], truck: [55, 6], bus: [60, 6] }, brakeG: { car: 0.45, truck: 0.35, bus: 0.35 } }],
];

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const seeds = Array.from({ length: Number(process.env.SEEDS ?? 20) }, (_, i) => 1000 + i);
  if (process.argv.includes("--robust")) {
    const lines = ["| Condition | Severe impacts, no app | Severe impacts, 25% app | Change |", "|---|---|---|---|"];
    const out: Record<string, unknown>[] = [];
    for (const [name, over] of ROBUSTNESS) {
      const none = runMany({ ...BASE, ...over, adoption: 0 }, seeds);
      const some = runMany({ ...BASE, ...over, adoption: 0.25 }, seeds);
      const ch = none.severe ? Math.round((100 * (some.severe - none.severe)) / none.severe) : 0;
      out.push({ name, none, some });
      lines.push(`| ${name} | ${none.severe.toFixed(1)} | ${some.severe.toFixed(1)} | ${ch > 0 ? "+" : ""}${ch}% |`);
      console.error(lines[lines.length - 1]);
    }
    const f = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/impact-robustness.json");
    writeFileSync(f, JSON.stringify({ seeds: seeds.length, rows: out }, null, 2));
    console.log(lines.join("\n"));
    process.exit(0);
  }
  const rows: Record<string, unknown>[] = [];
  const table: string[] = ["| Visibility | App share | Cab advice | Rear-end impacts | Severe (≥30 km/h) | Mean impact km/h | Trucks/buses hit | First app warning |", "|---|---|---|---|---|---|---|---|"];
  const configs: [string, Partial<Assumptions>][] = [];
  for (const visM of [40, 80]) {
    configs.push(["none", { visM, adoption: 0 }]);
    for (const adoption of [0.1, 0.25, 0.5]) configs.push(["RoadSetu (speed advice)", { visM, adoption }]);
  }
  // Tested and rejected: also telling app drivers to open a 2 s gap and flash hazard lights.
  // Drivers who brake to open a gap get hit from behind, so the cab does not say it.
  for (const adoption of [0.1, 0.25]) configs.push(["+ keep a gap, flash hazards (rejected)", { visM: 40, adoption, hazardSight: 1.5, warnedHeadwayS: 2 }]);
  for (const [advice, over] of configs) {
    const a = { ...BASE, ...over };
    const r = runMany(a, seeds);
    rows.push({ advice, visM: a.visM, adoption: a.adoption, ...r });
    table.push(`| ${a.visM} m | ${Math.round(a.adoption * 100)}% | ${a.adoption ? advice : "–"} | ${r.impacts.toFixed(1)} | ${r.severe.toFixed(1)} | ${r.meanImpactKmh.toFixed(0)} | ${r.heavyInvolved.toFixed(1)} | ${r.firstWarningMedianS == null ? "–" : `${Math.round(r.firstWarningMedianS)} s`} |`);
    console.error(table[table.length - 1]);
  }
  const out = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/impact.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ assumptions: BASE, seeds: seeds.length, rows }, null, 2));
  console.log(table.join("\n"));
}
