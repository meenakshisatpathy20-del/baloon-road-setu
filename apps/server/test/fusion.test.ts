import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { askAgent, fusionBrief, numbersSupported, parseMetar, triage } from "../src/agents.js";
import { FOG_MODEL, fogOnsetExplain } from "../src/fogModel.js";
import { llmConfig, resetLlmState } from "../src/llm.js";
import { World } from "../src/world.js";

let replies: unknown[] = [];
let server: Server;
const original = { ...llmConfig };
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: replies.shift() ?? { role: "assistant", content: "{}" } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(() => {
  Object.assign(llmConfig, original);
  resetLlmState();
  server.close();
});
beforeEach(() => {
  replies = [];
  resetLlmState();
  Object.assign(llmConfig, original, { on: true, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` });
});

const FOGGY = [parseMetar("VIDP 152030Z 00002KT 0800 FG 08/08 Q1019")];

function rural() {
  const w = new World("t", "rural-sugar-belt");
  w.setFogWatch(true);
  w.registerPost({ name: "Butrara panchayat office", km: 10.2, phone: "9000000102" });
  return w;
}

describe("explainable fog forecast", () => {
  it("the reasons add up to the forecast exactly (a logistic regression has no hidden part)", () => {
    const x = fogOnsetExplain(FOGGY[0], 2)!;
    const z = FOG_MODEL.intercept + x.drivers.reduce((s, d) => s + d.contribution, 0);
    expect(1 / (1 + Math.exp(-z))).toBeCloseTo(x.p, 1);
    expect(x.drivers[0].contribution).toBeGreaterThan(0);
    expect(x.drivers.map((d) => d.label).join(" ")).toMatch(/Dew-point spread 0\.0 °C/);
  });
});

describe("multi-modal fusion: weather ML, camera, physics and human sensors", () => {
  it("counts which inputs agree, and the rules' brief names no speed", async () => {
    const w = rural();
    w.postSms("9000000102", "DHUND 50");
    const f = await fusionBrief(w, { metars: FOGGY, useModel: false });
    const by = Object.fromEntries(f.modalities.map((m) => [m.key, m.status]));
    expect(by.weather).toBe("elevated");
    expect(by.human).toBe("elevated");
    expect(by.vision).toBe("no_data");
    expect(f.agreement.label).toMatch(/inputs agree: Weather ML \+ .*SMS\/driver sensors/);
    expect(f.corridorRiskBrief).toMatch(/Butrara panchayat office reports 50 m at km 10.2/);
    expect(f.corridorRiskBrief).not.toMatch(/km\/h/);
    // The note in brackets stays whole, and no km prints with a long tail of decimals.
    expect((f.corridorRiskBrief.match(/\(/g) ?? []).length).toBe((f.corridorRiskBrief.match(/\)/g) ?? []).length);
    expect(f.corridorRiskBrief + f.modalities.map((m) => m.detail).join(" ")).not.toMatch(/km \d+\.\d{2,}/);
    expect(f.by).toBe("rules");
  });

  it("uses the model's brief only when every number in it is in the facts", async () => {
    const w = rural();
    w.postSms("9000000102", "DHUND 50");
    replies = [{ role: "assistant", content: JSON.stringify({ corridorRiskBrief: "Butrara post reports 50 m at km 10.2 and the forecaster agrees. Risk is rising." }) }];
    expect((await fusionBrief(w, { metars: FOGGY })).by).toBe("model");
    replies = [{ role: "assistant", content: JSON.stringify({ corridorRiskBrief: "Visibility is 35 m and an 84% fog chance. Slow to 30 km/h." }) }];
    const bad = await fusionBrief(w, { metars: FOGGY });
    expect(bad.by).toBe("rules");
    expect(bad.note).toMatch(/fact check/);
    expect(numbersSupported("50 m and 12 posts", [50])).toBe(false);
  });

  it("the agent brings the fusion in when asked to assess risk", async () => {
    llmConfig.on = false;
    const w = rural();
    w.postSms("9000000102", "DHUND 50");
    const r = await askAgent(w, "Assess corridor risk and recommend patrol action", { metars: FOGGY });
    expect(r.used).toContain("fusion");
    expect(r.answer).toMatch(/inputs agree/);
  });
});

describe("Hinglish triage on the server", () => {
  it("answers from the rules at once when the model is off", async () => {
    llmConfig.on = false;
    const t = await triage("bhai aage truck kharab khada hai aur kuch dikh nahi raha");
    expect(t).toMatchObject({ intent: "STOPPED_VEHICLE_AND_FOG", visibilityEst: 20, by: "rules" });
    expect(t.ms).toBeLessThan(50);
  });
  it("a model label the words do not back is thrown away", async () => {
    replies = [{ role: "assistant", content: '{"intent": "CRASH", "visibilityEst": 500}' }];
    const t = await triage("bahut dhund hai yahan");
    expect(t.intent).toBe("FOG");
    expect(t.visibilityEst).toBeNull();
  });
  it("a roadside post's free sentence becomes a stopped vehicle and a visibility", () => {
    const w = rural();
    const r = w.postSms("9000000102", "aage truck kharab khada hai, kuch dikh nahi raha")!;
    expect(r.reply).toMatch(/gaadi ruki \+ 20 m/);
    const kinds = w.readings.filter((x) => x.source === "roadside_post").map((x) => x.kind).sort();
    expect(kinds).toEqual(["stopped", "visibility"]);
  });
});

describe("fusion brief guards against a fluent but wrong model", () => {
  it("refuses a brief that calls a live input missing, or exaggerates a count", async () => {
    const w = rural();
    w.postSms("9000000102", "DHUND 50");
    replies = [{ role: "assistant", content: JSON.stringify({ corridorRiskBrief: "Butrara post reports 50 m at km 10.2. Weather is not providing data." }) }];
    expect((await fusionBrief(w, { metars: FOGGY })).by).toBe("rules");
    replies = [{ role: "assistant", content: JSON.stringify({ corridorRiskBrief: "Multiple posts report 50 m at km 10.2." }) }];
    expect((await fusionBrief(w, { metars: FOGGY })).by).toBe("rules");
  });
});
