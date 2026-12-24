/**
 * Checks the Setu agent and voice understanding against a real model on this machine.
 *   ollama pull qwen2.5:3b && npx tsx scripts/eval-llm.ts        (M=qwen2.5:1.5b to try another)
 * Result on a 4-vCPU machine with Qwen 2.5 3B: voice commands 10/10; agent answers in 3–10 s,
 * correct in English and Hinglish; Devanagari questions are answered by the rules in Hindi.
 */
import { askAgent, understand } from "../src/agents.js";
import { llmConfig } from "../src/llm.js";
import { World } from "../src/world.js";
if (process.env.M) llmConfig.model = process.env.M;
const w = new World("t", "yamuna-mathura");
w.addReading({ source: "toll", kind: "stopped", senderId: "toll-1", km: 127.4, dir: "down" });
(w as any).recompute?.();
for (const q of ["Where should the patrol go now?", "Patrol kahan bhejun?", "Which blocks are red and why?", "लाल ब्लॉक कहाँ हैं?"]) {
  const t = Date.now();
  const r = await askAgent(w, q);
  console.log(`Q: ${q} | by=${r.by} (${((Date.now() - t) / 1000).toFixed(1)} s)${r.note ? " NOTE" : ""}\n  A: ${r.answer}`);
}
const cases: [string, string | null][] = [["bhai aage kuch nahi dikh raha, bas chalis meter", "visibility"], ["aage accident hua hai", "confirm_crash"], ["mujhe madad chahiye", "help"], ["gaana chalao", null], ["aage ek bus kharab khadi hai", "report_stop"], ["theek hai bhai", "ack"], ["aage rasta kaisa hai", "ahead"], ["AC chala do", null], ["do truck takra gaye", "confirm_crash"], ["chot lagi hai ambulance bulao", "help"]];
let ok = 0;
for (const [s, want] of cases) { const u = await understand(s); const got = u?.intent ?? null; if (got === want) ok++; console.log(`${got === want ? "✓" : "✗"} "${s}" -> ${got} (${u?.by ?? "-"})`); }
console.log(`understand: ${ok}/${cases.length}`);
