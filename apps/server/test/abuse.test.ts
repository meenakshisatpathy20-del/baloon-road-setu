import { describe, expect, it } from "vitest";
import { PARKED_MS, World } from "../src/world.js";

function fakeClock(start = Date.UTC(2026, 11, 18, 2, 0)) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}
const stateAt = (w: World, km: number, dir: "up" | "down") => w.snapshot.signals.find((s) => s.dir === dir && km >= s.kmStart && km < s.kmEnd)!.state;

describe("bad actors, parked phones and GPS jitter", () => {
  it("phones parked at a roadside dhaba do not turn the block into a slowdown", () => {
    const clock = fakeClock();
    const w = new World("t", "rural-sugar-belt", clock.now);
    // Three phones stand still at km 12.4 for 11 minutes.
    for (let s = 0; s * 1000 <= PARKED_MS + 60_000; s += 5) {
      for (const id of ["dhaba-1", "dhaba-2", "dhaba-3"]) w.updateVehicle({ vehicleId: id, kind: "car", km: 12.4, dir: "up", speedKmh: 0 });
      clock.advance(5000);
    }
    expect(w.isParked("dhaba-1")).toBe(true);
    w.recompute();
    expect(w.snapshot.signals.filter((s) => s.kmStart === 12).every((s) => s.state !== "danger" && s.state !== "slow")).toBe(true);
  });

  it("a queue that creeps is not parked", () => {
    const clock = fakeClock();
    const w = new World("t", "rural-sugar-belt", clock.now);
    let km = 12.0;
    for (let s = 0; s * 1000 <= PARKED_MS + 60_000; s += 5) {
      km += s % 60 === 0 ? 0.02 : 0; // a few metres every minute
      w.updateVehicle({ vehicleId: "q", kind: "car", km, dir: "up", speedKmh: 0 });
      clock.advance(5000);
    }
    expect(w.isParked("q")).toBe(false);
  });

  it("one phone spamming crash reports cannot turn a block red", () => {
    const w = new World("t", "yamuna-mathura");
    for (let i = 0; i < 20; i++) w.addReading({ kind: "stopped", source: "driver_voice", senderId: "prankster", km: 140.2, dir: "up" });
    expect(stateAt(w, 140.2, "up")).not.toBe("danger");
    w.addReading({ kind: "stopped", source: "driver_voice", senderId: "second-driver", km: 140.3, dir: "up" });
    expect(stateAt(w, 140.2, "up")).toBe("danger");
  });

  it("a phone that has not driven this road counts as anonymous, so it cannot be the second witness", () => {
    const w = new World("t", "yamuna-mathura");
    w.updateVehicle({ vehicleId: "fresh", kind: "car", km: 140, dir: "up", speedKmh: 60 });
    expect(w.senderFor("fresh", 140).why).toBe("not-yet-driven");
  });

  it("on the divided expressway a truck stopped on the Noida side does not slow the Agra side", () => {
    const w = new World("t", "yamuna-mathura");
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 140.2, dir: "down" });
    expect(stateAt(w, 140.2, "down")).toBe("danger");
    expect(stateAt(w, 140.2, "up")).not.toBe("danger");
  });
});
