/**
 * What one Setu Crew run costs on the model: runs the first N scorecard cases for real and adds up
 * the token usage the model's API reports. Run with the agent model configured, e.g.
 *   AGENT_LLM_URL=https://<resource>.openai.azure.com/openai/v1 AGENT_LLM_KEY=... npx tsx scripts/crew-tokens.ts 4
 * Measured on 23 Dec 2026, GPT-4.1-mini on Azure: 12 calls over 4 runs, 2,845 input and 424 output
 * tokens per run on average.
 */
import { World } from "../src/world.js";
import { runCrew } from "../src/crew.js";
import { EVAL_CASES } from "../src/crewEval.js";

const f0 = globalThis.fetch; let prompt = 0, completion = 0, calls = 0;
globalThis.fetch = (async (u: Parameters<typeof fetch>[0], o?: RequestInit) => {
  const r = await f0(u, o);
  const j = await r.clone().json().catch(() => null) as { usage?: { prompt_tokens: number; completion_tokens: number } } | null;
  if (j?.usage) { prompt += j.usage.prompt_tokens; completion += j.usage.completion_tokens; calls++; }
  return r;
}) as typeof fetch;
const runs = Number(process.argv[2] ?? 4);
for (const cs of EVAL_CASES.slice(0, runs)) {
  const w = new World(`tokens-${cs.id}`, cs.corridorId ?? "rural-sugar-belt"); w.fogWatchActive = false;
  for (const n of cs.notes) w.addNote(n.km, "up", n.text, n.from);
  w.recompute();
  const r = await runCrew(w, { weather: cs.weather, notes: cs.notes });
  console.log(`${cs.id}: ${r.model ?? "rules"}`);
}
console.log(JSON.stringify({ runs, calls, perRun: { prompt: Math.round(prompt / runs), completion: Math.round(completion / runs) } }));
