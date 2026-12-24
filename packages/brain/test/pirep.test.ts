import { describe, expect, it } from "vitest";
import { askVisibilityDue, computeSignals, CORRIDORS, isVisibilityReport, visibilityFromWords, type Reading } from "../src/index.js";

const C = CORRIDORS["yamuna-mathura"];
const T0 = Date.UTC(2026, 11, 18, 23, 0); // 04:30 IST
let n = 0;
const drv = (visM: number, sender: string, km = 130.4, at = T0): Reading => ({ id: `d${++n}`, kind: "visibility", source: "driver_voice", trust: "medium", senderId: sender, km, dir: "down", visM, at });
const block = (s: ReturnType<typeof computeSignals>) => s.signals.find((x) => x.dir === "down" && x.kmStart === 130)!;

describe("drivers say how far they can see", () => {
  it("reads one-word answers in Hindi, Hinglish and English", () => {
    expect(visibilityFromWords("sau")).toBe(100);
    expect(visibilityFromWords("दो सौ मीटर")).toBe(200);
    expect(visibilityFromWords("do sau")).toBe(200);
    expect(visibilityFromWords("pachaas")).toBe(50);
    expect(visibilityFromWords("पचास")).toBe(50);
    expect(visibilityFromWords("kuch nahi dikh raha")).toBe(20);
    expect(visibilityFromWords("about 80 metres")).toBe(80);
    expect(visibilityFromWords("aage kya hai")).toBeNull();
    expect(isVisibilityReport("sau meter dikh raha hai")).toBe(true);
    expect(isVisibilityReport("ruk gaya")).toBe(false);
  });

  it("one driver who cannot see gives a cautious, unconfirmed yellow", () => {
    const s = computeSignals(C, [drv(40, "a")], T0);
    expect(block(s).state).toBe("slow");
    expect(block(s).reason).toMatch(/unconfirmed/);
    expect(block(s).maxKmh?.car).toBeLessThanOrEqual(40);
  });

  it("two drivers who agree confirm it, like two reports of a stop", () => {
    const s = computeSignals(C, [drv(80, "a"), drv(70, "b")], T0);
    expect(block(s).state).toBe("slow");
    expect(block(s).visM).toBe(80);
    expect(block(s).maxKmh?.car).toBe(40);
  });

  it("one driver saying it is clear is never enough for green; two are", () => {
    expect(block(computeSignals(C, [drv(300, "a")], T0)).state).toBe("nodata");
    expect(block(computeSignals(C, [drv(300, "a"), drv(250, "b")], T0)).state).toBe("clear");
    expect(block(computeSignals(C, [drv(300, "a"), drv(300, "a", 130.6)], T0)).state).toBe("nodata"); // same driver twice
  });

  it("asks only in fog watch, on grey, while moving, and rarely", () => {
    const base = { fogWatch: true, blockState: "nodata", speedKmh: 60, km: 130, now: T0, lastAsk: null, lastAnswerAt: null };
    expect(askVisibilityDue(base)).toBe(true);
    expect(askVisibilityDue({ ...base, fogWatch: false })).toBe(false);
    expect(askVisibilityDue({ ...base, blockState: "slow" })).toBe(false);
    expect(askVisibilityDue({ ...base, speedKmh: 0 })).toBe(false);
    expect(askVisibilityDue({ ...base, lastAsk: { km: 128, at: T0 - 10 * 60_000 } })).toBe(false); // only 2 km on
    expect(askVisibilityDue({ ...base, lastAsk: { km: 136, at: T0 - 60_000 } })).toBe(false); // only 1 min ago
    expect(askVisibilityDue({ ...base, lastAsk: { km: 136, at: T0 - 6 * 60_000 } })).toBe(true);
    expect(askVisibilityDue({ ...base, lastAnswerAt: T0 - 3 * 60_000 })).toBe(false);
  });
});

describe("visibility words: the number the driver says wins", () => {
  it("reads a number over 'can't see anything', and a negated 'clear' as not clear", async () => {
    const { visibilityFromWords } = await import("../src/pirep.js");
    expect(visibilityFromWords("bhai aage kuch nahi dikh raha, bas chalis meter")).toBe(40);
    expect(visibilityFromWords("kuch nahi dikh raha")).toBe(20);
    expect(visibilityFromWords("saaf dikh raha hai")).toBe(300);
    expect(visibilityFromWords("saaf nahi dikh raha")).toBeNull();
    expect(visibilityFromWords("do sau meter")).toBe(200);
  });
});

describe("visibility words in Punjabi and Bengali", () => {
  it("reads numbers in words and in native digits", async () => {
    const { visibilityFromWords, isVisibilityReport } = await import("../src/pirep.js");
    expect(visibilityFromWords("ਪੰਜਾਹ ਮੀਟਰ ਤੱਕ ਦਿਸਦਾ ਹੈ")).toBe(50);
    expect(visibilityFromWords("ਦੋ ਸੌ")).toBe(200);
    expect(visibilityFromWords("ਕੁਝ ਨਹੀਂ ਦਿਸਦਾ")).toBe(20);
    expect(visibilityFromWords("প্রায় একশো মিটার দেখা যাচ্ছে")).toBe(100);
    expect(visibilityFromWords("দুশো")).toBe(200);
    expect(visibilityFromWords("৫০ মিটার")).toBe(50);
    expect(visibilityFromWords("੮੦ ਮੀਟਰ")).toBe(80);
    expect(visibilityFromWords("কিছুই দেখা যাচ্ছে না")).toBe(20);
    expect(isVisibilityReport("চল্লিশ মিটার দেখা যাচ্ছে")).toBe(true);
  });
});

import { parseSmsReport, precautionKmh } from "../src/index.js";
describe("texts from roadside posts (any basic phone)", () => {
  it("reads visibility and stopped vehicles in plain words", () => {
    expect(parseSmsReport("DHUND 50")).toEqual({ kind: "visibility", visM: 50 });
    expect(parseSmsReport("fog 120")).toEqual({ kind: "visibility", visM: 120 });
    expect(parseSmsReport("sau meter dikh raha")).toEqual({ kind: "visibility", visM: 100 });
    expect(parseSmsReport("GAADI RUKI")).toEqual({ kind: "stopped" });
    expect(parseSmsReport("truck khada hai beech sadak")).toEqual({ kind: "stopped" });
    expect(parseSmsReport("ਧੁੰਦ 60")).toEqual({ kind: "visibility", visM: 60 });
    expect(parseSmsReport("hello")).toBeNull();
  });
  it("a grey block in fog watch gets the dense-fog number: 40 for cars, 30 for heavy vehicles", () => {
    expect(precautionKmh("car", 60)).toBe(40);
    expect(precautionKmh("truck", 50)).toBe(30);
    expect(precautionKmh("tractor", 25)).toBe(25);
  });
});
