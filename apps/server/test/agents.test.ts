import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { llmConfig, resetLlmState } from "../src/llm.js";
import { fogBriefing, fogRisk, parseMetar, shiftSummary, understand, withEarlier } from "../src/agents.js";
import { World } from "../src/world.js";

// These tests are about the rules with no model, whatever runs on this machine.
const wasOn = llmConfig.on;
beforeAll(() => {
  llmConfig.on = false;
  resetLlmState();
});
afterAll(() => {
  llmConfig.on = wasOn;
});

describe("fog-risk briefing from airport weather (rules decide; AI only writes)", () => {
  it("reads visibility in metres, wind, temperature and fog from an Indian METAR", () => {
    const m = parseMetar("VIAG 152330Z 00000KT 0050 FG VV/// 07/07 Q1019 NOSIG");
    expect(m).toMatchObject({ station: "VIAG", visM: 50, windKt: 0, tempC: 7, dewC: 7, fog: true });
    const d = parseMetar("METAR VIDP 160600Z 27006KT 240V300 9999 NSC 18/M02 Q1016");
    expect(d).toMatchObject({ station: "VIDP", visM: 10000, windKt: 6, tempC: 18, dewC: -2, fog: false });
  });

  it("proposes fog watch for fog seen now, or dense fog forecast within 3 h, and not on a clear day", () => {
    const fog = parseMetar("VIAG 152330Z 00000KT 0400 BR 09/08 Q1019");
    expect(fogRisk([fog], 5).evidence).toEqual(["VIAG: visibility 400 m"]);
    // Saturated, calm, mist at 1.5 km at 22:00 IST: the forecaster expects dense fog within 3 h.
    const setup = parseMetar("VIDP 151630Z 00002KT 1500 BR 10/10 Q1018");
    const r = fogRisk([setup], 22);
    expect(r.risk).toBe(true);
    expect(r.evidence[0]).toMatch(/dense fog likely within 3 h \(forecaster \d+%/);
    expect(fogRisk([setup], 13).risk).toBe(false); // the same air at 1 pm: fog does not form in the afternoon
    // Haze at 3 km with a 1 °C spread: in seven winters this led to dense fog within 3 h less than one time in five.
    expect(fogRisk([parseMetar("VIDP 151630Z 00002KT 3000 HZ 10/09 Q1018")], 22).forecast[0].p).toBeLessThan(0.3);
    const clear = parseMetar("VIDP 160600Z 27006KT 9999 NSC 18/M02 Q1016");
    expect(fogRisk([clear], 23).risk).toBe(false);
    expect(fogRisk([clear], 23).forecast[0].p).toBeLessThan(0.01);
  });

  it("uses the same station 3 hours earlier for the forecaster's trends", () => {
    const now = parseMetar("VIDP 152200Z 00002KT 1500 BR 09/09 Q1018");
    const before = parseMetar("VIDP 151900Z 00004KT 4000 HZ 13/09 Q1017");
    const [m] = withEarlier([now], [now, before]);
    expect(m.earlier?.raw).toBe(before.raw);
  });

  it("puts a proposal in front of a person (model off: rule-written text); approving it turns fog watch on", async () => {
    const w = new World("t", "yamuna-mathura");
    w.setFogWatch(false);
    const r = await fogBriefing(w, [parseMetar("VIAG 152330Z 00000KT 0050 FG VV/// 07/07 Q1019")]);
    expect(r.proposed).toBe(true);
    const p = w.proposals.find((x) => x.kind === "fogwatch")!;
    expect(p.writtenBy).toBe("rules");
    expect(p.text).toContain("VIAG: visibility 50 m");
    expect(w.fogWatchActive).toBe(false); // nothing changes until a person decides
    w.decide(p.id, true);
    expect(w.fogWatchActive).toBe(true);
  });

  it("shift summary and voice fallback work with the model off", async () => {
    const w = new World("t", "yamuna-mathura");
    const s = await shiftSummary(w);
    expect(s.by).toBe("rules");
    expect(s.text).toMatch(/^Fog watch ON\. Blocks:/);
    expect(await understand("bhai gaadi kharab ho gayi")).toEqual({ intent: "report_stop", by: "rules" }); // no model: one clear cue word
    expect(await understand("gaana chalao")).toBeNull(); // no model, no cue: no guess
  });
});
