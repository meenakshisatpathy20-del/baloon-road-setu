import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";

const stateAt = (w: World, km: number, dir: "up" | "down") => w.snapshot.signals.find((s) => s.dir === dir && km >= s.kmStart && km < s.kmEnd)!;

describe("roadside posts: reporters who are always there on a quiet road", () => {
  function rural() {
    const w = new World("t", "rural-sugar-belt");
    w.setFogWatch(true);
    w.registerPost({ name: "Petrol pump", km: 18.1, phone: "+91 90000 00103" });
    w.registerPost({ name: "Dhaba", km: 18.6, phone: "9000000104" });
    return w;
  }

  it("a text from a post makes its block yellow (unconfirmed); a second post confirms it", () => {
    const w = rural();
    const r = w.postSms("9000000103", "DHUND 60")!;
    expect(r.reading?.source).toBe("roadside_post");
    expect(r.reply).toMatch(/km 18.1/);
    expect(stateAt(w, 18.1, "up").state).toBe("slow");
    expect(stateAt(w, 18.1, "up").visM).toBeNull(); // one sender: not confirmed yet
    w.postSms("+919000000104", "fog 70");
    expect(stateAt(w, 18.1, "up").visM).not.toBeNull(); // two posts agree
    expect(stateAt(w, 18.1, "down").state).toBe("slow"); // visibility holds for both directions
  });

  it("one post texting again and again is still one sender", () => {
    const w = rural();
    for (let i = 0; i < 5; i++) w.postSms("9000000103", "GAADI RUKI");
    expect(stateAt(w, 18.1, "up").state).not.toBe("danger");
  });

  it("an unknown number is refused, and a text it cannot read gets the help line", () => {
    const w = rural();
    expect(w.postSms("9999999999", "DHUND 50")).toBeNull();
    expect(w.postSms("9000000103", "namaste")!.reading).toBeNull();
  });

  it("in fog watch a phone on a block nobody has reported gets a precautionary number, not just 'drive carefully'", () => {
    const w = new World("t", "rural-sugar-belt");
    w.setFogWatch(true);
    w.updateVehicle({ vehicleId: "c", kind: "car", km: 24.5, dir: "up", speedKmh: 50, lang: "en" });
    w.updateVehicle({ vehicleId: "t", kind: "truck", km: 24.5, dir: "up", speedKmh: 40, lang: "en" });
    const car = w.cabState("c")!.message, truck = w.cabState("t")!.message;
    expect(car.state).toBe("nodata");
    expect(car.maxKmh).toBe(40);
    expect(truck.maxKmh).toBe(30);
    expect(car.line).toMatch(/until someone reports/);
  });

  it("fog likely: each post is asked once by SMS, and a one-digit reply becomes a visibility", async () => {
    const w = rural();
    const sent: string[] = [];
    w.sendSms = async (phone) => { sent.push(phone); return true; };
    const asked = w.askPosts("test");
    expect(asked).toHaveLength(2);
    expect(asked[0].text).toMatch(/1 = saaf, 2 = halki dhund, 3 = ghani dhund/);
    expect(sent).toEqual(["9000000103", "9000000104"]);
    expect(w.askPosts("again")).toHaveLength(0); // at most once in 6 hours
    const r = w.postSms("9000000103", "3")!;
    expect(r.reading).toMatchObject({ kind: "visibility", visM: 40, source: "roadside_post" });
    expect(r.reply).toMatch(/40 m darj/);
    expect(r.triage).toMatchObject({ intent: "FOG", by: "code" });
    expect(w.postSms("9000000104", "1")!.reading).toMatchObject({ visM: 500 });
  });

  it("a digit without a question is not read as fog", () => {
    const w = rural();
    expect(w.postSms("9000000103", "3")!.reading).toBeNull();
  });

  it("turning fog watch on asks the posts", () => {
    const w = new World("t2", "rural-sugar-belt");
    w.setFogWatch(false);
    w.registerPost({ name: "Dhaba", km: 18.6, phone: "9000000104" });
    w.setFogWatch(true);
    expect(w.outbox).toHaveLength(1);
  });

  it("counts each post's reports this month, and those another source confirmed", () => {
    const w = rural();
    w.postSms("9000000103", "DHUND 60");
    const pump = () => w.posts.find((p) => p.phone === "9000000103")!;
    expect(pump()).toMatchObject({ reports: 1, confirmed: 0 });
    w.postSms("9000000104", "fog 70"); // the dhaba, 0.5 km away, agrees
    expect(pump()).toMatchObject({ reports: 1, confirmed: 1 });
    expect(w.posts.find((p) => p.phone === "9000000104")).toMatchObject({ reports: 1, confirmed: 1 });
    expect(w.publicState().posts[0]).not.toHaveProperty("phone", "9000000103");
  });
});

describe("public alerts follow SOP RS-ALERT-01", () => {
  it("records the officer's checklist with the approval in the audit log", () => {
    const w = new World("t3", "yamuna-mathura");
    w.addReading({ source: "toll", kind: "stopped", senderId: "toll-1", km: 127.4, dir: "down" });
    w.addReading({ source: "camera", kind: "stopped", senderId: "cam-1", km: 127.5, dir: "down" });
    const p = w.proposals.find((x) => x.kind === "broadcast");
    expect(p).toBeTruthy();
    w.decide(p!.id, true, { checks: ["evidence", "advisory", "made-up"], officer: "PCR-14" });
    expect(p!.sop).toEqual({ id: "SOP RS-ALERT-01", checks: ["evidence", "advisory"], officer: "PCR-14" });
    expect(w.audit.some((a) => /under SOP RS-ALERT-01 by PCR-14/.test(a.text))).toBe(true);
  });
});
