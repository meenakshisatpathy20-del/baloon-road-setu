import { describe, expect, it } from "vitest";
import {
  alertSms,
  alertZones,
  capXml,
  postedNow,
  advisedMaxKmh,
  cabMessage,
  computeSignals,
  detectSuddenStop,
  physicsMaxKmh,
  probeReadings,
  RURAL_SUGAR_BELT,
  stoppingDistanceM,
  tailLightMessage,
  virtualTailLight,
  YAMUNA_MATHURA as C,
  type Reading,
  type SignalSnapshot,
  type VehicleKind,
  type VehiclePosition,
} from "../src/index.js";

const T0 = Date.UTC(2026, 11, 18, 0, 10); // 05:40 IST
const min = 60_000;
let seq = 0;
function r(p: Partial<Reading> & Pick<Reading, "kind" | "km">): Reading {
  return {
    id: `r${++seq}`,
    source: "toll",
    trust: "high",
    senderId: `s${seq}`,
    dir: "up",
    at: T0,
    ...p,
  };
}
const sig = (s: SignalSnapshot, id: string) => s.signals.find((x) => x.blockId === id)!;
const idx = (km: number) => Math.floor(km - C.kmStart);

describe("speed physics and policy", () => {
  it("matches the hand calculation in the plan (100 m visibility → car ≈ 54, truck ≈ 48 km/h raw)", () => {
    expect(physicsMaxKmh(100 * 0.7 / 0.7, "car")).toBeGreaterThan(50);
    expect(Math.round(physicsMaxKmh(70, "car"))).toBeGreaterThanOrEqual(44);
    expect(stoppingDistanceM(physicsMaxKmh(70, "truck"), "truck")).toBeCloseTo(70, 3);
  });
  it("gives no number below 50 m (hold, the A16 lesson)", () => {
    expect(advisedMaxKmh(45, "car", 100)).toBeNull();
    expect(advisedMaxKmh(45, "truck", 60)).toBeNull();
  });
  it("never exceeds the posted limit or the policy band, and trucks get less than cars", () => {
    expect(advisedMaxKmh(150, "car", 100)).toBeLessThanOrEqual(60);
    expect(advisedMaxKmh(80, "car", 100)).toBeLessThanOrEqual(40);
    expect(advisedMaxKmh(80, "truck", 60)!).toBeLessThanOrEqual(advisedMaxKmh(80, "car", 100)!);
    expect(advisedMaxKmh(null, "car", 100)).toBe(100);
  });
});

describe("C1: a stopped truck turns its block red and protects the blocks behind", () => {
  it("red in the hazard block, red for 2 blocks behind, yellow on the 3rd", () => {
    const s = computeSignals(C, [r({ kind: "stopped", km: 141.2, source: "patrol" })], T0);
    const h = idx(141.2);
    expect(sig(s, `up-${h}`).state).toBe("danger");
    expect(sig(s, `up-${h - 1}`).state).toBe("danger");
    expect(sig(s, `up-${h - 2}`).state).toBe("danger");
    expect(sig(s, `up-${h - 3}`).state).toBe("slow");
    // Ahead of the hazard (already passed it) is not red.
    expect(sig(s, `up-${h + 1}`).state).not.toBe("danger");
    // The other carriageway of a divided highway is not affected.
    expect(sig(s, `down-${h}`).state).not.toBe("danger");
  });
  it("protects in the right direction for down-bound traffic", () => {
    const s = computeSignals(C, [r({ kind: "stopped", km: 141.2, dir: "down" })], T0);
    const h = idx(141.2);
    expect(sig(s, `down-${h + 1}`).state).toBe("danger");
    expect(sig(s, `down-${h + 2}`).state).toBe("danger");
    expect(sig(s, `down-${h + 3}`).state).toBe("slow");
    expect(sig(s, `down-${h - 1}`).state).not.toBe("danger");
  });
  it("gives the distance to the hazard and steps speed down towards it: 40, 30, 20", () => {
    const s = computeSignals(C, [r({ kind: "stopped", km: 141.2 })], T0);
    const far = sig(s, `up-${idx(141.2) - 2}`); // km 139–140 → 2.2 km to the hazard
    const mid = sig(s, `up-${idx(141.2) - 1}`); // 1.2 km
    const at = sig(s, `up-${idx(141.2)}`); // 0.2 km
    expect(far.hazardDistM).toBe(2200);
    expect([far.maxKmh!.car, mid.maxKmh!.car, at.maxKmh!.car]).toEqual([40, 30, 20]);
    expect(far.maxKmh!.truck).toBeLessThanOrEqual(40);
  });
});

describe("C3: trust rules", () => {
  it("one medium-trust report is only a possible hazard (yellow, not red)", () => {
    const s = computeSignals(C, [r({ kind: "stopped", km: 141.2, trust: "medium", source: "driver_voice" })], T0);
    expect(sig(s, `up-${idx(141.2)}`).state).toBe("slow");
  });
  it("two medium reports from different senders confirm it", () => {
    const s = computeSignals(
      C,
      [
        r({ kind: "stopped", km: 141.2, trust: "medium", source: "driver_voice", senderId: "v1" }),
        r({ kind: "stopped", km: 141.3, trust: "medium", source: "driver_voice", senderId: "v2" }),
      ],
      T0,
    );
    expect(sig(s, `up-${idx(141.2)}`).state).toBe("danger");
  });
  it("two reports from the same sender count once", () => {
    const s = computeSignals(
      C,
      [
        r({ kind: "stopped", km: 141.2, trust: "medium", source: "driver_voice", senderId: "v1" }),
        r({ kind: "stopped", km: 141.25, trust: "medium", source: "driver_voice", senderId: "v1" }),
      ],
      T0,
    );
    expect(sig(s, `up-${idx(141.2)}`).state).toBe("slow");
  });
  it("a medium-trust all-clear does not clear a red", () => {
    const s = computeSignals(
      C,
      [r({ kind: "stopped", km: 141.2 }), r({ kind: "clear", km: 141.2, trust: "medium", at: T0 + min })],
      T0 + 2 * min,
    );
    expect(sig(s, `up-${idx(141.2)}`).state).toBe("danger");
  });
  it("a high-trust clear newer than the report clears it", () => {
    const s = computeSignals(
      C,
      [r({ kind: "stopped", km: 141.2 }), r({ kind: "clear", km: 141.2, trust: "high", at: T0 + min })],
      T0 + 2 * min,
    );
    expect(sig(s, `up-${idx(141.2)}`).state).not.toBe("danger");
  });
  it("the worst trusted visibility wins; low trust is ignored", () => {
    const s = computeSignals(
      C,
      [r({ kind: "visibility", km: 138.5, visM: 180 }), r({ kind: "visibility", km: 138.6, visM: 80 }), r({ kind: "visibility", km: 138.4, visM: 20, trust: "low" })],
      T0,
    );
    expect(sig(s, `up-${idx(138.5)}`).visM).toBe(80);
    expect(sig(s, `up-${idx(138.5)}`).state).toBe("slow");
  });
});

describe("C4: never a stale green", () => {
  it("with fog watch active and no evidence, blocks are 'nodata', not clear", () => {
    const s = computeSignals(C, [], T0);
    expect(s.signals.every((x) => x.state === "nodata")).toBe(true);
  });
  it("readings older than 20 minutes are ignored", () => {
    const s = computeSignals(C, [r({ kind: "visibility", km: 138.5, visM: 80, at: T0 - 21 * min })], T0);
    expect(sig(s, `up-${idx(138.5)}`).state).toBe("nodata");
  });
  it("a red whose reports expire without a confirmed clear becomes 'nodata', never green", () => {
    const first = computeSignals(C, [r({ kind: "stopped", km: 141.2 })], T0);
    const later = computeSignals(C, [r({ kind: "flowing", km: 141.4, source: "probe", trust: "medium" })], T0 + 25 * min, first);
    expect(sig(later, `up-${idx(141.2)}`).state).toBe("nodata");
  });
  it("with fog watch off, no evidence means normal conditions", () => {
    const s = computeSignals(C, [], T0, undefined, { fogWatchActive: false });
    expect(s.signals.every((x) => x.state === "clear")).toBe(true);
  });
});

describe("C5: below 50 m there is no speed number", () => {
  it("hold state with null speeds", () => {
    const s = computeSignals(C, [r({ kind: "visibility", km: 150.5, visM: 40 })], T0);
    const b = sig(s, `up-${idx(150.5)}`);
    expect(b.state).toBe("hold");
    expect(Object.values(b.maxKmh!).every((v) => v === null)).toBe(true);
    const msg = cabMessage(b, "truck", 150, "hi");
    expect(msg.maxKmh).toBeNull();
    expect(msg.spoken).not.toMatch(/\d/);
  });
});

describe("hysteresis: worse at once, better only after 10 minutes", () => {
  it("does not go back to clear immediately when visibility improves", () => {
    const bad = computeSignals(C, [r({ kind: "visibility", km: 138.5, visM: 80 })], T0);
    const good = [r({ kind: "visibility", km: 138.5, visM: 500, at: T0 + 16 * min })];
    const t1 = computeSignals(C, good, T0 + 16 * min, bad);
    expect(sig(t1, `up-${idx(138.5)}`).state).toBe("slow");
    const t2 = computeSignals(C, [...good, r({ kind: "visibility", km: 138.5, visM: 500, at: T0 + 26 * min })], T0 + 27 * min, t1);
    expect(sig(t2, `up-${idx(138.5)}`).state).toBe("clear");
  });
  it("the holding note is not repeated on every recompute", () => {
    let snap = computeSignals(C, [r({ kind: "visibility", km: 138.5, visM: 80 })], T0);
    const good = [r({ kind: "visibility", km: 138.5, visM: 500, at: T0 + 16 * min })];
    for (let k = 0; k < 5; k++) snap = computeSignals(C, good, T0 + 16 * min + k * 1000, snap);
    expect(sig(snap, `up-${idx(138.5)}`).reason.match(/holding/g)?.length).toBe(1);
  });
  it("worse conditions apply immediately", () => {
    const ok = computeSignals(C, [r({ kind: "visibility", km: 138.5, visM: 500 })], T0);
    const worse = computeSignals(C, [r({ kind: "visibility", km: 138.5, visM: 60, at: T0 + min })], T0 + min, ok);
    expect(sig(worse, `up-${idx(138.5)}`).state).toBe("slow");
  });
});

describe("two-way rural road", () => {
  it("a stopped tractor reddens its lane and slows the opposite lane at that spot", () => {
    const s = computeSignals(RURAL_SUGAR_BELT, [r({ kind: "stopped", km: 7.4, dir: "up" })], T0);
    expect(sig(s, "up-7").state).toBe("danger");
    expect(sig(s, "down-7").state).toBe("slow");
  });
});

describe("auto-flare (U2)", () => {
  const stop = [
    { t: 0, speedKmh: 62 },
    { t: 1000, speedKmh: 35, accelG: 0.9 },
    { t: 2000, speedKmh: 4 },
  ];
  it("fires on a sudden stop with a jolt", () => {
    expect(detectSuddenStop(C, 141.2, stop)).not.toBeNull();
  });
  it("does not fire for a dropped phone (jolt, no speed drop)", () => {
    expect(detectSuddenStop(C, 141.2, [{ t: 0, speedKmh: 3 }, { t: 1000, speedKmh: 2, accelG: 2.5 }])).toBeNull();
  });
  it("does not fire for normal braking (no jolt)", () => {
    expect(detectSuddenStop(C, 141.2, stop.map((s) => ({ ...s, accelG: 0.3 })))).toBeNull();
  });
  it("fires for a truck's emergency stop at 0.4 g (heavy vehicles cannot brake at car levels)", () => {
    const truckStop = stop.map((s) => ({ ...s, accelG: s.accelG ? 0.4 : undefined }));
    expect(detectSuddenStop(C, 141.2, truckStop, "truck")).not.toBeNull();
    expect(detectSuddenStop(C, 141.2, truckStop, "car")).toBeNull();
  });
  it("does not fire at a toll plaza", () => {
    expect(detectSuddenStop(C, 150.1, stop)).toBeNull();
  });
  it("an auto-flare alone is a possible hazard; its own driver's voice confirms it", () => {
    const flare = r({ kind: "stopped", km: 141.2, source: "auto_flare", trust: "medium", senderId: "truck-7" });
    expect(sig(computeSignals(C, [flare], T0), `up-${idx(141.2)}`).state).toBe("slow");
    const voice = r({ kind: "stopped", km: 141.2, source: "driver_voice", trust: "medium", senderId: "truck-7", at: T0 + 5000 });
    expect(sig(computeSignals(C, [flare, voice], T0 + 6000), `up-${idx(141.2)}`).state).toBe("danger");
  });
  it("in a traffic jam in clear weather, flares are treated as a slowdown, not a crash", () => {
    const flares = ["a", "b"].map((id) => r({ kind: "stopped", km: 141.2, source: "auto_flare", trust: "medium", senderId: id }));
    const jam = r({ kind: "slowdown", km: 141.3, source: "probe", trust: "medium" });
    expect(sig(computeSignals(C, [...flares, jam], T0, undefined, { fogWatchActive: false }), `up-${idx(141.2)}`).state).toBe("slow");
  });
  it("in fog, two hard stops at a queue tail confirm danger (the start of a pile-up)", () => {
    const flares = ["a", "b"].map((id) => r({ kind: "stopped", km: 141.2, source: "auto_flare", trust: "medium", senderId: id }));
    const jam = r({ kind: "slowdown", km: 141.3, source: "probe", trust: "medium" });
    expect(sig(computeSignals(C, [...flares, jam], T0, undefined, { fogWatchActive: true }), `up-${idx(141.2)}`).state).toBe("danger");
  });
});

describe("virtual tail-light (U1)", () => {
  const me: VehiclePosition = { vehicleId: "bus-1", kind: "bus", km: 140.0, dir: "up", speedKmh: 60, at: T0 };
  const tractor: VehiclePosition = { vehicleId: "tr-1", kind: "tractor", km: 140.25, dir: "up", speedKmh: 20, at: T0 };
  it("warns about a slow vehicle ahead that cannot be seen in fog", () => {
    const a = virtualTailLight(me, [tractor], 80, T0);
    expect(a?.otherId).toBe("tr-1");
    expect(a?.distanceM).toBe(250);
    expect(tailLightMessage(a!, "hi").spoken).toContain("Dheema vaahan");
  });
  it("stays quiet in clear visibility (the driver can see it)", () => {
    expect(virtualTailLight(me, [tractor], 1000, T0)).toBeNull();
  });
  it("ignores the other carriageway and vehicles behind", () => {
    expect(virtualTailLight(me, [{ ...tractor, dir: "down" }], 80, T0)).toBeNull();
    expect(virtualTailLight(me, [{ ...tractor, km: 139.8 }], 80, T0)).toBeNull();
  });
  it("ignores stale positions", () => {
    expect(virtualTailLight(me, [{ ...tractor, at: T0 - 30_000 }], 80, T0)).toBeNull();
  });
});

describe("probe vehicles", () => {
  it("3+ slow vehicles in a block make a slowdown; normal flow is evidence for clear only when fog watch is off", () => {
    const slow = [1, 2, 3].map((i) => ({ vehicleId: `v${i}`, kind: "car" as const, km: 135.2 + i * 0.1, dir: "up" as const, speedKmh: 20, at: T0 }));
    const fast = [{ vehicleId: "f1", kind: "car" as const, km: 130.5, dir: "up" as const, speedKmh: 90, at: T0 }];
    const rs = probeReadings(C, [...slow, ...fast], T0);
    expect(rs.find((x) => x.kind === "slowdown")?.km).toBeCloseTo(135.4, 1);
    const s = computeSignals(C, rs, T0);
    expect(sig(s, `up-${idx(135.4)}`).state).toBe("slow");
    // Fog watch on (the default): fast traffic is not evidence that anyone can see.
    expect(sig(s, `up-${idx(130.5)}`).state).toBe("nodata");
    expect(sig(s, `up-${idx(130.5)}`).reason).toMatch(/nobody has reported how far they can see/);
    const off = computeSignals(C, rs, T0, undefined, { fogWatchActive: false });
    expect(sig(off, `up-${idx(130.5)}`).state).toBe("clear");
  });

  it("16 Dec pattern: traffic speeding into fog never turns a block green while fog watch is on", () => {
    let s: SignalSnapshot | undefined;
    for (let t = 0; t <= 20 * 60_000; t += 30_000) {
      const pos = [0, 1, 2, 3].map((i) => ({ vehicleId: `c${i}`, kind: (i % 2 ? "truck" : "bus") as VehicleKind, km: 127.1 + i * 0.2, dir: "down" as const, speedKmh: 80, at: T0 + t }));
      s = computeSignals(C, probeReadings(C, pos, T0 + t), T0 + t, s, { fogWatchActive: true });
      expect(sig(s, `down-${idx(127.3)}`).state).not.toBe("clear");
    }
    // Someone who can see 250 m is evidence; green then follows the usual hysteresis.
    const seen = r({ kind: "visibility", source: "toll", km: 127.4, dir: "down", visM: 250, at: T0 + 20 * 60_000 });
    const g = computeSignals(C, [seen], T0 + 20 * 60_000, undefined, { fogWatchActive: true });
    expect(sig(g, `down-${idx(127.3)}`).state).toBe("clear");
  });
});

describe("cab messages", () => {
  it("red never tells the driver to stop in the carriageway", () => {
    const s = computeSignals(C, [r({ kind: "stopped", km: 141.2 })], T0);
    const m = cabMessage(sig(s, `up-${idx(139.5)}`), "car", 139.4, "hi");
    expect(m.title).toBe("खतरा आगे");
    expect(m.spoken).toMatch(/^Khatra aage/);
    expect(m.spoken.toLowerCase()).not.toContain("ruko");
    expect(m.big).toBe("1800 m");
  });
});

describe("seasonal limits (Yamuna Expressway fog-season order)", () => {
  const at = (iso: string) => Date.parse(iso);
  it("applies 75 light / 60 heavy from 25 Nov to 15 Feb, India time, across the new year", () => {
    expect(postedNow(C, at("2026-12-18T00:10:00Z"))).toMatchObject({ car: 75, truck: 60, bus: 60 });
    expect(postedNow(C, at("2027-02-15T12:00:00Z"))).toMatchObject({ car: 75 });
    expect(postedNow(C, at("2027-02-15T19:00:00Z"))).toMatchObject({ car: 100 }); // 16 Feb 00:30 IST
    expect(postedNow(C, at("2026-11-24T18:31:00Z"))).toMatchObject({ car: 75 }); // 25 Nov 00:01 IST
    expect(postedNow(C, at("2026-11-24T18:00:00Z"))).toMatchObject({ car: 100 }); // 24 Nov 23:30 IST
    expect(postedNow(C, at("2026-06-01T00:00:00Z"))).toMatchObject({ car: 100, truck: 80 });
  });
  it("a clear block in the fog season advises the seasonal limit, not the normal one", () => {
    const s = computeSignals(C, [r({ kind: "visibility", km: 140.5, visM: 600, source: "patrol", trust: "high" })], T0);
    const b = sig(s, `up-${idx(140.5)}`);
    expect(b.state).toBe("clear");
    expect(b.maxKmh?.car).toBe(75);
    expect(b.maxKmh?.truck).toBe(60);
  });
});

describe("public alerts for phones without the app (CAP 1.2 and SMS)", () => {
  const s = computeSignals(C, [r({ kind: "stopped", km: 141.2 })], T0);
  const zones = alertZones(s.signals);
  it("groups the red blocks of one incident into one zone per direction", () => {
    const up = zones.filter((z) => z.dir === "up" && z.state === "danger");
    expect(up).toHaveLength(1);
    expect([up[0].kmFrom, up[0].kmTo]).toEqual([139, 142]);
  });
  it("the alert's speed is the one the cab says near the stopped vehicle, never a different number", () => {
    for (const z of zones.filter((x) => x.state === "danger")) {
      const inZone = s.signals.filter((b) => b.dir === z.dir && b.state === "danger" && b.kmStart >= z.kmFrom && b.kmEnd <= z.kmTo);
      const lowest = Math.min(...inZone.flatMap((b) => Object.values(b.maxKmh ?? {}).filter((v): v is number => v != null)));
      expect(z.maxKmh).toBe(lowest);
      expect(alertSms(C, z)).toContain(`Uske paas ${lowest} km/h`);
    }
  });
  it("the SMS is a single GSM-7 message of at most 160 characters", () => {
    for (const z of zones) {
      const sms = alertSms(C, z);
      expect(sms.length).toBeLessThanOrEqual(160);
      expect(/^[\x20-\x7E]*$/.test(sms)).toBe(true);
    }
    expect(alertSms(C, zones.find((z) => z.dir === "up")!)).toContain("KHATRA");
    // The longest real case: the expressway's name, a three-digit km range and "Noida ki taraf".
    const long = alertSms(C, { key: "k", dir: "down", state: "danger", kmFrom: 127, kmTo: 130, hazardKm: 127.4, maxKmh: 20 });
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("jayein.")).toBe(true);
  });
  it("the CAP alert carries both languages, an expiry and the area, and escapes text", () => {
    const xml = capXml(C, zones[0], { identifier: "rs-1", sender: "roadsetu.test", sent: T0, expires: T0 + 20 * 60_000, status: "Exercise" });
    expect(xml).toContain('<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">');
    expect(xml).toContain("<status>Exercise</status>");
    expect(xml).toContain("<language>hi-IN</language>");
    expect(xml).toContain("<language>en-IN</language>");
    expect(xml).toContain("<sent>2026-12-18T05:40:00+05:30</sent>");
    expect(xml).toContain("<expires>2026-12-18T06:00:00+05:30</expires>");
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
  });
});

describe("the cab speaks Punjabi and Bengali", () => {
  it("gives the same speed in every language, in its own script", async () => {
    const { cabMessage, nudgePhrase, stopAdvice } = await import("../src/phrases.js");
    const sig = { id: "down-32", dir: "down", index: 32, kmStart: 127, kmEnd: 128, state: "danger", maxKmh: { car: 30, truck: 20, bus: 20, two_wheeler: 30, tractor: 20 }, hazardKm: 127.4, visM: null, reason: "", dataAt: 0 } as never;
    for (const [lang, script] of [["pa", /[\u0A00-\u0A7F]/], ["bn", /[\u0980-\u09FF]/]] as const) {
      const m = cabMessage(sig, "truck", 128.5, lang);
      expect(m.maxKmh).toBe(20);
      expect(m.title).toMatch(script);
      expect(m.spoken).toMatch(script);
      expect(m.spoken).toContain("20");
      expect(nudgePhrase(40, lang)).toContain("40");
      expect(stopAdvice("bus", lang).steps[3]).toContain("112");
    }
  });
});

import { lowCostFix, GANTRY_COST_INR } from "../src/index.js";
describe("hotspot fixes are cheap, standard and costed", () => {
  it("names the IRC step for each cause and costs far less than a gantry", () => {
    expect(lowCostFix("zone", "school near Banat (school)").standard).toMatch(/IRC:99/);
    expect(lowCostFix("zone", "bend at km 0.3 (curve)").measure).toMatch(/chevron/i);
    expect(lowCostFix("fog", "yellow block advice").measure).toMatch(/studs/);
    for (const w of ["zone", "fog", "posted", null] as const) expect(lowCostFix(w, "market").costInr[1]).toBeLessThan(GANTRY_COST_INR[0] / 10);
  });
});

describe("hotspot card: night share and the interceptor window", () => {
  it("speeding after dark adds studs and chevrons; the busiest 5 minutes and vehicle kind are named", async () => {
    const { SpeedLog, lowCostFix, CORRIDORS } = await import("../src/index.js");
    const c = CORRIDORS["rural-sugar-belt"];
    const log = new SpeedLog();
    const t0 = Date.UTC(2027, 0, 10, 15, 0); // 20:30 IST
    for (let i = 0; i < 120; i++) log.add(c, "t1", 20.5, "up", 64, { kmh: 50, why: "posted", label: "posted limit" }, t0 + i * 2000, "truck");
    const cell = log.summary(c, t0 + 300_000).find((x) => x.overSecs > 0)!;
    expect(cell.nightShare).toBe(1);
    expect(cell.topKind).toEqual({ kind: "truck", avgKmh: 64, limitKmh: 50 });
    const f = lowCostFix(cell.why, cell.reason, cell);
    expect(f.night).toBe(true);
    expect(f.measure).toMatch(/solar road studs/);
    expect(f.window).toMatch(/^20:30–20:35 IST · mostly trucks, avg 64 in a 50 limit$/);
    // By day, no night line.
    const day = lowCostFix(cell.why, cell.reason, { ...cell, nightShare: 0 });
    expect(day.night).toBeUndefined();
  });
});
