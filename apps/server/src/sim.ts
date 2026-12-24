import { postedNow, zoneNear, type Dir, type VehicleKind } from "@roadsetu/brain";
import type { World } from "./world.js";

/**
 * Fleet simulator (🎭 simulated). Vehicles drive along both carriageways. A share of drivers
 * follow RoadSetu's advice (compliance); the rest keep their own speed. Vehicles queue behind a
 * stopped vehicle. Every simulated vehicle is flagged `simulated: true` and labelled in the UI.
 */
export interface SimVehicle {
  id: string;
  kind: VehicleKind;
  km: number;
  dir: Dir;
  speedKmh: number;
  desiredKmh: number;
  complies: boolean;
  stopped: boolean;
  /** Driven by the scenario or a phone, not by the fleet logic. */
  manual?: boolean;
  /** Demo drives of a judge's phone run faster than real time (labelled in the cab). */
  timeScale?: number;
  /** No phone on board (an unlit tractor-trolley, a cart): never reports its own position. */
  noApp?: boolean;
}

const KIND_MIX: [VehicleKind, number][] = [
  ["car", 0.5],
  ["truck", 0.3],
  ["bus", 0.1],
  ["two_wheeler", 0.1], // tractors are not allowed on expressways
];

function pickKind(rnd: () => number, rural: boolean): VehicleKind {
  const mix: [VehicleKind, number][] = rural
    ? [["car", 0.3], ["truck", 0.15], ["bus", 0.1], ["tractor", 0.3], ["two_wheeler", 0.15]]
    : KIND_MIX;
  let x = rnd();
  for (const [k, p] of mix) {
    if ((x -= p) <= 0) return k;
  }
  return "car";
}

/** Small seeded random generator so runs are repeatable. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export class FleetSim {
  vehicles: SimVehicle[] = [];
  /**
   * The (simulated) true visibility along the road, when a scenario sets one. Simulated drivers
   * then answer "how far can you see?" as real drivers would: some of them, roughly right, rarely.
   */
  fog: ((km: number) => number) | null = null;
  /** Share of asked drivers who answer. */
  answerRate = 0.35;
  private timer?: NodeJS.Timeout;
  private rnd: () => number;

  constructor(private world: World, count: number, private compliance = 0.6, seed = 7) {
    this.rnd = seeded(seed);
    const c = world.corridor;
    const rural = c.layout === "two_way";
    for (let i = 0; i < count; i++) {
      const kind = pickKind(this.rnd, rural);
      const dir: Dir = this.rnd() < 0.5 ? "up" : "down";
      const desired = c.postedKmh[kind] * (0.75 + this.rnd() * 0.25);
      this.vehicles.push({
        id: `sim-${kind}-${i}`,
        kind,
        km: c.kmStart + this.rnd() * (c.kmEnd - c.kmStart),
        dir,
        speedKmh: desired,
        desiredKmh: desired,
        complies: this.rnd() < compliance,
        stopped: false,
      });
    }
  }

  add(v: SimVehicle) {
    this.vehicles = this.vehicles.filter((x) => x.id !== v.id);
    this.vehicles.push(v);
  }

  get(id: string) {
    return this.vehicles.find((v) => v.id === id);
  }

  /** Advance the simulation by dt seconds. */
  step(dt: number) {
    const c = this.world.corridor;
    for (const v of this.vehicles) {
      if (v.stopped) {
        v.speedKmh = 0;
      } else if (!v.manual) {
        let target = v.desiredKmh;
        // Drivers who follow advice also keep the fog-season limit; the rest keep their usual speed.
        if (v.complies) target = Math.min(target, postedNow(c, this.world.clock())[v.kind]);
        const sig = this.world.signalAt(v.km, v.dir);
        if (sig && v.complies) {
          const max = sig.maxKmh?.[v.kind];
          if (sig.state === "hold") target = Math.min(target, 15);
          else if (max != null) target = Math.min(target, max);
        }
        // Village, school and bend limits (compliant drivers start slowing 500 m before).
        const zone = v.complies ? zoneNear(this.world.corridor, v.km, v.dir, v.kind, this.world.clock()) : null;
        if (zone) target = Math.min(target, zone.kmh);
        // Queue behind a slower or stopped vehicle in the same direction.
        const ahead = this.vehicles
          // A judge's demo drive runs at 4x and would stall behind every slower car: it overtakes moving
          // traffic, and still queues behind stopped vehicles and the replay's own vehicles.
          .filter((o) => o !== v && o.dir === v.dir && (!(v.timeScale && v.timeScale > 1) || o.speedKmh < 5 || o.manual || o.noApp || o.id.includes("ripple")))
          .map((o) => ({ o, d: (o.km - v.km) * (v.dir === "up" ? 1 : -1) * 1000 }))
          .filter((x) => x.d > 0 && x.d < 60)
          .sort((a, b) => a.d - b.d)[0];
        if (ahead) target = Math.min(target, ahead.o.speedKmh * (ahead.d < 25 ? 0 : 1));
        // Smooth acceleration and braking.
        const maxChange = (target < v.speedKmh ? 18 : 6) * dt;
        v.speedKmh += Math.max(-maxChange, Math.min(maxChange, target - v.speedKmh));
      }
      const dKm = ((v.speedKmh / 3.6) * dt * (v.timeScale ?? 1)) / 1000;
      v.km += v.dir === "up" ? dKm : -dKm;
      if (v.km > c.kmEnd) v.km = c.kmStart + 0.05;
      if (v.km < c.kmStart) v.km = c.kmEnd - 0.05;
    }
    for (const v of this.vehicles) {
      if (v.manual && v.id.startsWith("phone-")) continue; // phones report their own position
      if (v.noApp) continue; // no phone on board: only the vehicles behind it can tell
      this.world.updateVehicle({ vehicleId: v.id, kind: v.kind, km: v.km, dir: v.dir, speedKmh: v.speedKmh, simulated: !v.id.startsWith("phone-") });
      // Asked on a grey block (the same rule as for a phone): answer with the true visibility ± 20%.
      if (this.fog && !v.id.startsWith("phone-") && this.world.cabState(v.id)?.askVisibility && this.rnd() < this.answerRate * dt) {
        this.world.reportVisibility(v.id, Math.round(this.fog(v.km) * (0.8 + this.rnd() * 0.4)));
      }
    }
  }

  start(intervalMs = 1000) {
    this.stop();
    this.timer = setInterval(() => {
      this.step(intervalMs / 1000);
      this.world.recompute();
    }, intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

export interface ScenarioStep {
  atS: number;
  label: string;
  run: (w: World, sim: FleetSim) => void;
}

/**
 * "Run the foggy morning": a scripted replay used by judge mode. Visibility follows the shape of
 * the real Lucknow airport curve on Dec 16, 2025 (1.2 km → under 50 m), placed on this stretch
 * and compressed in time. Labelled as a simulated replay in the UI.
 */
/**
 * "What if RoadSetu had been running on 16 Dec 2025?" On that morning, at about 04:30, buses and
 * cars piled up in dense fog near milestone 127 of the Yamuna Expressway near Mathura; 13 people
 * died (as reported). This replay places a first stop near km 127 and shows what every vehicle
 * behind it would have been told. Vehicles and timings are simulated; the fog curve is the real
 * Lucknow airport record of that night.
 */
export function foggyMorning(heroKm = 127.3): ScenarioStep[] {
  // As on 16 Dec 2025: traffic towards Noida/Delhi ("down", km falling). Upstream is higher km.
  const D = "down" as const;
  const camA = Math.round((heroKm + 2.4) * 10) / 10; // behind the crash
  const camB = Math.round((heroKm - 4.5) * 10) / 10; // ahead of it
  const hero = "sim-truck-HERO";
  return [
    {
      atS: 0,
      label: "04:10 · Control room turns fog watch on: green now needs someone who can see",
      run: (w, sim) => {
        w.setFogWatch(true);
        // Simulated fog for the replay: densest around the crash site, as the 16 Dec reports describe.
        sim.fog = (km) => (Math.abs(km - heroKm) < 6 ? 70 : Math.abs(km - heroKm) < 18 ? 120 : 260);
      },
    },
    {
      atS: 3,
      label: "04:13 · Drivers start answering “kitna dikh raha hai?”: two who agree confirm a block (🎭 simulated drivers)",
      run: () => {},
    },
    {
      atS: 2,
      label: "04:12 · Staff at the Agra toll plaza (km 150), where Noida-bound traffic enters: about 150 m",
      run: (w) => w.addReading({ kind: "visibility", source: "toll", senderId: "toll-agra-2", km: 149.8, dir: D, visM: 150 }),
    },
    {
      atS: 5,
      label: `04:15 · Camera km ${Math.floor(camA)} measures 90 m; camera km ${Math.floor(camB)} measures 80 m`,
      run: (w) => {
        w.addReading({ kind: "visibility", source: "camera", senderId: `cam-${Math.floor(camA)}`, km: camA, dir: D, visM: 90 });
        w.addReading({ kind: "visibility", source: "camera", senderId: `cam-${Math.floor(camB)}`, km: camB, dir: "up", visM: 80 });
      },
    },
    {
      atS: 6,
      label: "04:26 · A loaded truck is heading towards Noida at 62 km/h; sleeper buses follow",
      run: (_w, sim) =>
        sim.add({ id: hero, kind: "truck", km: heroKm + 0.15, dir: D, speedKmh: 62, desiredKmh: 62, complies: true, stopped: false, manual: true }),
    },
    {
      atS: 10,
      label: "04:28 · First collision: the truck stops in the carriageway. Its phone raises an auto-flare",
      run: (w, sim) => {
        const t = sim.get(hero);
        if (!t) return;
        t.stopped = true;
        t.speedKmh = 0;
        const now = w.clock();
        w.updateVehicle({
          vehicleId: hero,
          kind: "truck",
          km: t.km,
          dir: D,
          speedKmh: 0,
          simulated: true,
          samples: [
            { t: now - 2000, speedKmh: 62 },
            { t: now - 1000, speedKmh: 30, accelG: 0.95 },
            { t: now, speedKmh: 0, accelG: 0.4 },
          ],
        });
      },
    },
    {
      atS: 14,
      label: "04:28 · The driver says “haan, accident”: confirmed in seconds; red sent 2 km back, every phone behind warned; the driver is told to get everyone behind the crash barrier",
      run: (w, sim) => {
        const t = sim.get(hero);
        if (t) w.addReading({ kind: "stopped", source: "driver_voice", senderId: hero, km: t.km, dir: D });
      },
    },
    {
      atS: 40,
      label: "04:58 · Patrol at the Agra toll: under 50 m. No speed number: hold, and a convoy is proposed",
      run: (w) => w.addReading({ kind: "visibility", source: "patrol", senderId: "patrol-3", km: 150.4, dir: D, visM: 40 }),
    },
    {
      atS: 70,
      label: "05:15 · Highway patrol clears the carriageway and confirms the road is clear",
      run: (w, sim) => {
        const t = sim.get(hero);
        if (t) {
          t.stopped = false;
          sim.vehicles = sim.vehicles.filter((v) => v.id !== hero);
          w.positions.delete(hero);
          w.addReading({ kind: "clear", source: "patrol", senderId: "patrol-3", km: t.km, dir: D });
        }
      },
    },
  ];
}

/**
 * Simulated replay on the rural two-way road: night, fog, a sugarcane tractor-trolley with no
 * working tail-lights. No cameras or patrol here: evidence comes from people and phones only.
 */
export function ruralNight(): ScenarioStep[] {
  const tractor = "sim-tractor-HERO";
  return [
    { atS: 0, label: "21:30 · Fog watch on for the rural road (no cameras, no patrol on this road)", run: (w) => w.setFogWatch(true) },
    {
      atS: 2,
      label: "21:32 · A dhaba owner and a bus conductor both call in: about 60 m",
      run: (w) => {
        w.addReading({ kind: "visibility", source: "phone_line", senderId: "citizen:dhaba-km8", km: 8.2, dir: "up", visM: 60 });
        w.addReading({ kind: "visibility", source: "phone_line", senderId: "citizen:bus-conductor", km: 9.1, dir: "up", visM: 70 });
      },
    },
    {
      atS: 4,
      label: "21:33 · A tractor-trolley loaded with cane moves at 18 km/h: no tail-lights, no phone, no app",
      run: (_w, sim) => {
        sim.add({ id: tractor, kind: "tractor", km: 8.4, dir: "up", speedKmh: 18, desiredKmh: 18, complies: true, stopped: false, manual: true, noApp: true });
        // Cars with the app come up behind it and have to brake hard to its speed.
        [8.3, 8.18, 8.04].forEach((km, i) => sim.add({ id: `sim-car-ripple-${i}`, kind: "car", km, dir: "up", speedKmh: 48, desiredKmh: 48, complies: false, stopped: false }));
      },
    },
    {
      atS: 22,
      label: "21:34 · Cars behind it brake hard to 18 km/h: RoadSetu infers an unlit slow vehicle and slows the block for everyone behind",
      run: () => {},
    },
    {
      atS: 40,
      label: "21:36 · The tractor's axle breaks; a car driver stuck behind says “gaadi ruki hai”",
      run: (w, sim) => {
        const t = sim.get(tractor);
        if (!t) return;
        t.stopped = true;
        t.speedKmh = 0;
        w.addReading({ kind: "stopped", source: "driver_voice", senderId: "sim-car-ripple-0", km: t.km, dir: "up" });
      },
    },
    {
      atS: 44,
      label: "21:36 · A car driver behind confirms by voice: red sent back 2 blocks; oncoming lane told to slow",
      run: (w, sim) => {
        const t = sim.get(tractor);
        if (t) w.addReading({ kind: "stopped", source: "driver_voice", senderId: "sim-car-witness", km: t.km, dir: "up" });
      },
    },
  ];
}

export class ScenarioRunner {
  private timers: NodeJS.Timeout[] = [];
  startedAt = 0;
  steps: ScenarioStep[] = [];
  done: string[] = [];

  run(world: World, sim: FleetSim, steps: ScenarioStep[], speed = 1) {
    this.cancel();
    this.steps = steps;
    this.done = [];
    this.startedAt = Date.now();
    for (const s of steps) {
      this.timers.push(
        setTimeout(() => {
          s.run(world, sim);
          this.done.push(s.label);
          world.log("system", `▶ ${s.label}`);
          world.recompute();
        }, (s.atS * 1000) / speed),
      );
    }
  }

  cancel() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
}
