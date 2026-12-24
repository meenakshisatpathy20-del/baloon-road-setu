// Every vehicle type, every road type, every season: the safe speeds the cab would show (rules only).
import { CORRIDORS, terrainOf } from "@roadsetu/brain";
const VEHICLE_KINDS = ["car", "two_wheeler", "truck", "bus", "tractor", "school_van"] as const;
import { World } from "../src/world.js";
import { DEMO_SEASONS, runCrew } from "../src/crew.js";

let at = Date.UTC(2027, 0, 12, 0, 30);
const bad: string[] = [];
for (const c of Object.values(CORRIDORS)) {
  const t = terrainOf(c);
  for (const s of DEMO_SEASONS.filter((d) => !d.only || d.only.includes(t))) {
    const w = new World(`j-${c.id}-${s.id}`, c.id, () => at);
    w.fogWatchActive = false;
    const run = await runCrew(w, { weather: s.weather(c), notes: [], useModel: false, conditionsOnly: true });
    w.setConditions(run.applied, ["rules", "agent"]);
    at += 10 * 60_000; // a clear block needs a few minutes of calm before it shows green
    w.recompute();
    at -= 10 * 60_000;
    const sig = w.snapshot.signals.filter((x) => x.dir === "up");
    const worst = sig.reduce((a, b) => ((a.maxKmh?.car ?? 999) <= (b.maxKmh?.car ?? 999) ? a : b));
    const row = VEHICLE_KINDS.map((k) => `${k}:${worst.state === "hold" ? "HOLD" : worst.maxKmh?.[k] ?? "-"}`).join(" ");
    console.log(`${c.id.padEnd(18)} ${t.padEnd(6)} ${s.id.padEnd(13)} km ${String(worst.kmStart).padEnd(5)} ${worst.state.padEnd(6)} ${row}`);
    for (const x of sig) for (const k of VEHICLE_KINDS) {
      const v = x.maxKmh?.[k];
      const posted = c.postedKmh[k];
      if (v != null && v > posted) bad.push(`${c.id} ${s.id} km ${x.kmStart} ${k} ${v} > posted ${posted}`);
      if (v != null && x.surface === "ice" && v > 30) bad.push(`${c.id} ${s.id} km ${x.kmStart} ${k} ${v} on ice`);
    }
  }
}
console.log(bad.length ? bad.join("\n") : "No speed above the posted limit; none above 30 on ice.");
