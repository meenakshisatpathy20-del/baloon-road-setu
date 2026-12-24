import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CORRIDORS } from "@roadsetu/brain";
import { DEMO_SEASONS, guardCheck, messageCheck, rulesBaseline, runCrew, type CrewProposal } from "../src/crew.js";
import { EVAL_CASES, score } from "../src/crewEval.js";
import { llmConfig, resetLlmState } from "../src/llm.js";
import { World } from "../src/world.js";

/** A scripted stand-in for Azure OpenAI (same chat-completions shape, tool calls included). */
let replies: unknown[] = [];
let server: Server;
const original = { ...llmConfig, primary: llmConfig.primary };
const call = (name: string, args: unknown) => ({ role: "assistant", content: null, tool_calls: [{ id: `c${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });

beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const message = replies.shift() ?? { role: "assistant", content: "{}" };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  llmConfig.on = true;
  llmConfig.primary = { url, model: "test-model", key: "" };
  llmConfig.url = "http://127.0.0.1:9/v1";
});
afterAll(() => {
  Object.assign(llmConfig, original);
  resetLlmState();
  server.close();
});
beforeEach(() => {
  replies = [];
  resetLlmState();
});

const rural = CORRIDORS["rural-sugar-belt"];
const flood = EVAL_CASES.find((c) => c.id === "underpass-flood")!;
const newWorld = () => { const w = new World(`t-${Math.random()}`, rural.id); w.fogWatchActive = false; return w; };

describe("the guard (code, not a model)", () => {
  const rules = rulesBaseline(rural, EVAL_CASES.find((c) => c.id === "monsoon-rain")!.weather);
  const nums = [2, 8, 12, 20, 25, 38, 0, 40];
  const item = (o: Partial<CrewProposal>): CrewProposal => ({ fromKm: 10, toKm: 12, surface: "wet", visCapM: null, season: "monsoon", reason: "Rain 8 mm at km 20", confidence: 0.8, ...o });

  it("blocks anything less cautious than the rules", () => {
    expect(guardCheck(rural, item({ surface: "dry" }), rules, nums)).toMatch(/less cautious/);
    expect(guardCheck(rural, item({}), rules, nums)).toBeNull();
  });
  it("blocks a km outside the road and a number the facts do not have", () => {
    expect(guardCheck(rural, item({ fromKm: 38, toKm: 55 }), rules, nums)).toMatch(/not inside the road/);
    expect(guardCheck(rural, item({ reason: "Rain 33 mm at km 20" }), rules, nums)).toMatch(/33/);
  });
});

describe("the Messenger's number check", () => {
  const sig = { kmStart: 11, kmEnd: 12, state: "slow", maxKmh: { car: 30, truck: 20, two_wheeler: 20, bus: 20, school_van: 20, tractor: 20 }, visM: null } as never;
  it("rejects a speed the engine did not compute, and Hindi not in Devanagari", () => {
    expect(messageCheck({ hi: "km 11–12: कार 30, ट्रक 20", en: "km 11-12: cars 30, trucks 20 km/h" }, sig)).toBeNull();
    expect(messageCheck({ hi: "km 11–12: कार 40", en: "km 11-12: cars 40 km/h" }, sig)).toMatch(/40/);
    expect(messageCheck({ hi: "Dheere chalein, 30 se zyada nahin", en: "Cars 30" }, sig)).toMatch(/Devanagari/);
  });
});

describe("Setu Crew", () => {
  it("with no model, the rules decide every step and the trace says so", async () => {
    llmConfig.on = false;
    const r = await runCrew(newWorld(), { weather: flood.weather, notes: flood.notes });
    llmConfig.on = true;
    expect(r.model).toBe("rules");
    expect(score(flood, r.applied).every((p) => p.ok)).toBe(false); // the flood is only in the note: the rules miss it
    expect(r.trace[0].agent).toBe("Engine");
  });

  it("the Conditions agent's tool calls find the flooded underpass; the guard re-anchors a stretch put in the wrong place", async () => {
    replies = [
      call("get_weather", {}),
      call("get_road_notes", {}),
      call("submit_conditions", { summary: "Flooded underpass", conditions: [{ fromKm: 0, toKm: 18, surface: "wet", visCapM: null, season: "monsoon", reason: "Note at km 20: water knee-deep at the underpass", confidence: 0.8 }] }),
      { role: "assistant", content: JSON.stringify({ verdicts: [{ i: 0, keep: true, why: "note at km 20" }] }) },
    ];
    const w = newWorld();
    const r = await runCrew(w, { weather: flood.weather, notes: flood.notes, conditionsOnly: true });
    expect(r.model).toBe("test-model");
    expect(r.trace.some((t) => t.tool === "get_road_notes")).toBe(true);
    expect(r.reanchored[0]?.km).toBe(20);
    expect(score(flood, r.applied).every((p) => p.ok)).toBe(true);
  });

  it("road damage from one anonymous driver waits for a second report; a roadside post is enough, placed within 1 km", async () => {
    const pot = { fromKm: 5, toKm: 9, surface: "dry", visCapM: null, season: "clear", defects: ["potholes"], reason: "Potholes reported", confidence: 0.7 };
    const clear = EVAL_CASES.find((c) => c.id === "clear-day")!;
    replies = [call("submit_conditions", { summary: "potholes", conditions: [pot] }), { role: "assistant", content: JSON.stringify({ verdicts: [{ i: 0, keep: true, why: "note" }] }) }];
    const one = await runCrew(newWorld(), { weather: clear.weather, notes: [{ km: 6.5, text: "km 6.5: gaddhe hain", from: "Driver voice (car)" }], conditionsOnly: true });
    expect(one.applied.some((a) => a.defects?.length)).toBe(false);
    expect(one.blockedByGuard.some((b) => /one driver/.test(b.why))).toBe(true);

    replies = [call("submit_conditions", { summary: "potholes", conditions: [pot] }), { role: "assistant", content: JSON.stringify({ verdicts: [{ i: 0, keep: true, why: "note" }] }) }];
    const post = await runCrew(newWorld(), { weather: clear.weather, notes: [{ km: 6.5, text: "sadak tooti hai, gaddhe", from: "Highway dhaba, km 6" }], conditionsOnly: true });
    const a = post.applied.find((x) => x.defects?.includes("potholes"))!;
    expect(a).toBeTruthy();
    expect([a.fromKm, a.toKm]).toEqual([5.5, 7.5]);
  });

  it("an agent cannot make the road faster: a 'dry' proposal over the rules' wet road is blocked and the rules' item stands", async () => {
    const rain = EVAL_CASES.find((c) => c.id === "monsoon-rain")!;
    replies = [call("submit_conditions", { summary: "all fine", conditions: [{ fromKm: 0, toKm: 40, surface: "dry", visCapM: null, season: "clear", reason: "Road looks fine", confidence: 0.9 }] })];
    const r = await runCrew(newWorld(), { weather: rain.weather, notes: [], conditionsOnly: true });
    expect(r.blockedByGuard.length).toBe(1);
    expect(score(rain, r.applied).every((p) => p.ok)).toBe(true);
  });

  it("every demo season runs on both roads with the rules alone", async () => {
    llmConfig.on = false;
    for (const id of ["yamuna-mathura", "rural-sugar-belt"]) for (const d of DEMO_SEASONS) {
      const w = new World(`d-${id}-${d.id}`, id);
      const r = await runCrew(w, { weather: d.weather(w.corridor), notes: d.notes(w.corridor) });
      expect(r.trace.length).toBeGreaterThan(1);
    }
    llmConfig.on = true;
  });
});
