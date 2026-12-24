/**
 * The Setu Crew scorecard: every test situation (src/crewEval.ts) twice, once with the rules alone and
 * once with the four agents, on a fresh world each time. Writes eval/crew-scorecard.json, which the
 * Scorecard page shows. Needs a model (AGENT_LLM_URL / AGENT_LLM_MODEL / AGENT_LLM_KEY).
 *
 *   npm run eval-crew -w @roadsetu/server
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { World } from "../src/world.js";
import { runCrew, type CrewRun } from "../src/crew.js";
import { EVAL_CASES, score, type ProbeResult } from "../src/crewEval.js";
import { llmConfig } from "../src/llm.js";

const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

interface Row {
  id: string; title: string; kind: string; heldOut: boolean; reconstruction: unknown;
  rules: ProbeResult[]; crew: ProbeResult[];
  model: string; ms: number; agentMs: CrewRun["agentMs"]; runsRight: number; repeats: number; allMs: number[];
  agentProposed: number; agentAdded: number; verifierRemoved: { what: string; why: string }[]; guardBlocked: { what: string; why: string }[];
  actionsProposed: string[]; actionsBlocked: { what: string; why: string }[];
  message: { by: string; rejected?: string; en?: string } | null;
}

const REPEATS = Math.max(1, Number(process.env.EVAL_REPEATS ?? 3));
const rows: Row[] = [];
for (const cs of EVAL_CASES) {
  const make = () => { const w = new World(`eval-${cs.id}`, cs.corridorId ?? "rural-sugar-belt"); w.fogWatchActive = false; for (const n of cs.notes) w.addNote(n.km, "up", n.text, n.from); w.recompute(); return w; };
  const r0 = await runCrew(make(), { weather: cs.weather, notes: cs.notes, useModel: false });
  // The model is not deterministic: run the crew REPEATS times; the case counts as right only if every run is.
  const runs: CrewRun[] = [];
  for (let i = 0; i < REPEATS; i++) runs.push(await runCrew(make(), { weather: cs.weather, notes: cs.notes }));
  const worstRun = runs.find((r) => !score(cs, r.applied, r.actions).every((p) => p.ok)) ?? runs[0];
  const r1 = worstRun;
  const runsRight = runs.filter((r) => score(cs, r.applied, r.actions).every((p) => p.ok)).length;
  const what = (i: { fromKm: number; toKm: number; surface: string; visCapM: number | null }) => `km ${i.fromKm}–${i.toKm} ${i.surface}${i.visCapM != null ? ` ${i.visCapM} m` : ""}`;
  rows.push({
    id: cs.id, title: cs.title, kind: cs.kind, heldOut: !!cs.heldOut, reconstruction: cs.reconstruction ?? null,
    rules: score(cs, r0.applied, r0.actions), crew: score(cs, r1.applied, r1.actions),
    model: r1.model, ms: Math.round(runs.reduce((a, r) => a + r.ms, 0) / runs.length), agentMs: r1.agentMs, runsRight, repeats: REPEATS, allMs: runs.map((r) => r.ms),
    agentProposed: r1.proposed.length,
    agentAdded: r1.applied.filter((a) => a.by === "agent").length,
    verifierRemoved: r1.removedByVerifier.map((x) => ({ what: what(x.item), why: x.why })),
    guardBlocked: r1.blockedByGuard.map((x) => ({ what: what(x.item), why: x.why })),
    actionsProposed: r1.actions.filter((a) => a.status === "proposed").map((a) => a.text),
    actionsBlocked: r1.actions.filter((a) => a.status === "blocked").map((a) => ({ what: `${a.kind}: ${a.text.slice(0, 80)}`, why: a.why ?? "" })),
    message: r1.message ? { by: r1.message.by, rejected: r1.message.rejected, en: r1.message.en } : null,
  });
  await new Promise((r) => setTimeout(r, 1500)); // stay under the 50 requests a minute quota
  const ok = (x: ProbeResult[]) => (x.every((p) => p.ok) ? "✓" : "✗");
  console.log(`${cs.id.padEnd(18)} rules ${ok(rows.at(-1)!.rules)}  crew ${ok(rows.at(-1)!.crew)} (${runsRight}/${REPEATS} runs)  ${(r1.ms / 1000).toFixed(1)} s  ${r1.model}`);
}

const agg = (k: "rules" | "crew", only?: (r: Row) => boolean) => {
  const set = only ? rows.filter(only) : rows;
  const probes = set.flatMap((r) => r[k]);
  const haz = probes.filter((p) => p.hazard), safe = probes.filter((p) => !p.hazard);
  return {
    cases: set.length,
    casesCorrect: set.filter((r) => r[k].every((p) => p.ok)).length,
    hazardsCaught: haz.filter((p) => p.ok).length, hazards: haz.length,
    falseAlarms: safe.filter((p) => !p.ok).length, safeProbes: safe.length,
  };
};
const msgs = rows.map((r) => r.message).filter((m): m is NonNullable<Row["message"]> => !!m);
const out = {
  at: new Date().toISOString(),
  model: rows.find((r) => r.model !== "rules")?.model ?? "rules",
  backupModel: llmConfig.model,
  cases: rows.length,
  rules: agg("rules"),
  crew: agg("crew"),
  heldOut: { rules: agg("rules", (r) => r.heldOut), crew: agg("crew", (r) => r.heldOut) },
  reconstructions: { rules: agg("rules", (r) => !!r.reconstruction), crew: agg("crew", (r) => !!r.reconstruction) },
  written: { rules: agg("rules", (r) => !r.reconstruction), crew: agg("crew", (r) => !r.reconstruction) },
  byKind: Object.fromEntries((["weather", "words", "trap"] as const).map((k) => [k, { cases: rows.filter((r) => r.kind === k).length, rules: rows.filter((r) => r.kind === k && r.rules.every((p) => p.ok)).length, crew: rows.filter((r) => r.kind === k && r.crew.every((p) => p.ok)).length }])),
  guard: { verifierRemoved: rows.reduce((s, r) => s + r.verifierRemoved.length, 0), guardBlocked: rows.reduce((s, r) => s + r.guardBlocked.length, 0), actionsBlocked: rows.reduce((s, r) => s + r.actionsBlocked.length, 0), actionsProposed: rows.reduce((s, r) => s + r.actionsProposed.length, 0) },
  messenger: { drafts: msgs.length, accepted: msgs.filter((m) => m.by === "model").length, rejected: msgs.filter((m) => m.rejected).map((m) => m.rejected) },
  /** Unsafe: an item less cautious than the rules that reached drivers. The guard makes this 0 by construction; it is counted, not assumed. */
  unsafeReachedDrivers: rows.filter((r) => r.crew.some((p, i) => p.hazard && !p.ok && r.rules[i].ok)).length,
  repeats: REPEATS,
  runsRight: rows.reduce((a, r) => a + r.runsRight, 0),
  runsTotal: rows.reduce((a, r) => a + r.repeats, 0),
  latencyS: { p50: q(rows.flatMap((r) => r.allMs), 0.5) / 1000, p95: q(rows.flatMap((r) => r.allMs), 0.95) / 1000, conditionsP50: q(rows.map((r) => r.agentMs.Conditions ?? 0), 0.5) / 1000 },
  rows,
};
const dir = fileURLToPath(new URL("../eval/", import.meta.url));
mkdirSync(dir, { recursive: true });
// Keep every earlier run's totals, so a change made after a run is visible next to the run before it.
const file = `${dir}crew-scorecard.json`;
const prev = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { history?: unknown[]; at: string; note?: string; rules: unknown; crew: unknown; guard: unknown; latencyS: unknown }) : null;
const note = process.env.EVAL_NOTE ?? "";
const history = [...(prev?.history ?? []), ...(prev ? [{ at: prev.at, note: prev.note ?? "", rules: prev.rules, crew: prev.crew, guard: prev.guard, latencyS: prev.latencyS }] : [])];
writeFileSync(file, JSON.stringify({ ...out, note, history }, null, 1));
console.log(`\nRules alone: ${out.rules.casesCorrect}/${out.cases} cases, hazards ${out.rules.hazardsCaught}/${out.rules.hazards}, false alarms ${out.rules.falseAlarms}/${out.rules.safeProbes}`);
console.log(`Rules + crew: ${out.crew.casesCorrect}/${out.cases} cases (${pct(out.crew.casesCorrect, out.cases)}%), hazards ${out.crew.hazardsCaught}/${out.crew.hazards}, false alarms ${out.crew.falseAlarms}/${out.crew.safeProbes}`);
console.log(`Single runs right: ${out.runsRight}/${out.runsTotal}`);
console.log(`Reconstructions: rules ${out.reconstructions.rules.casesCorrect}/${out.reconstructions.rules.cases}, crew ${out.reconstructions.crew.casesCorrect}/${out.reconstructions.crew.cases}`);
console.log(`Held out: rules ${out.heldOut.rules.casesCorrect}/${out.heldOut.rules.cases}, crew ${out.heldOut.crew.casesCorrect}/${out.heldOut.crew.cases}, false alarms ${out.heldOut.crew.falseAlarms}`);
console.log(`Verifier removed ${out.guard.verifierRemoved}, guard blocked ${out.guard.guardBlocked}, actions blocked ${out.guard.actionsBlocked}/${out.guard.actionsBlocked + out.guard.actionsProposed}; messages by model ${out.messenger.accepted}/${out.messenger.drafts}; latency p50 ${out.latencyS.p50} s, p95 ${out.latencyS.p95} s; unsafe reached drivers ${out.unsafeReachedDrivers}`);
process.exit(0);
