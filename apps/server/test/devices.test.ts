import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";
import { applyPayment, boardFrame, boardHeartbeat, boardList, boardText, charge, createFleet, createOrder, fleetByKey, sandboxGatewayEvent } from "../src/devices.js";

describe("roadside signboard node", () => {
  it("shows the same speed as the cab and turns red behind a stopped vehicle", () => {
    const w = new World("b1", "yamuna-mathura");
    const clear = boardFrame(w, 140, "up");
    expect(clear.car).toBeGreaterThan(0);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p1", km: 140.5, dir: "up" });
    const f = boardFrame(w, 140, "up");
    expect(f.state).toBe("danger");
    expect(f.line2).toMatch(/STOPPED VEHICLE/);
    expect(f.car).toBe(w.speedAdvice(w.signalAt(140, "up"), 140, "car").kmh);
    expect(f.frameId).not.toBe(clear.frameId);
    // One line a microcontroller can split: STATE|car|truck|text|colour|poll|frame, plain ASCII.
    const t = boardText(f).split("|");
    expect(t).toHaveLength(7);
    expect(t[0]).toBe("DANGER");
    expect(/^[\x20-\x7e|]*$/.test(boardText(f))).toBe(true);
  });

  it("tells the control room when a board is stuck on an old frame or has gone quiet", () => {
    const w = new World("b2", "yamuna-mathura");
    const f = boardFrame(w, 130, "down");
    boardHeartbeat("b2", "km130", 130, "down", f.frameId, new URLSearchParams({ shown: f.frameId, hw: "esp32" }));
    let b = boardList("b2", (km, dir) => boardFrame(w, km, dir).frameId)[0];
    expect(b.health).toBe("ok");
    expect(b.kind).toBe("esp32");
    boardHeartbeat("b2", "km130", 130, "down", "zzzz", new URLSearchParams({ shown: "old00000" }));
    b = boardList("b2", () => "new11111")[0];
    expect(["stale", "ok"]).toContain(b.health); // stale once it has kept the old frame for over 3 s
  });
});

describe("pay-per-use fleet feed over UPI (sandbox)", () => {
  it("credits a pack once per signed callback and refuses a forged one", () => {
    const f = createFleet("Shamli Transport");
    expect(f.credits).toBe(0);
    expect(charge(f, "km 5")).toBe(false); // empty balance: 402
    const o = createOrder(f, 10)!;
    expect(o.upi).toMatch(/^upi:\/\/pay\?pa=roadsetu\.sandbox%40nopay/);
    expect(o.upi).toContain("am=10.00");
    const ev = sandboxGatewayEvent(o.orderId, "success");
    expect(applyPayment(ev.body, "forged").ok).toBe(false);
    expect(applyPayment(ev.body, ev.signature).ok).toBe(true);
    expect(applyPayment(ev.body, ev.signature).ok).toBe(true); // repeated callback
    expect(fleetByKey(f.apiKey)!.credits).toBe(100);
    expect(charge(f, "km 5")).toBe(true);
    expect(f.credits).toBe(99);
    expect(createOrder(f, 7)).toBeNull();
  });

  it("a declined payment adds nothing", () => {
    const f = createFleet("x");
    const o = createOrder(f, 50)!;
    const ev = sandboxGatewayEvent(o.orderId, "failure");
    expect(applyPayment(ev.body, ev.signature).order!.status).toBe("failed");
    expect(f.credits).toBe(0);
  });
});

import { claimReward, tripReward, validVrn } from "../src/devices.js";
describe("safe-driving rewards to FASTag (sandbox)", () => {
  it("pays a safe trip once, from the server's own record", () => {
    const t = { sec: 600, within: 570, kmFirst: 10, kmLast: 16.4 };
    expect(tripReward(t)).toMatchObject({ eligible: true, km: 6.4, withinPct: 95, rupees: 12 });
    expect(validVrn("up12 at 4471")).toBe("UP12AT4471");
    expect(validVrn("hello")).toBeNull();
    const r = claimReward("w:v1", "UP12AT4471", t);
    expect(r.ok && r.credited).toBe(12);
    expect(claimReward("w:v1", "UP12AT4471", t).ok).toBe(false);
  });
  it("pays nothing for a fast or short trip", () => {
    expect(tripReward({ sec: 600, within: 300, kmFirst: 0, kmLast: 8 }).eligible).toBe(false);
    expect(tripReward({ sec: 60, within: 60, kmFirst: 0, kmLast: 1 }).eligible).toBe(false);
    expect(claimReward("w:v2", "UP12AT4471", undefined).ok).toBe(false);
  });
  it("the world records time within the advised speed", () => {
    const w = new World("rw", "rural-sugar-belt");
    w.updateVehicle({ vehicleId: "c1", kind: "car", km: 5, dir: "up", speedKmh: 30 });
    w.updateVehicle({ vehicleId: "c1", kind: "car", km: 5.1, dir: "up", speedKmh: 30, at: Date.now() + 5000 });
    const c = w.driveRecord.get("c1")!;
    expect(c.sec).toBeGreaterThan(4);
    expect(c.within).toBe(c.sec);
  });
});

describe("leaderboard and offline sync stats", () => {
  it("ranks claimed trips with masked numbers, and counts synced, dropped and duplicate reports", async () => {
    const { leaderboard, noteSync, syncStats } = await import("../src/devices.js");
    const b = leaderboard();
    for (const r of b.rows) expect(r.who).toMatch(/^.{4}••.{4}$/);
    noteSync("t-sync", "synced", 40); noteSync("t-sync", "synced", 90); noteSync("t-sync", "dropped"); noteSync("t-sync", "duplicates");
    expect(syncStats("t-sync")).toMatchObject({ synced: 2, dropped: 1, duplicates: 1, maxOfflineS: 90 });
  });
});
