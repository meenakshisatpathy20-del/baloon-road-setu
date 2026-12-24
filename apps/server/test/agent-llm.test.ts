import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { askAgent, understand } from "../src/agents.js";
import { llmConfig, resetLlmState } from "../src/llm.js";
import { World } from "../src/world.js";

/** A stand-in for Ollama / llama.cpp / Azure OpenAI: the same chat-completions shape, scripted replies. */
let replies: unknown[] = [];
const seen: { messages: { role: string; content: string | null }[]; tools?: unknown[] }[] = [];
let server: Server;
const original = { ...llmConfig };

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push(JSON.parse(body));
      const message = replies.shift() ?? { role: "assistant", content: "ok" };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  llmConfig.on = true;
  llmConfig.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(() => {
  Object.assign(llmConfig, original);
  resetLlmState();
  server.close();
});
beforeEach(() => {
  replies = [];
  seen.length = 0;
  resetLlmState();
});

describe("Setu agent with a language model (OpenAI-compatible endpoint on our own server)", () => {
  function redWorld() {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ source: "toll", kind: "stopped", senderId: "toll-1", km: 127.4, dir: "down" });
    (w as unknown as { recompute?: () => void }).recompute?.();
    return w;
  }

  it("gathers the facts itself, the rules choose the patrol, and the model's words are used when they pass the fact check", async () => {
    const w = redWorld();
    replies = [{ role: "assistant", content: "Send the patrol to km 127.5 towards Noida: a vehicle is stopped there. The proposal is waiting for your approval." }];
    const r = await askAgent(w, "Where should the patrol go now?");
    expect(r.by).toBe("model");
    expect(r.used).toEqual(expect.arrayContaining(["road_status", "speed_hotspots", "recent_reports", "propose_patrol"]));
    // The model was given the facts, including the rules' patrol choice.
    expect(seen[0].messages[0].content).toMatch(/patrolChoiceByRules/);
    expect(seen[0].messages[0].content).toMatch(/127/);
    // The patrol is the rules' choice, waiting for a person.
    expect(w.proposals.find((x) => x.kind === "patrol")).toMatchObject({ status: "open", writtenBy: "rules", dir: "down" });
  });

  it("drops a model answer that names a km not in the facts, and the rules answer instead", async () => {
    const w = redWorld();
    replies = [{ role: "assistant", content: "Send the patrol to km 101, the fog is worst there." }];
    const r = await askAgent(w, "Where should the patrol go now?");
    expect(r.by).toBe("rules");
    expect(r.note).toMatch(/fact check/);
    expect(r.answer).toMatch(/Patrol: km 127\.5/);
  });

  it("drops a model answer that copies a code key from the facts", async () => {
    const w = redWorld();
    replies = [{ role: "assistant", content: "A patrolChoiceByRules proposal is waiting: send the patrol to km 127.5 towards Noida." }];
    const r = await askAgent(w, "Where should the patrol go now?");
    expect(r.by).toBe("rules");
    expect(r.answer).not.toMatch(/patrolChoiceByRules/);
  });

  it("answers a question in Devanagari in Hindi, from the rules", async () => {
    const w = redWorld();
    const r = await askAgent(w, "पेट्रोल कहाँ भेजूँ?");
    expect(r.by).toBe("rules");
    expect(r.answer).toMatch(/पेट्रोल: km 127\.5/);
    expect(seen.length).toBe(0); // the model is not asked to write Hindi
  });

  it("falls back to the rules when the model is unreachable", async () => {
    const w = new World("t", "yamuna-mathura");
    llmConfig.url = "http://127.0.0.1:9/v1";
    try {
      const r = await askAgent(w, "What is happening on the road?");
      expect(r.by).toBe("rules");
      expect(r.answer).toMatch(/Fog watch (on|off)/);
      // Asked where to send a patrol, the rules still name a place and put a proposal in front of the officer.
      const p = await askAgent(w, "Where should the patrol go now?");
      expect(p.answer).toMatch(/Patrol: km \d+/);
      expect(w.proposals.some((x) => x.kind === "patrol" && x.status === "open")).toBe(true);
    } finally {
      llmConfig.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
      resetLlmState();
    }
  });

  it("maps a driver's free words to a fixed command only when the words back it", async () => {
    // A visibility report needs no model.
    expect(await understand("bhai aage kuch nahi dikh raha, chalis meter bas")).toEqual({ intent: "visibility", visM: 40, by: "rules" });
    expect(seen.length).toBe(0);
    replies = [{ role: "assistant", content: JSON.stringify({ intent: "report_stop" }) }];
    expect(await understand("aage ek bus kharab khadi hai")).toEqual({ intent: "report_stop", by: "model" });
    // A small model really did this: "play a song" labelled as a stopped vehicle. The lexicon refuses it.
    replies = [{ role: "assistant", content: JSON.stringify({ intent: "report_stop" }) }];
    expect(await understand("gaana chalao")).toBeNull();
    // The model missed a collision; one clear cue word still counts.
    replies = [{ role: "assistant", content: JSON.stringify({ intent: "none" }) }];
    expect(await understand("do truck takra gaye")).toEqual({ intent: "confirm_crash", by: "rules" });
    replies = [{ role: "assistant", content: JSON.stringify({ intent: "open_the_toll_gate" }) }];
    expect(await understand("toll khol do")).toBeNull();
  });
});

describe("a driver's help request reaches the control room as a decision", () => {
  it("puts a patrol proposal in front of the officer, written by the rules; approving it tells drivers a patrol is coming", async () => {
    const { World } = await import("../src/world.js");
    const w = new World("t", "yamuna-mathura");
    const p = w.proposePatrol(120.4, "down", "A driver asked for help.", ["phone-x at km 120.4"], "rules", "Driver's help request");
    expect(p).toMatchObject({ kind: "patrol", writtenBy: "rules", status: "open" });
    w.decide(p!.id, true);
    expect(w.notices.at(-1)?.en).toMatch(/patrol is on its way to km 120.4/);
  });
});
