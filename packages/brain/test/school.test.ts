import { describe, expect, it } from "vitest";
import { advisedMaxKmh, childrenOnBoard, CORRIDORS, fogWatchGreyMessage, postedNow, precautionKmh, schoolHours, SCHOOL_HOURS_KMH, SCHOOL_VEHICLE_KMH, zoneKmh, zoneMessage, type SpeedZone } from "../src/index.js";

// India time = UTC + 5:30. 2026-12-21 is a Monday, 2026-12-20 a Sunday.
const ist = (iso: string) => Date.parse(iso + "+05:30");
const school: SpeedZone = { kmStart: 3.2, kmEnd: 4, kind: "school", name: "school near Banat", kmh: 30, heavyKmh: 25 };

describe("school vans: children on board", () => {
  it("a school van is never above 40 km/h, even where cars may do 100", () => {
    const y = CORRIDORS["yamuna-mathura"];
    expect(SCHOOL_VEHICLE_KMH).toBe(40);
    expect(postedNow(y, ist("2026-07-01T10:00:00")).school_van).toBe(40);
    expect(postedNow(y, ist("2026-07-01T10:00:00")).car).toBe(100);
    expect(advisedMaxKmh(null, "school_van", postedNow(y, Date.now()).school_van)).toBe(40);
  });

  it("in fog it steps down with the heavy vehicles: 30 in dense fog where a car gets 40", () => {
    expect(advisedMaxKmh(75, "school_van", 40)).toBe(30);
    expect(advisedMaxKmh(75, "car", 60)).toBe(40);
    expect(precautionKmh("school_van", 40)).toBe(30);
    expect(advisedMaxKmh(30, "school_van", 40)).toBeNull(); // under 50 m: hold, no number for anyone
  });

  it("every spoken speed starts with 'children on board'; a message with no number is left alone", () => {
    const m = childrenOnBoard(fogWatchGreyMessage(30, "hi"), "hi");
    expect(m.spoken.startsWith("Bachche saath hain.")).toBe(true);
    expect(childrenOnBoard(fogWatchGreyMessage(30, "en"), "en").spoken).toMatch(/^Children on board\. .*Not above 30/);
    const none = { state: "nodata" as const, title: "", line: "", big: null, maxKmh: null, spoken: "Drive carefully." };
    expect(childrenOnBoard(none, "en").spoken).toBe("Drive carefully.");
  });
});

describe("school zones: 25 km/h for everyone in school hours", () => {
  it("school hours are 7–9 and 13–15 India time, Monday to Saturday", () => {
    expect(schoolHours(ist("2026-12-21T07:30:00"))).toBe(true);
    expect(schoolHours(ist("2026-12-21T14:59:00"))).toBe(true);
    expect(schoolHours(ist("2026-12-21T11:00:00"))).toBe(false);
    expect(schoolHours(ist("2026-12-20T07:30:00"))).toBe(false); // Sunday
  });

  it("the zone drops to 25 for cars and trucks in school hours and relaxes after", () => {
    expect(zoneKmh(school, "car", ist("2026-12-21T08:00:00"))).toBe(SCHOOL_HOURS_KMH);
    expect(zoneKmh(school, "truck", ist("2026-12-21T08:00:00"))).toBe(25);
    expect(zoneKmh(school, "car", ist("2026-12-21T11:00:00"))).toBe(30);
    expect(zoneKmh(school, "school_van", ist("2026-12-21T11:00:00"))).toBe(25); // heavy limit for vans
  });

  it("other zones do not change with school hours", () => {
    const market: SpeedZone = { kmStart: 9, kmEnd: 10, kind: "market", name: "market", kmh: 40, heavyKmh: 30 };
    expect(zoneKmh(market, "car", ist("2026-12-21T08:00:00"))).toBe(40);
  });

  it("the cab says it is school time", () => {
    const m = zoneMessage(school, 25, 300, "en", ist("2026-12-21T08:00:00"));
    expect(m.line).toMatch(/school time/);
    expect(m.spoken).toMatch(/^School time: children at the gate\./);
    expect(zoneMessage(school, 30, 300, "en", ist("2026-12-21T11:00:00")).line).not.toMatch(/school time/);
  });
});
