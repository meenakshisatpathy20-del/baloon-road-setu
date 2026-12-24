import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

function fakeClock(start = Date.UTC(2026, 11, 18, 1, 0)) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

function issued(clock = fakeClock()) {
  const w = new World("t", "yamuna-mathura", clock.now);
  w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.3, dir: "up" });
  w.decide(w.proposals.find((p) => p.kind === "broadcast")!.id, true);
  return { w, clock, b: w.broadcasts[0] };
}

describe("a public alert that is safe to forward", () => {
  it("has a deadline and a page that shows the alert and the same stretch now", () => {
    const { w, b, clock } = issued();
    expect(b.expires - clock.now()).toBe(20 * 60_000);
    const v = w.alertView(b.id)!;
    expect(v.status).toBe("active");
    expect(v.alert.zone).toMatchObject({ kmFrom: 125, kmTo: 128, dir: "up" });
    expect(v.live.some((s) => s.state === "danger")).toBe(true);
    expect((v.alert as Record<string, unknown>).xml).toBeUndefined();
    expect(w.capFor(b, "https://x.example/alert?id=1")).toContain("<web>https://x.example/alert?id=1</web>");
    expect(w.alertView("nope")).toBeNull();
  });

  it("a bigger red zone revises the alert but keeps its deadline", () => {
    const { w, b, clock } = issued();
    const deadline = b.expires;
    clock.advance(3 * 60_000);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p2", km: 128.4, dir: "up" });
    expect(b.revision).toBe(2);
    expect(b.zone).toMatchObject({ kmFrom: 125, kmTo: 129 });
    expect(b.history.at(-1)!.what).toBe("Red zone changed from km 125–128 to km 125–129; deadline unchanged");
    expect(w.capFor(b)).toContain("<msgType>Update</msgType>");
    expect(w.capFor(b)).toContain(`<references>control-room@roadsetu.example,${b.id},`);
    expect(w.alertView(b.id)!.alert.id).toBe(b.id); // the forwarded link still works
    expect(b.expires).toBe(deadline);
  });

  it("near the deadline a person is asked to extend; only an approval moves it", () => {
    const { w, b, clock } = issued();
    const deadline = b.expires;
    clock.advance(10 * 60_000);
    w.recompute();
    expect(w.proposals.some((p) => p.kind === "extend")).toBe(false); // not yet
    clock.advance(6 * 60_000);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.3, dir: "up" }); // still there
    const ask = w.proposals.filter((p) => p.kind === "extend");
    expect(ask).toHaveLength(1);
    expect(ask[0].text).toMatch(/expires at \d\d:\d\d and the road is still red/);
    expect(b.expires).toBe(deadline); // nothing moves on its own
    w.recompute();
    expect(w.proposals.filter((p) => p.kind === "extend")).toHaveLength(1); // asked once per deadline
    w.decide(ask[0].id, true);
    expect(b.expires).toBe(deadline + 20 * 60_000);
    expect(b.revision).toBeGreaterThan(1);
    const xml = w.capFor(b);
    expect(xml).toContain("<msgType>Update</msgType>");
    expect(xml).toContain(`<references>control-room@roadsetu.example,${b.history.length === 2 ? b.id : b.id + "-r" + (b.revision - 1)},`);
    expect(xml).toContain(`<identifier>${b.id}-r${b.revision}</identifier>`);
  });

  it("expires exactly at its deadline, and an unanswered extension question closes with it", () => {
    const { w, b, clock } = issued();
    clock.advance(16 * 60_000);
    w.addReading({ kind: "stopped", source: "patrol", senderId: "p", km: 127.3, dir: "up" });
    const ask = w.proposals.find((p) => p.kind === "extend")!;
    clock.advance(b.expires - clock.now() - 1000);
    w.recompute();
    expect(w.alertView(b.id)!.status).toBe("active"); // one second before
    clock.advance(1000);
    w.recompute();
    expect(w.alertView(b.id)!.status).toBe("expired"); // at the deadline
    expect(ask.status).toBe("rejected");
    expect(w.decide(ask.id, true)).toBeNull();
  });

  it("a person can withdraw it early: CAP Cancel, and the page shows it as ended", () => {
    const { w, b } = issued();
    expect(w.withdraw(b.id, "toll staff reported the road clear")).not.toBeNull();
    expect(w.alertView(b.id)!.status).toBe("expired");
    expect(w.capFor(b)).toContain("<msgType>Cancel</msgType>");
    expect(b.history.at(-1)!.what).toBe("Withdrawn by the control room: toll staff reported the road clear");
    expect(w.withdraw(b.id, "again")).toBeNull();
  });
});
