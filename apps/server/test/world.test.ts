import { describe, expect, it } from "vitest";
import { FleetSim, foggyMorning, ruralNight } from "../src/sim.js";
import { TRUST_BY_SOURCE, World } from "../src/world.js";

function fakeClock(start = Date.UTC(2026, 11, 18, 0, 0)) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("World (integration)", () => {
  it("the server, not the client, decides trust", () => {
    const w = new World("t", "yamuna-mathura");
    const r = w.addReading({ kind: "stopped", source: "driver_voice", senderId: "x", km: 141, dir: "up" });
    expect(r.trust).toBe(TRUST_BY_SOURCE.driver_voice);
    expect(r.trust).toBe("medium");
  });

  it("the scripted foggy morning (Noida-bound, as on 16 Dec 2025) turns the blocks behind the truck red and warns a phone behind", () => {
    const clock = fakeClock();
    const w = new World("t", "yamuna-mathura", clock.now);
    const sim = new FleetSim(w, 0);
    sim.add({ id: "phone-car-me", kind: "car", km: 130.6, dir: "down", speedKmh: 50, desiredKmh: 50, complies: true, stopped: false, manual: true });
    w.updateVehicle({ vehicleId: "phone-car-me", kind: "car", km: 130.6, dir: "down", speedKmh: 50, lang: "hi" });
    for (const step of foggyMorning(127.3).filter((s) => s.atS <= 14)) {
      step.run(w, sim);
      clock.advance(1000);
    }
    w.recompute();
    const red = w.snapshot.signals.filter((s) => s.dir === "down" && s.state === "danger").map((s) => s.kmStart);
    expect(red).toEqual([127, 128, 129]);
    expect(w.snapshot.signals.filter((s) => s.dir === "up" && s.state === "danger")).toEqual([]);
    const cab = w.cabState("phone-car-me")!;
    expect(cab.message.state).toBe("slow"); // km 130–131 is the yellow approach block
    w.updateVehicle({ vehicleId: "phone-car-me", kind: "car", km: 129.6, dir: "down", speedKmh: 40 });
    w.recompute();
    const cab2 = w.cabState("phone-car-me")!;
    expect(cab2.message.state).toBe("danger");
    expect(cab2.message.spoken).toMatch(/^Khatra aage/);
    expect(cab2.message.big).toBe("2100 m");
  });

  it("a driver stopped in fog for 10 s is told to get everyone behind the crash barrier", () => {
    const clock = fakeClock();
    const w = new World("t", "yamuna-mathura", clock.now);
    w.setFogWatch(true);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.4, dir: "down" });
    w.updateVehicle({ vehicleId: "bus-1", kind: "bus", km: 127.6, dir: "down", speedKmh: 0, lang: "hi" });
    w.recompute();
    expect(w.cabState("bus-1")!.stopped).toBeNull(); // not yet: a few seconds of stop-and-go is normal
    clock.advance(11_000);
    w.updateVehicle({ vehicleId: "bus-1", kind: "bus", km: 127.6, dir: "down", speedKmh: 0 });
    w.recompute();
    const s = w.cabState("bus-1")!.stopped!;
    expect(s.steps[1]).toContain("यात्रियों");
    expect(s.speak).toContain("रेलिंग के पीछे");
    // Moving again: the advice goes away.
    w.updateVehicle({ vehicleId: "bus-1", kind: "bus", km: 127.5, dir: "down", speedKmh: 20 });
    expect(w.cabState("bus-1")!.stopped).toBeNull();
  });

  it("a phone 4 km behind the crash gets a distant warning even though its own block has no data", () => {
    const clock = fakeClock();
    const w = new World("t", "yamuna-mathura", clock.now);
    w.setFogWatch(true);
    w.updateVehicle({ vehicleId: "phone-truck-far", kind: "truck", km: 136.4, dir: "up", speedKmh: 50, lang: "en" });
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 140.5, dir: "up" });
    w.recompute();
    const cab = w.cabState("phone-truck-far")!;
    expect(cab.message.state).toBe("nodata");
    expect(cab.ahead?.state).toBe("danger");
    expect(cab.ahead?.distanceM).toBe(4100);
    expect(cab.ahead?.text).toBe("Danger 4.1 km ahead · vehicle stopped");
    // Other carriageway: no warning.
    w.updateVehicle({ vehicleId: "phone-car-other", kind: "car", km: 136.4, dir: "down", speedKmh: 50 });
    expect(w.cabState("phone-car-other")!.ahead).toBeNull();
    // Beyond 5 km: no warning.
    w.updateVehicle({ vehicleId: "phone-car-far", kind: "car", km: 134.0, dir: "up", speedKmh: 50 });
    expect(w.cabState("phone-car-far")!.ahead).toBeNull();
  });

  it("under 50 m the rules propose a convoy at the toll upstream, and drivers hear it only after a person approves", () => {
    const w = new World("t", "yamuna-mathura");
    w.updateVehicle({ vehicleId: "phone-car-a", kind: "car", km: 140, dir: "up", speedKmh: 60, lang: "en" });
    w.addReading({ kind: "visibility", source: "patrol", senderId: "p", km: 150.4, dir: "up", visM: 40 });
    const open = w.proposals.filter((p) => p.status === "open" && p.dir === "up");
    expect(open).toHaveLength(1); // fog covers both carriageways: the other side gets its own proposal
    expect(open[0].place).toBe("Agra toll plaza");
    expect(w.cabState("phone-car-a")!.notice).toBeNull();
    w.addReading({ kind: "visibility", source: "patrol", senderId: "p2", km: 150.6, dir: "up", visM: 35 });
    expect(w.proposals.filter((p) => p.dir === "up")).toHaveLength(1); // no duplicate proposal
    w.decide(open[0].id, true);
    expect(w.cabState("phone-car-a")!.notice).toBe("Control room: convoy at the Agra toll plaza. Follow the patrol vehicle.");
    // A driver already past the toll does not get it.
    w.updateVehicle({ vehicleId: "phone-car-b", kind: "car", km: 152, dir: "up", speedKmh: 30 });
    expect(w.cabState("phone-car-b")!.notice).toBeNull();
  });

  it("compliance counts vehicles at or under the advised max in yellow and red blocks", () => {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 141.2, dir: "up" });
    w.updateVehicle({ vehicleId: "a", kind: "car", km: 140.5, dir: "up", speedKmh: 22 }); // red, max 20: within tolerance
    w.updateVehicle({ vehicleId: "b", kind: "car", km: 139.5, dir: "up", speedKmh: 70 }); // red: over
    w.updateVehicle({ vehicleId: "c", kind: "car", km: 120, dir: "up", speedKmh: 90 }); // grey: not counted
    w.recompute();
    expect(w.compliance()).toEqual({ inScope: 2, within: 1 });
  });

  it("rural night: an unlit tractor with no phone is found from the braking ripple and warns the car behind; two voices confirm it stopped; the oncoming lane slows", () => {
    const clock = fakeClock();
    const w = new World("t", "rural-sugar-belt", clock.now);
    const sim = new FleetSim(w, 0);
    w.updateVehicle({ vehicleId: "phone-car-me", kind: "car", km: 9.45, dir: "up", speedKmh: 50, lang: "hi" });
    const steps = ruralNight();
    for (const s of steps.filter((x) => x.atS <= 4)) s.run(w, sim);
    // The tractor has no phone. The cars with the app come up behind it and brake to its speed.
    for (let i = 0; i < 30; i++) { clock.advance(1000); sim.step(1); }
    expect(w.positions.has("sim-tractor-HERO")).toBe(false);
    w.updateVehicle({ vehicleId: "phone-car-me", kind: "car", km: 7.9, dir: "up", speedKmh: 50 });
    w.recompute();
    expect(w.inferred[0]?.moving).toBe(true);
    const tail = w.cabState("phone-car-me")!;
    expect(tail.message.state).toBe("tail");
    expect(tail.message.title).toBe("आगे अंधेरे में धीमा वाहन");
    for (const s of steps.filter((x) => x.atS >= 30)) s.run(w, sim);
    w.recompute();
    const up = (km: number) => w.signalAt(km, "up")!.state;
    const t = sim.get("sim-tractor-HERO")!.km;
    expect([up(t - 2), up(t - 1), up(t)]).toEqual(["danger", "danger", "danger"]);
    expect(w.signalAt(t, "down")!.state).toBe("slow"); // two-way road: oncoming traffic slows
  });

  it("a confirmed red zone proposes a public alert; once approved it becomes CAP 1.2 and one SMS", () => {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.3, dir: "up" });
    const prop = w.proposals.find((p) => p.kind === "broadcast")!;
    expect(prop.place).toBe("km 125–128");
    expect(w.broadcasts).toHaveLength(0); // nothing is sent before a person approves
    w.addReading({ kind: "stopped", source: "toll", senderId: "t", km: 127.35, dir: "up" });
    expect(w.proposals.filter((p) => p.kind === "broadcast")).toHaveLength(1); // same incident, one proposal
    w.decide(prop.id, true);
    expect(w.broadcasts).toHaveLength(1);
    expect(w.broadcasts[0].xml).toContain("<status>Exercise</status>");
    expect(w.broadcasts[0].sms).toMatch(/Yamuna Expwy km \d+-\d+ (Agra|Noida) ki taraf: KHATRA/);
    expect(w.broadcasts[0].sms).toContain("railing ke peeche");
  });

  it("acknowledgements are counted for drivers in danger blocks", () => {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 141.2, dir: "up" });
    w.updateVehicle({ vehicleId: "phone-car-1", kind: "car", km: 140.2, dir: "up", speedKmh: 30 });
    w.updateVehicle({ vehicleId: "phone-car-2", kind: "car", km: 139.6, dir: "up", speedKmh: 30 });
    w.recompute();
    w.acknowledge("phone-car-1");
    expect(w.ackSummary()).toEqual({ inDanger: 2, acknowledged: 1 });
  });

  it("reset clears readings and signal history", () => {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ kind: "visibility", source: "patrol", senderId: "p", km: 150.4, dir: "up", visM: 40 });
    expect(w.snapshot.signals.some((s) => s.state === "hold")).toBe(true);
    w.reset();
    expect(w.snapshot.signals.some((s) => s.state === "hold")).toBe(false);
  });

  it("the virtual tail-light reaches a phone closing on a slow tractor", () => {
    const w = new World("t", "rural-sugar-belt");
    w.addReading({ kind: "visibility", source: "patrol", senderId: "p", km: 5.2, dir: "up", visM: 70 });
    w.updateVehicle({ vehicleId: "sim-tractor-1", kind: "tractor", km: 5.4, dir: "up", speedKmh: 18, simulated: true });
    w.updateVehicle({ vehicleId: "phone-bus-1", kind: "bus", km: 5.2, dir: "up", speedKmh: 50 });
    w.recompute();
    const cab = w.cabState("phone-bus-1")!;
    expect(cab.message.state).toBe("tail");
    expect(cab.message.big).toBe("200 m");
  });
});
