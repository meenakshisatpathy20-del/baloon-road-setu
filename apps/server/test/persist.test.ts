import { describe, expect, it } from "vitest";
import { World, type WorldState } from "../src/world.js";

describe("a restart does not erase the road", () => {
  it("keeps reports, the issued alert with its deadline, open decisions and the audit log", () => {
    let t = Date.UTC(2026, 11, 18, 1, 0);
    const now = () => t;
    const w = new World("pilot", "yamuna-mathura", now);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.3, dir: "up" });
    w.decide(w.proposals.find((p) => p.kind === "broadcast")!.id, true);
    const b = w.broadcasts[0];
    const saved = JSON.parse(JSON.stringify(w.saveState())) as WorldState; // through disk, as JSON

    t += 45_000; // the process is down for 45 s
    const w2 = new World("pilot", "yamuna-mathura", now);
    w2.loadState(saved);
    expect(w2.broadcasts[0]).toMatchObject({ id: b.id, expires: b.expires, revision: 1 });
    expect(w2.alertView(b.id)!.status).toBe("active");
    expect(w2.snapshot.signals.filter((s) => s.dir === "up" && s.state === "danger").map((s) => s.kmStart)).toEqual([125, 126, 127]);
    expect(w2.audit.at(-1)!.text).toMatch(/^Restored after a restart \(45 s down\): 1 reports, 1 alerts/);
  });

  it("refuses a state saved for another road", () => {
    const w = new World("a", "yamuna-mathura");
    const r = new World("b", "rural-sugar-belt");
    expect(() => r.loadState(w.saveState())).toThrow(/another corridor/);
  });
});
