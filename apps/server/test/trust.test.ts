import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

/** Drives phones down the same carriageway together, posting every 2 s, as the cab does. */
function setup() {
  let now = Date.UTC(2026, 11, 18, 23, 0);
  const w = new World("t", "yamuna-mathura", () => now);
  const drive = (phones: { id: string; km: number }[], seconds: number, kmh = 60) => {
    for (let s = 0; s < seconds; s += 2) {
      for (const p of phones) {
        p.km -= (kmh / 3600) * 2;
        w.updateVehicle({ vehicleId: p.id, kind: "car", km: p.km, dir: "down", speedKmh: kmh });
      }
      now += 2000;
    }
    w.recompute();
  };
  return { w, drive };
}

describe("one person cannot confirm a hazard alone", () => {
  it("two tabs that just joined, on one network, count as one sender: the block stays unconfirmed", () => {
    const { w, drive } = setup();
    const a = { id: "phone-a", km: 131 }, b = { id: "phone-b", km: 130.9 };
    drive([a, b], 6);
    w.reportVisibility("phone-a", 70, "citizen:samehome");
    w.reportVisibility("phone-b", 70, "citizen:samehome");
    expect(w.signalAt(a.km, "down")!.reason).toMatch(/unconfirmed/);
    expect(w.audit.some((x) => /anonymous citizen \(has not driven this road yet\)/.test(x.text))).toBe(true);
  });

  it("two phones in the same car count once", () => {
    const { w, drive } = setup();
    const a = { id: "phone-a", km: 133 }, b = { id: "phone-b", km: 133.02 };
    drive([a, b], 90);
    expect(w.senderFor("phone-b", b.km, "net:1").why).toBe("same-vehicle");
    w.reportVisibility("phone-a", 70, "net:1");
    w.reportVisibility("phone-b", 70, "net:2");
    expect(w.signalAt(a.km, "down")!.reason).toMatch(/unconfirmed/);
  });

  it("two drivers who have each driven the road, apart, confirm it, even behind one carrier address", () => {
    const { w, drive } = setup();
    const a = { id: "phone-a", km: 133 }, b = { id: "phone-b", km: 133.6 };
    drive([a, b], 90);
    expect(w.senderFor("phone-a", a.km, "carrier").why).toBe("driven");
    w.reportVisibility("phone-a", 70, "carrier");
    w.reportVisibility("phone-b", 80, "carrier");
    const s = w.signalAt(a.km, "down")!;
    expect(s.state).toBe("slow");
    expect(s.reason).not.toMatch(/unconfirmed/);
  });
});
