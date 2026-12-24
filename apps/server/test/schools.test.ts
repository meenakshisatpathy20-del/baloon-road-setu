import { describe, expect, it } from "vitest";
import { World } from "../src/world.js";
import { SCHOOLS } from "../src/schools.js";

const ist = (iso: string) => Date.parse(iso + "+05:30");

function world(at: string) {
  let now = ist(at);
  const w = new World("t", "rural-sugar-belt", () => now);
  w.registerSchool({ name: "Kisan Inter College", km: 0, phone: "9000000301", vanPhones: ["9000000302", "9000000303"], source: "osm", osm: "node/1" });
  w.registerSchool({ name: "Primary school, Banat", km: 3.6, phone: "9000000201", vanPhones: ["9000000211"], source: "example" });
  return { w, tick: (ms: number) => (now += ms) };
}

describe("schools: the dawn fog notice", () => {
  it("texts each principal and each van driver once, and says the district's order comes first", () => {
    const { w } = world("2026-12-21T05:00:00");
    const sent = w.notifySchools("test");
    expect(sent).toHaveLength(5); // 2 principals + 3 van drivers
    expect(sent.filter((m) => m.to === "school")[0].text).toMatch(/Aaj subah .*ghani dhund.*30 km\/h se upar na chalein.*Zila prashasan ka aadesh/);
    expect(sent.filter((m) => m.to === "van")[0].text).toMatch(/Bachche saath hon to 30 se upar nahin/);
    expect(w.publicState().schools![0].phone).toMatch(/^••••\d{3}$/);
  });

  it("at most once a day per school; the control room can send it again", () => {
    const { w, tick } = world("2026-12-21T05:00:00");
    w.notifySchools("auto");
    expect(w.notifySchools("auto")).toHaveLength(0);
    expect(w.notifySchools("control room", true)).toHaveLength(5);
    tick(24 * 3600_000);
    expect(w.notifySchools("auto")).toHaveLength(5);
  });

  it("in the evening it warns about tomorrow morning", () => {
    const { w } = world("2026-12-21T19:00:00");
    expect(w.notifySchools("auto")[0].text).toMatch(/Kal subah/);
  });
});

describe("schools: the principal's weekly report", () => {
  it("counts a van's minutes over the safe speed, per van and never per child", () => {
    const { w, tick } = world("2026-12-21T11:00:00");
    w.vanSchool.set("phone-school_van-ab12c", w.schools[0].id);
    for (let i = 0; i < 60; i++) {
      w.updateVehicle({ vehicleId: "phone-school_van-ab12c", kind: "school_van", km: 15 + i * 0.01, dir: "up", speedKmh: i < 30 ? 35 : 55 });
      tick(5000);
    }
    const r = w.schoolReport();
    expect(r.vans).toHaveLength(1);
    expect(r.vans[0].school).toBe("Kisan Inter College");
    expect(r.vans[0].minutes).toBe(5);
    expect(r.vans[0].overPct).toBeGreaterThanOrEqual(45);
    expect(r.vans[0].topOverKmh).toBe(15); // 55 where the van may do 40
    expect(JSON.stringify(r)).not.toMatch(/child|student|lat|lon/i);
  });

  it("a school van's cab says 'children on board' and counts the warnings it heard", () => {
    const { w } = world("2026-12-21T11:00:00");
    w.setFogWatch(true);
    w.updateVehicle({ vehicleId: "phone-school_van-x1", kind: "school_van", km: 22, dir: "up", speedKmh: 30 });
    w.updateVehicle({ vehicleId: "phone-school_van-x1", kind: "school_van", km: 22.1, dir: "up", speedKmh: 30 });
    const s = w.cabState("phone-school_van-x1")!;
    expect(s.message.maxKmh).toBe(30);
    expect(s.message.spoken).toMatch(/^Bachche saath hain\./);
    expect(w.schoolReport().vans[0].warnings).toBe(1);
    w.cabState("phone-school_van-x1");
    expect(w.schoolReport().vans[0].warnings).toBe(1); // the same warning is not counted twice
  });

  it("old drives drop out after 7 days", () => {
    const { w, tick } = world("2026-12-21T11:00:00");
    w.updateVehicle({ vehicleId: "phone-school_van-old", kind: "school_van", km: 5, dir: "up", speedKmh: 30 });
    tick(8 * 24 * 3600_000);
    expect(w.schoolReport().vans).toHaveLength(0);
  });
});

describe("schools along the pilot roads", () => {
  it("real schools from OpenStreetMap, plus one marked example for the unmapped village schools", () => {
    const rural = SCHOOLS["rural-sugar-belt"];
    expect(rural.some((s) => s.source === "osm" && /^(node|way|relation)\/\d+$/.test(s.osm ?? ""))).toBe(true);
    expect(rural.filter((s) => s.source === "example")).toHaveLength(1);
    for (const s of rural) expect(s.km).toBeGreaterThanOrEqual(0);
  });
});

describe("open speed lookup agrees with the cab", () => {
  it("on a grey block under fog watch it gives the precautionary number, not the posted limit", () => {
    const { w } = world("2026-12-21T05:00:00");
    const sig = w.signalAt(20, "up");
    expect(sig?.state ?? "nodata").toBe("nodata");
    expect(w.speedAdvice(sig, 20, "school_van")).toMatchObject({ kmh: 30, why: expect.stringMatching(/fog watch/) });
    w.fogWatchActive = false;
    expect(w.speedAdvice(sig, 20, "school_van").kmh).toBe(40);
  });
});
