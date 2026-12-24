import {
  blockIndexAt,
  cabMessage,
  zoneMessage,
  childrenOnBoard,
  zoneNear,
  inStopZone,
  triageRules,
  triageReadings,
  type Triage,
  SMS_HELP,
  fogWatchGreyMessage,
  precautionKmh,
  type SpeedZone,
  zoneKmh,
  computeSignals,
  CORRIDORS,
  detectSuddenStop,
  probeReadings,
  detectBumps,
  tailLightMessage,
  aheadNote,
  stopAdvice,
  alertSms,
  alertStatus,
  ALERT_LIFE_MS,
  capReference,
  capTime,
  EXTEND_ASK_MS,
  alertZones,
  capXml,
  type AlertZone,
  inSeason,
  postedNow,
  distanceAheadM,
  DISTANT_SIGNAL_M,
  type AheadNote,
  type StopAdvice,
  virtualTailLight,
  inferUnseenObstacles,
  isHeldUp,
  inferredTailMessage,
  type SlowEvent,
  type InferredObstacle,
  type BlockSignal,
  type BlockCondition,
  type CabMessage,
  type Corridor,
  type Dir,
  type Lang,
  type MotionSample,
  type Reading,
  type SignalSnapshot,
  type Source,
  type Trust,
  type VehicleKind,
  type VehiclePosition,
  SpeedLog,
  ASK_OPEN_MS,
  askVisibilityDue,
  VIS_REPORT_GAP_MS,
  limitHere,
  topHotspots,
} from "@roadsetu/brain";

/** A phone still this long in one place is parked by the road, not stuck in traffic. */
export const PARKED_MS = 10 * 60_000;
/** The server decides trust from the source. A client can never claim its own trust level. */
export const TRUST_BY_SOURCE: Record<Source, Trust> = {
  patrol: "high",
  toll: "high",
  camera: "high",
  driver_voice: "medium",
  phone_camera: "medium",
  phone_line: "medium",
  roadside_post: "medium",
  auto_flare: "medium",
  probe: "medium",
  nowcast: "low",
};

export interface RoadsidePost {
  id: string;
  name: string;
  km: number;
  /** Phone number the post texts from (digits only); never shown in full. */
  phone: string;
  /** Example posts seeded for the demo, until the road authority registers real ones. */
  example?: boolean;
  lastAt?: number;
  lastText?: string;
  /** When RoadSetu last texted this post to ask about fog (it then accepts a one-digit reply). */
  askedAt?: number;
  /** This month's reports, and how many another source confirmed: shown to the panchayat as thanks. */
  month?: string;
  reports?: number;
  confirmed?: number;
}

/** One text RoadSetu sends to a roadside post or a school (through SMS_OUTBOUND_URL in a pilot; logged in the demo). */
export interface OutboundSms { at: number; postId: string; name: string; text: string; sent: boolean; to?: "post" | "school" | "van" }

/**
 * A school along the road, registered once by the district (or the school itself): where its gate is,
 * the principal's number and its van drivers' numbers. Never children's data: RoadSetu knows vans, not who rides in them.
 */
export interface SchoolContact {
  id: string;
  name: string;
  km: number;
  /** Principal's phone (digits only); never shown in full. */
  phone: string;
  /** Van drivers' phones (digits only); never shown in full. */
  vanPhones: string[];
  /** Where the school comes from: mapped in OpenStreetMap, or an example the district replaces. */
  source: "osm" | "example";
  osm?: string;
  /** India-time day (YYYY-MM-DD) of the last dawn fog notice, so a school gets one a day at most. */
  notifiedDay?: string;
}

/** One school van's driving, for the principal's weekly report: time over the safe speed, warnings heard. */
export interface VanStats { vehicleId: string; schoolId: string | null; since: number; lastAt: number; movingS: number; overS: number; topOverKmh: number; warnings: number }
const VAN_REPORT_MS = 7 * 24 * 3600_000;

/**
 * The standard operating procedure an officer follows before a public alert (docs/SOP.md). The
 * checklist is recorded with the approval, so an officer who followed it is covered if the alert
 * turns out to be a false alarm: the alert is advisory, expires by itself, and can be withdrawn.
 */
export const ALERT_SOP = {
  id: "SOP RS-ALERT-01",
  checks: {
    evidence: "two independent sources agree, the latest under 10 min old",
    verify: "a patrol, CCTV or toll booth was asked to verify",
    advisory: "the alert is advisory, expires by itself, and will be withdrawn when the road is clear",
  },
  required: ["evidence", "advisory"] as const,
};

const ASK_EVERY_MS = 6 * 60 * 60_000;
const ASK_REPLY_MS = 3 * 60 * 60_000;
/** The answer to "Fog near you? 1 clear, 2 light, 3 thick" as a visibility, in metres. */
export const ASK_REPLY_VIS: Record<string, number> = { "1": 500, "2": 150, "3": 40 };

export interface AuditEntry {
  at: number;
  kind: "signal" | "report" | "voice" | "policy" | "system";
  text: string;
}

export interface CabState {
  vehicleId: string;
  kind: VehicleKind;
  km: number;
  dir: Dir;
  speedKmh: number;
  signal: BlockSignal | null;
  message: CabMessage;
  /** An approved control-room instruction for this driver, if any. */
  notice: string | null;
  /** The posted limit in force, and why (e.g. the fog-season order). */
  limit: { kmh: number; label: string | null };
  /** Distant signal: the nearest danger or hold ahead beyond the current block, if any. */
  ahead: AheadNote | null;
  /** Stopped in fog or in a warned zone for 10 s or more: what to do now, before anything else. */
  stopped: StopAdvice | null;
  /** Age of the newest evidence behind this signal, ms. */
  dataAgeMs: number | null;
  simulatedFleet: boolean;
  /** The cab should ask the driver, by voice, how far they can see (a grey block in fog watch). */
  askVisibility: boolean;
  /** The village, school, market or bend this vehicle is in or within 500 m of, with both limits. */
  zone: { kind: SpeedZone["kind"]; name: string; distanceM: number; kmh: number; carKmh: number; heavyKmh: number; source: "osm" | "example" | null } | null;
  /** After dark (18:00–06:00 India time) on a road with no street lights. */
  nightUnlit: boolean;
  /** Why: a person or the agents reported this km unlit, or it is a rural road at night (no lights assumed). */
  nightUnlitWhy?: "reported" | "assumed";
}

/** A control-room decision proposed by the rules and taken by a person (human in the loop). */
export interface Proposal {
  id: string;
  kind: "convoy" | "broadcast" | "fogwatch" | "extend" | "patrol";
  /** For extensions: the public alert to extend. */
  broadcastId?: string;
  /** For extensions: the deadline this proposal is about (one question per deadline). */
  forExpires?: number;
  dir: Dir;
  /** For broadcasts: the alert zone this proposal is about. */
  zone?: AlertZone;
  /** Where the convoy forms (a toll plaza upstream of the hold). */
  atKm: number;
  place: string;
  text: string;
  /** Fog-risk briefings: the observations behind the proposal, and who wrote the text. */
  evidence?: string[];
  /** For public alerts: the SOP checklist the officer confirmed, and who approved (an officer ID, if given). */
  sop?: { id: string; checks: string[]; officer?: string };
  writtenBy?: "rules" | "model";
  status: "open" | "approved" | "rejected";
  createdAt: number;
  decidedAt?: number;
}

/** A public alert issued after a person approved it: CAP 1.2 XML for SACHET / cell broadcast, and SMS. */
export interface Broadcast {
  /** Stable id: the link people forward keeps working across revisions. */
  id: string;
  zoneKey: string;
  zone: AlertZone;
  /** 1 for the first alert; each change of extent or an approved extension adds one. */
  revision: number;
  /** CAP identifier of the current revision (a CAP update needs a new identifier). */
  capId: string;
  updatedAt: number;
  /** What changed, oldest first. The deadline moves only on an approved extension. */
  history: { at: number; revision: number; what: string }[];
  /** Set when a person ended the alert before its deadline. */
  withdrawnAt?: number;
  text: string;
  sms: string;
  /** Set once the alert has been handed to a real channel (a gateway message id). */
  delivered?: { via: string; ref: string } | null;
  xml: string;
  sentAt: number;
  expires: number;
}

/** A message from the control room to drivers in one direction, upstream of a point. */
export interface Notice {
  dir: Dir;
  beforeKm: number;
  hi: string;
  en: string;
  pa?: string;
  bn?: string;
  until: number;
}

export interface Ack {
  vehicleId: string;
  blockId: string;
  at: number;
}

let idSeq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++idSeq).toString(36)}`;

/**
 * One isolated world: a corridor, its readings, vehicles and signals. Each judge-mode visitor gets
 * their own world, so nobody's demo disturbs anybody else's.
 */
/** One driver's answer at the end of a trip: real-use evidence, never mixed with the simulated fleet. */
export interface TripFeedback {
  at: number;
  mode: "gps" | "demo";
  kind: VehicleKind;
  useful: boolean;
  issue: FeedbackIssue | null;
  warnings: number;
  withinPct: number | null;
  minutes: number;
}
export const FEEDBACK_ISSUES = ["too_many", "wrong_place", "could_not_hear", "too_late"] as const;
export type FeedbackIssue = (typeof FEEDBACK_ISSUES)[number];

interface TrackPoint { t: number; km: number; dir: Dir }
/** A phone's report counts as its own only after it has driven this much of the road. */
export const PRESENCE_MIN_MS = 60_000;
export const PRESENCE_MIN_KM = 0.3;
/** Two phones that stay this close for this long are in the same vehicle: one sender, not two. */
const SAME_CAR_KM = 0.05;
const SAME_CAR_MS = 60_000;

export interface WorldState {
  v: 1;
  corridorId: string;
  savedAt: number;
  fogWatchActive: boolean;
  readings: Reading[];
  proposals: Proposal[];
  broadcasts: Broadcast[];
  notices: Notice[];
  acks: Ack[];
  audit: AuditEntry[];
  snapshot: SignalSnapshot;
  feedback?: TripFeedback[];
  posts?: RoadsidePost[];
}

export class World {
  readonly corridor: Corridor;
  readings: Reading[] = [];
  positions = new Map<string, VehiclePosition>();
  /** Per vehicle: seconds tracked, seconds within the advised max, and the km driven (for safe-driving rewards). */
  driveRecord = new Map<string, { sec: number; within: number; kmFirst: number; kmLast: number; lastAt: number; kind: VehicleKind }>();
  /** When each vehicle came to a stop (speed under 3 km/h). */
  stoppedSince = new Map<string, number>();

  /** Still for PARKED_MS and within 30 m of where it stopped: parked by the road, not in traffic. */
  isParked(vehicleId: string, now = this.clock()): boolean {
    const since = this.stoppedSince.get(vehicleId);
    if (since == null || now - since < PARKED_MS) return false;
    const tr = (this.tracks.get(vehicleId) ?? []).filter((p) => p.t >= since);
    return tr.length < 2 || Math.max(...tr.map((p) => p.km)) - Math.min(...tr.map((p) => p.km)) <= 0.03;
  }
  motion = new Map<string, MotionSample[]>();
  snapshot: SignalSnapshot;
  audit: AuditEntry[] = [];
  acks: Ack[] = [];
  proposals: Proposal[] = [];
  broadcasts: Broadcast[] = [];
  notices: Notice[] = [];
  feedback: TripFeedback[] = [];
  fogWatchActive = true;
  /**
   * Weather on stretches of the road (all seasons): from the rules, or from the Setu Crew after the
   * guard checked that each one only lowers speeds. Each expires on its own.
   */
  conditions: BlockCondition[] = [];
  /** A demo season set from the control room (labelled demo everywhere), or null for live weather. */
  demoSeason: string | null = null;
  /** The Setu Crew's last run, with its step-by-step trace, for the control room. */
  lastCrew: import("./crew.js").CrewRun | null = null;
  /** Free-text notes from roadside posts, patrol and drivers, for the Conditions agent to read. */
  roadNotes: { at: number; km: number; dir: Dir; text: string; from: string }[] = [];
  /** Setu Crew runs on its own (live weather every few minutes, and after new road reports). */
  autoCrew = false;
  lastAutoCrew = 0;
  /**
   * Roadside posts: fixed reporters the road authority registers once (a petrol pump, a dhaba, a
   * school, a panchayat office) with their km and phone number. On a quiet rural road they are the
   * reporters who are always there; they text from any basic phone. Each counts as one medium-trust
   * sender at a known place, so two posts, or a post and a driver, confirm each other.
   */
  posts: RoadsidePost[] = [];
  /** Schools along the road: the dawn fog notice goes to each principal and van driver. */
  schools: SchoolContact[] = [];
  /** Each school van's last 7 days of driving (opt-in by the school), for the principal's weekly report. */
  vanStats = new Map<string, VanStats>();
  /** Which school each van phone drives for. */
  vanSchool = new Map<string, string>();
  private vanMsgKey = new Map<string, string>();
  outbox: OutboundSms[] = [];
  /** Sends a text in a pilot (set by the server from SMS_OUTBOUND_URL); without it texts are only logged. */
  sendSms: ((phone: string, text: string) => Promise<boolean>) | null = null;
  private confirmedIds = new Set<string>();
  /** Camera frames the phone refused (night, glare): no reading, but the fusion should know the camera is blind. */
  cameraRefusals: { at: number; flag: "night" | "glare"; km: number; dir: Dir }[] = [];
  langByVehicle = new Map<string, Lang>();
  /** When and where each driver was last asked how far they can see, and when they last answered. */
  private visAsk = new Map<string, { km: number; at: number }>();
  private visAnswer = new Map<string, number>();
  /** Each vehicle's recent track (a point every few seconds, last 5 min): proof it is really on the road. */
  private tracks = new Map<string, TrackPoint[]>();
  /** Recent speeds per vehicle (30 s) and hard slow-downs to a crawl: the braking ripple. */
  private recentSpeeds = new Map<string, { t: number; v: number }[]>();
  private slowEvents: SlowEvent[] = [];
  /** Unseen slow or stopped vehicles worked out from the braking ripple, newest recompute. */
  inferred: InferredObstacle[] = [];
  /** When a braking-ripple obstacle was last seen stopped, by direction and km (hysteresis). */
  private stoppedSeen = new Map<string, number>();
  /** Over-limit time per block over the last hour, for the authority's hotspot view. */
  speedLog = new SpeedLog();
  lastTouched = Date.now();
  private listeners = new Set<() => void>();
  /** Bumped on every change, so the server serialises each state once, not once per socket. */
  version = 0;
  private pendingRecompute: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly id: string, corridorId: string, readonly clock: () => number = Date.now) {
    const c = CORRIDORS[corridorId];
    if (!c) throw new Error(`Unknown corridor ${corridorId}`);
    this.corridor = c;
    this.snapshot = computeSignals(c, [], clock(), undefined, { fogWatchActive: this.fogWatchActive });
    this.log("system", `World ${id} started on ${c.name}`);
  }

  /**
   * Phones post positions every 2 s. Recomputing all signals on each post is O(phones) per post,
   * so posts only mark the world dirty and one recompute runs within 150 ms for all of them.
   * Reports, approvals and resets still recompute at once.
   */
  scheduleRecompute(delayMs = 150) {
    if (this.pendingRecompute) return;
    this.pendingRecompute = setTimeout(() => {
      this.pendingRecompute = null;
      this.recompute();
    }, delayMs);
  }

  private notify() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  log(kind: AuditEntry["kind"], text: string) {
    this.audit.push({ at: this.clock(), kind, text });
    if (this.audit.length > 300) this.audit.splice(0, this.audit.length - 300);
  }

  addReading(input: { kind: Reading["kind"]; source: Source; senderId: string; km: number; dir: Dir; visM?: number; at?: number }): Reading {
    const r: Reading = { ...input, id: newId("r"), trust: TRUST_BY_SOURCE[input.source], at: input.at ?? this.clock() };
    this.readings.push(r);
    this.confirmPostReports(r);
    const what = r.kind === "visibility" ? `visibility ~${r.visM} m` : r.kind;
    this.log("report", `${r.source} (${r.trust} trust) · ${what} · km ${r.km.toFixed(1)} ${r.dir === "up" ? "→" : "←"}`);
    this.recompute();
    return r;
  }

  updateVehicle(p: Omit<VehiclePosition, "at"> & { at?: number; samples?: MotionSample[]; lang?: Lang }) {
    const at = p.at ?? this.clock();
    const pos: VehiclePosition = { vehicleId: p.vehicleId, kind: p.kind, km: p.km, dir: p.dir, speedKmh: p.speedKmh, at, simulated: p.simulated };
    const prevAt = this.positions.get(p.vehicleId)?.at;
    this.positions.set(p.vehicleId, pos);
    // Safe-driving record, kept by the server (the phone cannot claim it): seconds at or under the advised max + 5.
    {
      const c = this.driveRecord.get(p.vehicleId);
      const adv = this.speedAdvice(this.signalAt(p.km, p.dir), p.km, p.kind, at).kmh;
      const dt = c ? Math.min(10, Math.max(0, (at - c.lastAt) / 1000)) : 0;
      const n = c ?? { sec: 0, within: 0, kmFirst: p.km, kmLast: p.km, lastAt: at, kind: p.kind };
      n.sec += dt;
      if (p.speedKmh <= adv + 5) n.within += dt;
      n.kmLast = p.km;
      n.lastAt = at;
      this.driveRecord.set(p.vehicleId, n);
      if (this.driveRecord.size > 2000) this.driveRecord.delete(this.driveRecord.keys().next().value!);
    }
    const tr = this.tracks.get(p.vehicleId) ?? [];
    if (!tr.length || at - tr[tr.length - 1].t >= 4000) {
      tr.push({ t: at, km: p.km, dir: p.dir });
      while (tr.length && at - tr[0].t > 5 * 60_000) tr.shift();
      this.tracks.set(p.vehicleId, tr);
    }
    // Braking ripple: a hard drop to a crawl where no zone, toll plaza or advice explains it.
    const rs = (this.recentSpeeds.get(p.vehicleId) ?? []).filter((x) => at - x.t <= 30_000);
    const peak = Math.max(0, ...rs.map((x) => x.v));
    rs.push({ t: at, v: p.speedKmh });
    this.recentSpeeds.set(p.vehicleId, rs);
    if (isHeldUp(peak, p.speedKmh) && p.speedKmh >= 3 && !inStopZone(this.corridor, p.km)) {
      const zn = zoneNear(this.corridor, p.km, p.dir, p.kind, at);
      const adv = this.signalAt(p.km, p.dir)?.maxKmh?.[p.kind];
      const explained = (zn && zn.distanceM <= 300 && zn.kmh <= p.speedKmh + 10) || (adv != null && adv <= p.speedKmh + 10);
      const last = this.slowEvents.find((e) => e.vehicleId === p.vehicleId && at - e.at < 60_000);
      if (!explained && !last) this.slowEvents.push({ vehicleId: p.vehicleId, km: p.km, dir: p.dir, at, fromKmh: peak, toKmh: p.speedKmh });
    }
    if (this.slowEvents.length > 500) this.slowEvents = this.slowEvents.filter((e) => at - e.at <= 4 * 60_000);
    const lim = limitHere(this.corridor, this.signalAt(p.km, p.dir), p.km, p.kind, at);
    this.speedLog.add(this.corridor, p.vehicleId, p.km, p.dir, p.speedKmh, lim, at, p.kind);
    if (p.kind === "school_van" && !p.simulated) this.addVanTime(p.vehicleId, p.speedKmh, lim.kmh, prevAt == null ? 0 : Math.min(10, (at - prevAt) / 1000), at);
    // A stop starts under 3 km/h; creeping in a stop-and-go queue (under 15 km/h) does not end it.
    if (p.speedKmh < 3) { if (!this.stoppedSince.has(p.vehicleId)) this.stoppedSince.set(p.vehicleId, at); }
    else if (p.speedKmh >= 15) this.stoppedSince.delete(p.vehicleId);
    if (p.lang) this.langByVehicle.set(p.vehicleId, p.lang);
    if (p.samples?.length) {
      const hist = [...(this.motion.get(p.vehicleId) ?? []), ...p.samples].filter((s) => s.t >= at - 10_000);
      this.motion.set(p.vehicleId, hist);
      if (!p.simulated) this.noteBumps(p.vehicleId, p.km, p.dir, p.samples, at);
      const stop = detectSuddenStop(this.corridor, p.km, hist, p.kind);
      const alreadyFlared = this.readings.some((r) => r.source === "auto_flare" && r.senderId === p.vehicleId && at - r.at < 5 * 60_000);
      if (stop && !alreadyFlared) {
        this.log("report", `Auto-flare: ${p.vehicleId} stopped suddenly (${Math.round(stop.fromKmh)} → 0 km/h, ${stop.peakG.toFixed(1)} g)`);
        this.addReading({ kind: "stopped", source: "auto_flare", senderId: this.senderFor(p.vehicleId, p.km).senderId, km: p.km, dir: p.dir });
      }
    }
  }

  /** Recomputes all signals and notifies listeners if anything changed. */
  recompute() {
    if (this.pendingRecompute) { clearTimeout(this.pendingRecompute); this.pendingRecompute = null; }
    const now = this.clock();
    for (const [id, p] of this.positions) if (now - p.at > 2 * 60_000) { this.positions.delete(id); this.tracks.delete(id); }
    this.readings = this.readings.filter((r) => now - r.at <= 30 * 60_000);
    // A phone that has stood still for PARKED_MS (a dhaba, a village shop, a house by the road) is
    // parked, not queued: it must not turn its block into a "slowdown". A queue creeps and restarts.
    const probes = probeReadings(this.corridor, [...this.positions.values()].filter((p) => !this.isParked(p.vehicleId, now)), now);
    const before = new Map(this.snapshot.signals.map((s) => [s.blockId, s.state]));
    this.conditions = this.conditions.filter((x) => x.until > now);
    this.snapshot = computeSignals(this.corridor, [...this.readings, ...probes], now, this.snapshot, {
      fogWatchActive: this.fogWatchActive,
      conditions: [...this.conditions, ...this.sensorConditions(now)],
      staged: true,
    });
    this.applyInferred(now);
    for (const s of this.snapshot.signals) {
      const was = before.get(s.blockId);
      if (was && was !== s.state && (s.state === "danger" || was === "danger" || s.state === "hold"))
        this.log("signal", `${s.state.toUpperCase()} km ${s.kmStart}–${s.kmEnd} ${s.dir === "up" ? "→" : "←"} · ${s.reason}`);
    }
    this.proposeConvoys(now);
    this.proposeBroadcasts(now);
    this.followBroadcasts(now);
    // lastTouched is not refreshed here: the simulated fleet recomputes all the time, and a sandbox
    // must still expire once no person is using it (see the idle sweep in server.ts).
    this.notify();
  }

  /**
   * An unseen slow vehicle found from the braking ripple lowers its own block to "slow" (never
   * raises anything). Skipped when a phone in that vehicle already reports it: then the ordinary
   * virtual tail-light covers it.
   */
  private applyInferred(now: number) {
    const pos = [...this.positions.values()];
    const found = inferUnseenObstacles(pos, this.slowEvents, now).filter(
      (o) => !pos.some((p) => p.dir === o.dir && Math.abs(p.speedKmh - o.speedKmh) <= 8 && distanceAheadM(o.dir, o.km, p.km) >= -0.05 * 1000 && distanceAheadM(o.dir, o.km, p.km) <= 150 && !this.slowEvents.some((e) => e.vehicleId === p.vehicleId)),
    );
    // Hysteresis: a vehicle seen stopped stays "stopped" for 20 s unless the queue clearly moves again
    // (over 25 km/h). A crawl-stop-crawl queue would otherwise flip the cab between two warnings.
    for (const o of found) {
      if (!o.moving) { this.stoppedSeen.set(`${o.dir}:${Math.round(o.km)}`, now); continue; }
      const seen = [...this.stoppedSeen].some(([k, t]) => now - t < 20_000 && k.startsWith(o.dir + ":") && Math.abs(Number(k.split(":")[1]) - o.km) <= 1.5);
      if (seen && o.speedKmh <= 25) Object.assign(o, { moving: false, speedKmh: 0, label: "Stopped vehicle (0 km/h) · traffic stopped behind it" });
    }
    for (const [k, t] of this.stoppedSeen) if (now - t > 60_000) this.stoppedSeen.delete(k);
    for (const o of found)
      if (!this.inferred.some((x) => x.dir === o.dir && Math.abs(x.km - o.km) < 1 && x.moving === o.moving))
        this.log("report", `Braking ripple: ${o.n} vehicles held up · ${o.label} · km ${o.km.toFixed(1)} ${o.dir === "up" ? "→" : "←"}`);
    this.inferred = found;
    for (const o of found) {
      const s = this.snapshot.signals.find((x) => x.dir === o.dir && o.km >= x.kmStart && o.km < x.kmEnd);
      if (!s || (s.state !== "clear" && s.state !== "nodata")) continue;
      const cap = (k: VehicleKind) => Math.min(s.maxKmh?.[k] ?? this.corridor.postedKmh[k], o.moving ? 40 : 30);
      s.state = "slow";
      s.reason = o.label;
      s.hazardKm = o.km;
      s.maxKmh = Object.fromEntries((Object.keys(this.corridor.postedKmh) as VehicleKind[]).map((k) => [k, cap(k)])) as Record<VehicleKind, number | null>;
      s.evidence = [...(s.evidence ?? []), `${o.n} vehicles braked hard to ~${o.speedKmh} km/h`];
    }
  }

  /**
   * Under 50 m there is no safe speed number. The rules propose a convoy at the nearest toll
   * plaza upstream (as UP police do on expressways in dense fog); a person in the control room
   * approves or rejects it. Nothing reaches drivers until it is approved.
   */
  private proposeConvoys(now: number) {
    const c = this.corridor;
    for (const s of this.snapshot.signals) {
      if (s.state !== "hold") continue;
      const entry = s.dir === "up" ? s.kmStart : s.kmEnd;
      const zones = c.stopZonesKm
        .map((km, i) => ({ km, name: c.stopZoneNames?.[i] ?? `toll plaza at km ${km}` }))
        .filter((z) => distanceAheadM(s.dir, z.km, entry) >= -1000 && distanceAheadM(s.dir, z.km, entry) <= 30_000)
        .sort((a, b) => distanceAheadM(s.dir, a.km, entry) - distanceAheadM(s.dir, b.km, entry));
      const z = zones[0];
      if (!z) continue;
      const exists = this.proposals.some((p) => p.dir === s.dir && p.atKm === z.km && (p.status === "open" || now - (p.decidedAt ?? p.createdAt) < 60 * 60_000));
      if (exists) continue;
      const p: Proposal = {
        id: newId("p"),
        kind: "convoy",
        dir: s.dir,
        atKm: z.km,
        place: z.name,
        text: `Start a convoy at the ${z.name} (km ${z.km}) towards ${c.dirNames?.[s.dir] ?? s.dir}: visibility under 50 m at km ${s.kmStart}–${s.kmEnd}.`,
        status: "open",
        createdAt: now,
      };
      this.proposals.push(p);
      this.log("policy", `Proposed: ${p.text} Waiting for a person to approve.`);
    }
  }

  /**
   * Every confirmed red zone gets a proposed public alert: a cell broadcast reaches every phone
   * near the zone, including basic phones, locked screens and drivers without RoadSetu.
   * A person approves it first, as an official alert must be.
   */
  private proposeBroadcasts(now: number) {
    const c = this.corridor;
    for (const z of alertZones(this.snapshot.signals)) {
      if (z.state !== "danger") continue;
      if (this.proposals.some((p) => p.kind === "broadcast" && p.zone?.key === z.key)) continue;
      const toward = c.dirNames?.[z.dir] ?? z.dir;
      const p: Proposal = {
        id: newId("p"),
        kind: "broadcast",
        dir: z.dir,
        atKm: z.kmFrom,
        place: `km ${z.kmFrom}–${z.kmTo}`,
        zone: z,
        text: `Send a public alert (cell broadcast and SMS, CAP 1.2) to every phone near km ${z.kmFrom}–${z.kmTo} towards ${toward}, including phones without RoadSetu.`,
        status: "open",
        createdAt: now,
      };
      this.proposals.push(p);
      this.log("policy", `Proposed: ${p.text}`);
    }
  }

  /** The CAP XML of an alert's current revision; `web` is the forwardable link when the host is known. */
  capFor(b: Broadcast, web?: string): string {
    const sender = "control-room@roadsetu.example";
    const prev = b.history.length > 1 ? b.history[b.history.length - 2] : null;
    return capXml(this.corridor, b.zone, {
      identifier: b.capId,
      sender,
      sent: b.updatedAt,
      expires: b.expires,
      status: "Exercise",
      msgType: b.withdrawnAt ? "Cancel" : b.revision > 1 ? "Update" : "Alert",
      references: prev ? capReference(sender, b.revision === 2 ? b.id : `${b.id}-r${b.revision - 1}`, prev.at) : undefined,
      web,
    });
  }

  private revise(b: Broadcast, now: number, what: string) {
    b.revision++;
    b.capId = `${b.id}-r${b.revision}`;
    b.updatedAt = now;
    b.sms = alertSms(this.corridor, b.zone);
    b.history.push({ at: now, revision: b.revision, what });
    b.xml = this.capFor(b);
    this.log("policy", `Public alert ${b.id} revision ${b.revision}: ${what}`);
  }

  /**
   * Keeps issued alerts honest while they are live. If the red zone grows or shrinks, the alert is
   * revised (CAP Update) and keeps its deadline. Near the deadline, if the road is still red, a
   * person is asked whether to extend it; nothing extends on its own. After the deadline the alert
   * is expired for good, and its page shows the road as it is now.
   */
  private followBroadcasts(now: number) {
    const zones = alertZones(this.snapshot.signals);
    for (const b of this.broadcasts) {
      if (alertStatus(b.expires, now) === "expired") continue;
      const z = zones.find((x) => x.key === b.zoneKey);
      if (!z) continue;
      if (z.kmFrom !== b.zone.kmFrom || z.kmTo !== b.zone.kmTo || z.maxKmh !== b.zone.maxKmh) {
        const was = `km ${b.zone.kmFrom}–${b.zone.kmTo}`;
        const wasKmh = b.zone.maxKmh;
        const moved = z.kmFrom !== b.zone.kmFrom || z.kmTo !== b.zone.kmTo;
        b.zone = { ...z };
        const what = moved ? `Red zone changed from ${was} to km ${z.kmFrom}–${z.kmTo}` : `Speed near the stopped vehicle changed from ${wasKmh ?? "none"} to ${z.maxKmh ?? "none"} km/h`;
        this.revise(b, now, `${what}; deadline unchanged`);
      }
      if (b.expires - now <= EXTEND_ASK_MS && !this.proposals.some((p) => p.kind === "extend" && p.broadcastId === b.id && p.forExpires === b.expires)) {
        const evidence = this.snapshot.signals
          .filter((s) => s.dir === b.zone.dir && s.kmStart >= b.zone.kmFrom && s.kmEnd <= b.zone.kmTo && s.dataAt)
          .reduce((a, s) => Math.max(a, s.dataAt ?? 0), 0);
        const toward = this.corridor.dirNames?.[b.zone.dir] ?? b.zone.dir;
        const p: Proposal = {
          id: newId("p"),
          kind: "extend",
          dir: b.zone.dir,
          atKm: b.zone.kmFrom,
          place: `km ${b.zone.kmFrom}–${b.zone.kmTo}`,
          broadcastId: b.id,
          forExpires: b.expires,
          text: `The public alert for km ${b.zone.kmFrom}–${b.zone.kmTo} towards ${toward} expires at ${capTime(b.expires).slice(11, 16)} and the road is still red${evidence ? ` (latest evidence ${Math.max(0, Math.round((now - evidence) / 60_000))} min old)` : ""}. Extend it by ${ALERT_LIFE_MS / 60_000} min?`,
          status: "open",
          createdAt: now,
        };
        this.proposals.push(p);
        this.log("policy", `Proposed: ${p.text}`);
      }
    }
    // An extension question is moot once its alert has expired.
    for (const p of this.proposals)
      if (p.kind === "extend" && p.status === "open" && p.forExpires != null && now >= p.forExpires) {
        p.status = "rejected";
        p.decidedAt = now;
        this.log("policy", `Expired unanswered: ${p.text}`);
      }
  }

  /** A person ends an active alert now (for example, toll staff reported the road clear). */
  withdraw(id: string, reason: string): Broadcast | null {
    const now = this.clock();
    const b = this.broadcasts.find((x) => x.id === id);
    if (!b || alertStatus(b.expires, now) === "expired") return null;
    b.withdrawnAt = now;
    b.expires = now;
    this.revise(b, now, `Withdrawn by the control room: ${reason.slice(0, 80)}`);
    for (const p of this.proposals)
      if (p.kind === "extend" && p.status === "open" && p.broadcastId === b.id) Object.assign(p, { status: "rejected", decidedAt: now });
    this.notify();
    return b;
  }

  /** One alert, for its forwardable page: the alert itself and the same stretch right now. */
  alertView(id: string) {
    const b = this.broadcasts.find((x) => x.id === id);
    if (!b) return null;
    const now = this.clock();
    const { xml: _x, ...alert } = b;
    const live = this.snapshot.signals
      .filter((s) => s.dir === b.zone.dir && s.kmEnd > b.zone.kmFrom - 2 && s.kmStart < b.zone.kmTo + 2)
      .sort((a, c) => (b.zone.dir === "up" ? a.kmStart - c.kmStart : c.kmStart - a.kmStart))
      .map((s) => ({ kmFrom: s.kmStart, kmTo: s.kmEnd, state: s.state, maxKmh: s.maxKmh, reason: s.reason, dataAt: s.dataAt }));
    return {
      world: this.id,
      corridor: { id: this.corridor.id, name: this.corridor.name, shortName: this.corridor.shortName, dirNames: this.corridor.dirNames },
      status: alertStatus(b.expires, now),
      alert,
      live,
      serverTime: now,
    };
  }

  /** Fog-risk briefing from airport weather (rules and the forecaster decide; the model may word it). One open at a time. */
  proposeFogWatch(text: string, evidence: string[], writtenBy: "rules" | "model"): Proposal | null {
    if (this.fogWatchActive) return null;
    const now = this.clock();
    if (this.proposals.some((p) => p.kind === "fogwatch" && (p.status === "open" || now - (p.decidedAt ?? p.createdAt) < 3 * 3600_000))) return null;
    const p: Proposal = { id: newId("p"), kind: "fogwatch", dir: "up", atKm: this.corridor.kmStart, place: "whole corridor", text, evidence, writtenBy, status: "open", createdAt: now };
    this.proposals.push(p);
    this.log("policy", `Proposed: turn fog watch on. ${evidence.join("; ")}. Waiting for a person to approve.`);
    this.notify();
    return p;
  }

  /**
   * The Setu agent suggests sending a patrol to one place, with its reasons. Approving it only records
   * the dispatch in the audit log: the agent cannot move a signal or reach the public.
   */
  proposePatrol(km: number, dir: Dir, reason: string, evidence: string[], writtenBy: "rules" | "model" = "model", by = "Setu agent", ask?: string): Proposal | null {
    if (!(km >= this.corridor.kmStart && km <= this.corridor.kmEnd)) return null;
    const now = this.clock();
    if (ask ? this.proposals.some((p) => p.status === "open" && p.text.startsWith(ask)) : this.proposals.some((p) => p.kind === "patrol" && p.status === "open" && Math.abs(p.atKm - km) < 1 && p.dir === dir && !p.text.startsWith("Text school"))) return null;
    const p: Proposal = {
      id: newId("p"),
      kind: "patrol",
      dir,
      atKm: Math.round(km * 10) / 10,
      place: `km ${km.toFixed(1)}`,
      text: `${ask ?? `Send a patrol to km ${km.toFixed(1)} towards ${this.corridor.dirNames?.[dir] ?? dir}?`} ${reason}`.slice(0, 400),
      evidence: evidence.slice(0, 5),
      writtenBy,
      status: "open",
      createdAt: now,
    };
    this.proposals.push(p);
    this.log("policy", `${by} proposed ${ask ? `"${ask}"` : `a patrol at km ${p.atKm}`}. Waiting for a person to approve.`);
    this.notify();
    return p;
  }

  decide(id: string, approve: boolean, sop?: { checks: string[]; officer?: string }): Proposal | null {
    const p = this.proposals.find((x) => x.id === id && x.status === "open");
    if (!p) return null;
    const now = this.clock();
    p.status = approve ? "approved" : "rejected";
    p.decidedAt = now;
    if (approve && sop) p.sop = { id: ALERT_SOP.id, checks: sop.checks.filter((c) => c in ALERT_SOP.checks), officer: sop.officer?.slice(0, 40) || undefined };
    const under = p.sop ? ` (under ${p.sop.id}${p.sop.officer ? ` by ${p.sop.officer}` : ""}; confirmed: ${p.sop.checks.map((c) => ALERT_SOP.checks[c as keyof typeof ALERT_SOP.checks]).join("; ")})` : "";
    this.log("policy", `${approve ? "APPROVED" : "Rejected"} by the control room: ${p.text}${under}`);
    if (approve && p.kind === "broadcast" && p.zone) {
      const z = p.zone;
      const id = `roadsetu-${this.id}-${newId("cap")}`;
      const b: Broadcast = {
        id,
        zoneKey: z.key,
        zone: { ...z },
        revision: 1,
        capId: id,
        updatedAt: now,
        history: [{ at: now, revision: 1, what: `Issued for km ${z.kmFrom}–${z.kmTo}, valid for ${ALERT_LIFE_MS / 60_000} min` }],
        text: p.text,
        sms: alertSms(this.corridor, z),
        xml: "",
        sentAt: now,
        expires: now + ALERT_LIFE_MS,
      };
      b.xml = this.capFor(b);
      this.broadcasts.push(b);
      this.log("policy", `Public alert ${b.id} issued (exercise): CAP 1.2 ready for SACHET cell broadcast; SMS “${b.sms}”`);
    }
    if (approve && p.kind === "extend") {
      const b = this.broadcasts.find((x) => x.id === p.broadcastId);
      if (b && alertStatus(b.expires, now) === "active") {
        b.expires += ALERT_LIFE_MS;
        this.revise(b, now, `Extended by the control room to ${capTime(b.expires).slice(11, 16)}: the road was still red`);
      }
    }
    if (approve && p.kind === "fogwatch") this.setFogWatch(true);
    // A patrol approved: drivers approaching that km hear it, so a stopped or struggling driver knows help is coming.
    // A school notice the Crew proposed: approving it texts the principals and van drivers, nothing else.
    const schoolAsk = p.kind === "patrol" && p.text.startsWith("Text school");
    if (approve && schoolAsk) this.notifySchools(p.text.replace(/^Text school[^?]*\?\s*/, ""), true);
    if (approve && p.kind === "patrol" && !schoolAsk)
      this.notices.push({
        dir: p.dir,
        beforeKm: p.atKm,
        hi: `कंट्रोल रूम: पेट्रोल गाड़ी km ${p.atKm} की ओर आ रही है। रास्ता दें।`,
        en: `Control room: a patrol is on its way to km ${p.atKm}. Give way.`,
        pa: `ਕੰਟਰੋਲ ਰੂਮ: ਪੈਟਰੋਲ ਗੱਡੀ km ${p.atKm} ਵੱਲ ਆ ਰਹੀ ਹੈ। ਰਾਹ ਦਿਓ।`,
        bn: `কন্ট্রোল রুম: প্যাট্রোল গাড়ি km ${p.atKm}-এর দিকে আসছে। পথ ছেড়ে দিন।`,
        until: now + 45 * 60_000,
      });
    if (approve && p.kind === "convoy")
      this.notices.push({
        dir: p.dir,
        beforeKm: p.atKm,
        hi: `कंट्रोल रूम: ${p.place === "Agra toll plaza" ? "आगरा टोल" : p.place === "Mathura toll plaza" ? "मथुरा टोल" : "टोल"} पर कॉन्वॉय। पेट्रोल गाड़ी के पीछे चलें।`,
        en: `Control room: convoy at the ${p.place}. Follow the patrol vehicle.`,
        pa: `ਕੰਟਰੋਲ ਰੂਮ: ${p.place} 'ਤੇ ਕਾਨਵਾਏ। ਪੈਟਰੋਲ ਗੱਡੀ ਦੇ ਪਿੱਛੇ ਚੱਲੋ।`,
        bn: `কন্ট্রোল রুম: ${p.place}-এ কনভয়। প্যাট্রোল গাড়ির পিছনে চলুন।`,
        until: now + 2 * 3600_000,
      });
    this.notify();
    return p;
  }

  /**
   * Live compliance: of the vehicles in yellow or red blocks right now, how many are at or under
   * the advised maximum (5 km/h tolerance). This is the number a road authority would track.
   */
  compliance() {
    let inScope = 0;
    let within = 0;
    for (const p of this.positions.values()) {
      const s = this.signalAt(p.km, p.dir);
      const max = s && (s.state === "slow" || s.state === "danger") ? s.maxKmh?.[p.kind] : null;
      if (max == null || p.speedKmh < 3) continue;
      inScope++;
      if (p.speedKmh <= max + 5) within++;
    }
    return { inScope, within };
  }

  /** Where vehicles broke the limit that applied to them in the last hour, and the top places to act on. */
  hotspots() {
    const cells = this.speedLog.summary(this.corridor, this.clock());
    return { windowMin: Math.round(this.speedLog.windowMs / 60_000), cells, top: topHotspots(cells) };
  }

  signalAt(km: number, dir: Dir): BlockSignal | null {
    const i = blockIndexAt(this.corridor, km);
    return this.snapshot.signals.find((s) => s.dir === dir && s.index === i) ?? null;
  }

  /** Open a visibility question for this driver when due; it stays open for ASK_OPEN_MS. */
  private askVisibility(me: VehiclePosition, signal: BlockSignal | null, now: number): boolean {
    const last = this.visAsk.get(me.vehicleId) ?? null;
    const answered = this.visAnswer.get(me.vehicleId) ?? null;
    if (last && now - last.at < ASK_OPEN_MS) return answered == null || answered < last.at;
    const due = askVisibilityDue({ fogWatch: this.fogWatchActive, blockState: signal?.state ?? null, speedKmh: me.speedKmh, km: me.km, now, lastAsk: last, lastAnswerAt: answered });
    if (due) {
      this.visAsk.set(me.vehicleId, { km: me.km, at: now });
      if (!me.simulated) this.log("voice", `Asked ${me.vehicleId} at km ${me.km.toFixed(1)} how far they can see`);
    }
    return due;
  }

  /**
   * A driver says how far they can see. It becomes a medium-trust visibility reading at the
   * driver's position: a second driver who agrees confirms it. At most one per driver per 2 min.
   */
  /**
   * Who a phone's medium-trust report counts as, so one person cannot confirm a hazard alone:
   * - a phone that has not yet driven PRESENCE_MIN_MS and PRESENCE_MIN_KM of this road, or that is
   *   more than 2 km from where it reports, counts as an anonymous citizen on its network (`net`);
   * - two phones moving together (within 50 m for a minute) are one vehicle, so one sender.
   * Network grouping alone would be wrong on the road: mobile carriers put many drivers behind one address.
   */
  senderFor(vehicleId: string, km: number, net?: string): { senderId: string; why: "driven" | "same-vehicle" | "not-yet-driven" } {
    const now = this.clock();
    const tr = this.tracks.get(vehicleId) ?? [];
    const last = tr[tr.length - 1];
    const span = tr.length > 1 ? last.t - tr[0].t : 0;
    const moved = tr.reduce((m, p, i) => (i ? m + Math.abs(p.km - tr[i - 1].km) : 0), 0);
    if (!last || span < PRESENCE_MIN_MS || moved < PRESENCE_MIN_KM || now - last.t > 60_000 || Math.abs(last.km - km) > 2) {
      return { senderId: net ?? `unverified:${vehicleId}`, why: "not-yet-driven" };
    }
    for (const [other, ot] of this.tracks) {
      if (other === vehicleId || other > vehicleId || !ot.length) continue;
      const pairs = tr.map((p) => [p, ot.find((q) => Math.abs(q.t - p.t) <= 5000)] as const).filter(([, q]) => q && now - q.t <= SAME_CAR_MS * 2);
      if (pairs.length >= 3 && pairs[pairs.length - 1][0].t - pairs[0][0].t >= SAME_CAR_MS && pairs.every(([p, q]) => q!.dir === p.dir && Math.abs(q!.km - p.km) <= SAME_CAR_KM)) {
        return { senderId: other, why: "same-vehicle" };
      }
    }
    return { senderId: vehicleId, why: "driven" };
  }

  reportVisibility(vehicleId: string, visM: number, net?: string, source: "driver_voice" | "phone_camera" = "driver_voice", atKm?: number): Reading | null {
    const live = this.positions.get(vehicleId);
    const me = live && atKm != null ? { ...live, km: atKm } : live;
    const now = this.clock();
    if (!me || !(visM >= 5 && visM <= 2000)) return null;
    const last = this.visAnswer.get(vehicleId);
    if (last != null && now - last < VIS_REPORT_GAP_MS) return null;
    this.visAnswer.set(vehicleId, now);
    const who = this.senderFor(vehicleId, me.km, net);
    if (who.why !== "driven") this.log("report", `${vehicleId}: counted as ${who.why === "same-vehicle" ? `the same vehicle as ${who.senderId}` : "an anonymous citizen (has not driven this road yet)"}`);
    return this.addReading({ kind: "visibility", source, senderId: who.senderId, km: me.km, dir: me.dir, visM: Math.round(visM) });
  }

  /** The phone refused a camera frame (night or glare). Kept 20 minutes, for the fusion's camera input. */
  noteCameraRefusal(vehicleId: string, flag: "night" | "glare") {
    const me = this.positions.get(vehicleId);
    if (!me) return;
    const now = this.clock();
    this.cameraRefusals = [...this.cameraRefusals.filter((r) => now - r.at < 20 * 60_000), { at: now, flag, km: me.km, dir: me.dir }].slice(-20);
  }

  /** What one vehicle's cab should show now: the block signal, or a tail-light warning if more urgent. */
  cabState(vehicleId: string): CabState | null {
    const me = this.positions.get(vehicleId);
    if (!me) return null;
    const lang = this.langByVehicle.get(vehicleId) ?? "hi";
    const signal = this.signalAt(me.km, me.dir);
    const now = this.clock();
    const zn = zoneNear(this.corridor, me.km, me.dir, me.kind, now);
    const istH = new Date(now + 5.5 * 3600_000).getUTCHours();
    let message = signal
      ? cabMessage(signal, me.kind, me.km, lang)
      : cabMessage({ state: "nodata" } as BlockSignal, me.kind, me.km, lang);
    // Fog watch, but nobody has reported this km yet: a precautionary number, never a green.
    if ((!signal || signal.state === "nodata") && this.fogWatchActive)
      message = fogWatchGreyMessage(precautionKmh(me.kind, postedNow(this.corridor, now)[me.kind]), lang);
    // A village, school or bend ahead: its lower limit replaces a higher (or missing) block speed.
    if (!signal || signal.state === "clear" || signal.state === "slow" || signal.state === "nodata") {
      const z = zn;
      if (z && (message.maxKmh == null || z.kmh < message.maxKmh)) message = zoneMessage(z.zone, z.kmh, z.distanceM, lang, now);
    }
    if (!signal || signal.state === "clear" || signal.state === "slow" || signal.state === "nodata") {
      const tail = virtualTailLight(me, [...this.positions.values()], signal?.visM ?? null, now);
      if (tail) message = tailLightMessage(tail, lang);
      else {
        const o = this.inferred
          .map((x) => ({ x, d: distanceAheadM(me.dir, me.km, x.km) }))
          .filter((y) => y.x.dir === me.dir && y.d > 0 && y.d <= 800 && me.speedKmh > y.x.speedKmh + 10)
          .sort((a, b) => a.d - b.d)[0];
        if (o) message = inferredTailMessage(o.x, o.d, lang);
      }
    }
    // Distant signal: warn about red or hold ahead even while this block is grey, yellow or green.
    let ahead: AheadNote | null = null;
    if (!signal || signal.state !== "danger") {
      let best: { state: "danger" | "hold"; d: number } | null = null;
      for (const s of this.snapshot.signals) {
        if (s.dir !== me.dir || (s.state !== "danger" && s.state !== "hold")) continue;
        if (s.blockId === signal?.blockId) continue;
        const target = s.state === "danger" && s.hazardKm != null ? s.hazardKm : me.dir === "up" ? s.kmStart : s.kmEnd;
        const d = distanceAheadM(me.dir, me.km, target);
        if (d > 0 && d <= DISTANT_SIGNAL_M && (!best || d < best.d)) best = { state: s.state, d };
      }
      if (best) ahead = aheadNote(best.state, best.d, lang);
    }
    if (me.kind === "school_van") {
      message = childrenOnBoard(message, lang);
      // A warning heard: each new non-clear message (or a new distant warning) counts once, for the weekly report.
      const key = message.state === "clear" && !ahead ? "" : `${message.state}:${message.maxKmh}:${ahead?.state ?? ""}`;
      if (key && key !== this.vanMsgKey.get(vehicleId)) { const v = this.vanStats.get(vehicleId); if (v) v.warnings++; }
      this.vanMsgKey.set(vehicleId, key);
    }
    return {
      vehicleId,
      kind: me.kind,
      km: me.km,
      dir: me.dir,
      speedKmh: Math.round(me.speedKmh),
      signal,
      message,
      ahead,
      notice: this.noticeFor(me, lang, now),
      stopped: this.isStoppedInFog(me, signal, now) ? stopAdvice(me.kind, lang) : null,
      zone: zn ? { kind: zn.zone.kind, name: zn.zone.name, distanceM: Math.round(zn.distanceM), kmh: zn.kmh, carKmh: zoneKmh(zn.zone, "car", now), heavyKmh: zoneKmh(zn.zone, "truck", now), source: zn.zone.source ?? null } : null,
      nightUnlit: (istH >= 18 || istH < 6) && (this.corridor.layout === "two_way" || !!signal?.defects?.includes("unlit")),
      nightUnlitWhy: signal?.defects?.includes("unlit") ? "reported" : "assumed",
      limit: { kmh: postedNow(this.corridor, now)[me.kind], label: inSeason(this.corridor, now) ? this.corridor.season!.label : null },
      dataAgeMs: signal?.dataAt ? now - signal.dataAt : null,
      simulatedFleet: [...this.positions.values()].some((p) => p.simulated),
      askVisibility: this.askVisibility(me, signal, now),
    };
  }

  /** Stopped for 10 s or more where fog or a hazard is in play (not at a toll booth in clear air). */
  private isStoppedInFog(me: VehiclePosition, signal: BlockSignal | null, now: number): boolean {
    const since = this.stoppedSince.get(me.vehicleId);
    if (since == null || now - since < 10_000) return false;
    const st = signal?.state;
    return st === "danger" || st === "hold" || st === "slow" || (this.fogWatchActive && st !== "clear");
  }

  private noticeFor(me: VehiclePosition, lang: Lang, now: number): string | null {
    const n = this.notices.find((x) => x.until > now && x.dir === me.dir && distanceAheadM(me.dir, me.km, x.beforeKm) >= 0 && distanceAheadM(me.dir, me.km, x.beforeKm) <= 30_000);
    return n ? (lang === "en" ? n.en : lang === "pa" ? (n.pa ?? n.hi) : lang === "bn" ? (n.bn ?? n.hi) : n.hi) : null;
  }

  acknowledge(vehicleId: string) {
    const me = this.positions.get(vehicleId);
    const sig = me ? this.signalAt(me.km, me.dir) : null;
    if (!sig) return;
    this.acks.push({ vehicleId, blockId: sig.blockId, at: this.clock() });
    this.log("voice", `"Theek hai" from ${vehicleId} at km ${me!.km.toFixed(1)} (${sig.state})`);
    this.notify();
  }

  /** Readback summary for the control room: drivers in danger blocks who acknowledged. */
  ackSummary() {
    const now = this.clock();
    const inDanger = [...this.positions.values()].filter((p) => this.signalAt(p.km, p.dir)?.state === "danger");
    const acked = inDanger.filter((p) => this.acks.some((a) => a.vehicleId === p.vehicleId && now - a.at < 10 * 60_000));
    return { inDanger: inDanger.length, acknowledged: acked.length };
  }

  /** Clears readings, acknowledgements and signal history (used by reset and by the scripted demo). */
  reset() {
    this.readings = [];
    this.acks = [];
    this.proposals = [];
    this.notices = [];
    this.broadcasts = [];
    this.motion.clear();
    this.stoppedSince.clear();
    this.speedLog.clear();
    this.visAsk.clear();
    this.visAnswer.clear();
    this.tracks.clear();
    this.slowEvents = [];
    this.recentSpeeds.clear();
    this.inferred = [];
    this.stoppedSeen.clear();
    this.conditions = [];
    this.demoSeason = null;
    this.roadNotes = [];
    this.lastCrew = null;
    this.snapshot = computeSignals(this.corridor, [], this.clock(), undefined, { fogWatchActive: this.fogWatchActive });
    this.log("system", "World reset");
    this.recompute();
  }

  /**
   * What must survive a restart: the evidence, the decisions waiting for a person, the alerts
   * already issued (with their deadlines) and the audit log. Phones re-send positions within 2 s,
   * so positions and motion are not kept.
   */
  saveState(): WorldState {
    return {
      v: 1,
      corridorId: this.corridor.id,
      savedAt: this.clock(),
      fogWatchActive: this.fogWatchActive,
      readings: this.readings,
      proposals: this.proposals,
      broadcasts: this.broadcasts,
      notices: this.notices,
      acks: this.acks,
      audit: this.audit,
      snapshot: this.snapshot,
      feedback: this.feedback,
      posts: this.posts,
    };
  }

  /** Restores a saved state; evidence older than the 30-minute window is dropped by the next recompute. */
  loadState(st: WorldState) {
    if (st.v !== 1 || st.corridorId !== this.corridor.id) throw new Error("Saved state is for another corridor or version");
    this.fogWatchActive = st.fogWatchActive;
    this.readings = st.readings;
    this.proposals = st.proposals;
    this.broadcasts = st.broadcasts;
    this.notices = st.notices;
    this.acks = st.acks;
    this.audit = st.audit;
    this.snapshot = st.snapshot;
    this.feedback = st.feedback ?? [];
    if (st.posts?.length) this.posts = st.posts;
    const down = Math.round((this.clock() - st.savedAt) / 1000);
    this.log("system", `Restored after a restart (${down} s down): ${st.readings.length} reports, ${st.broadcasts.length} alerts, ${st.proposals.filter((p) => p.status === "open").length} open decisions`);
    this.recompute();
  }

  addFeedback(f: Omit<TripFeedback, "at">) {
    this.feedback.push({ ...f, at: this.clock() });
    if (this.feedback.length > 2000) this.feedback.shift();
    this.log("voice", `Trip feedback (${f.mode === "gps" ? "real GPS drive" : "demo drive"}): ${f.useful ? "useful" : "not useful"}${f.issue ? ` · ${f.issue.replace(/_/g, " ")}` : ""}`);
    this.notify();
  }

  /** Real use only: phones driven by people (never the simulated fleet), and what they said after their trips. */
  realUse() {
    const phones = [...this.positions.values()].filter((p) => !p.simulated && p.vehicleId.startsWith("phone-"));
    const by = (mode: "gps" | "demo") => {
      const f = this.feedback.filter((x) => x.mode === mode);
      const within = f.map((x) => x.withinPct).filter((x): x is number => x != null);
      return {
        trips: f.length,
        useful: f.filter((x) => x.useful).length,
        issues: Object.fromEntries(FEEDBACK_ISSUES.map((i) => [i, f.filter((x) => x.issue === i).length])) as Record<FeedbackIssue, number>,
        medianWithinPct: within.length ? within.sort((a, b) => a - b)[Math.floor(within.length / 2)] : null,
        minutes: f.reduce((m, x) => m + x.minutes, 0),
      };
    };
    return { phonesNow: phones.length, gps: by("gps"), demo: by("demo") };
  }

  /**
   * "SAFE" (or SPEED, SURAKSHIT) from any phone, even a basic one with no app: one SMS back with
   * where the road is not clear right now and the safe speed there, for a car or the vehicle named
   * ("SAFE TRUCK"). At most 160 characters, in Hinglish that any SMS phone shows.
   */
  roadSummarySms(text: string): string {
    const KIND: Record<string, VehicleKind> = { TRUCK: "truck", BUS: "bus", BIKE: "two_wheeler", TRACTOR: "tractor", VAN: "school_van", CAR: "car" };
    const word = (text.toUpperCase().match(/\b(TRUCK|BUS|BIKE|TRACTOR|VAN|CAR)\b/) ?? [])[1];
    const kind: VehicleKind = (word && KIND[word]) || "car";
    const what = (s: BlockSignal): string => {
      if (s.state === "hold") return "ruk jaiye/convoy";
      if (s.state === "danger") return "gaadi ruki, khatra";
      if (this.inferred.some((o) => o.dir === s.dir && o.km >= s.kmStart && o.km < s.kmEnd && o.moving)) return "dheema tractor";
      if (s.surface === "ice") return "barf, fisalan";
      if (s.surface === "snow") return "barf";
      const vis = s.visM ?? Number((s.reason.match(/about (\d+) m visibility/) ?? [])[1] ?? NaN);
      if (vis > 0 && vis < 1000) return `dhundh ~${vis}m`;
      if (s.defects?.includes("potholes")) return "gaddhe";
      if (s.surface === "wet") return "geeli sadak";
      return "dheere";
    };
    type Run = { a: number; b: number; w: string; max: number | null; sev: number };
    const runs: Run[] = [];
    // Either side of the road: an SMS cannot know which way the sender drives.
    for (const s of [...this.snapshot.signals].sort((x, y) => x.kmStart - y.kmStart)) {
      if (s.state === "clear" || s.state === "nodata") continue;
      const w = what(s), max = s.state === "hold" ? null : (s.maxKmh?.[kind] ?? null);
      const sev = { danger: 3, hold: 4, slow: 1 }[s.state as "danger" | "hold" | "slow"] ?? 0;
      const cat = (x: string) => x.replace(/~\d+m/, "");
      const vis = (x: string) => Number((x.match(/~(\d+)m/) ?? [])[1] ?? Infinity);
      const last = runs.find((r) => cat(r.w) === cat(w) && s.kmStart <= r.b + 0.01 && s.kmEnd >= r.a - 0.01);
      if (last) { if (vis(w) < vis(last.w)) last.w = w; last.a = Math.min(last.a, s.kmStart); last.b = Math.max(last.b, s.kmEnd); last.max = last.max == null || max == null ? null : Math.min(last.max, max); last.sev = Math.max(last.sev, sev); }
      else runs.push({ a: s.kmStart, b: s.kmEnd, w, max, sev });
    }
    const road = this.corridor.shortName ?? this.corridor.name;
    if (!runs.length) return `${road} LIVE: abhi koi khatra nahin. Posted speed ka dhyan rakhein. Surakshit chalein. -RoadSetu`;
    const top = runs.sort((x, y) => y.sev - x.sev || x.a - y.a).slice(0, 3).sort((x, y) => x.a - y.a);
    const km = (r: Run) => (Math.round(r.a) === Math.round(r.b) - 1 ? `km ${Math.round(r.a)}` : `km ${Math.round(r.a)}-${Math.round(r.b)}`);
    const parts = top.map((r) => `${km(r)} ${r.w}${r.max != null ? ` (max ${r.max})` : ""}`);
    let out = `${road} LIVE: ${parts.join(", ")}. Surakshit chalein. -RoadSetu`;
    while (out.length > 160 && parts.length > 1) { parts.pop(); out = `${road} LIVE: ${parts.join(", ")} +more. Surakshit chalein.`; }
    return out.slice(0, 160);
  }

  registerPost(p: Omit<RoadsidePost, "id">): RoadsidePost {
    const phone = p.phone.replace(/\D/g, "").slice(-10);
    const existing = this.posts.find((x) => x.phone === phone);
    if (existing) Object.assign(existing, { ...p, phone });
    const post = existing ?? { ...p, phone, id: newId("post") };
    if (!existing) this.posts.push(post);
    this.log("system", `Roadside post registered: ${post.name} at km ${post.km}`);
    this.notify();
    return post;
  }

  /** A post's report counts as confirmed when a different sender reports the same thing within 2 km and 20 min. */
  private confirmPostReports(r: Reading) {
    const same = (a: Reading) => a.kind === r.kind && (a.kind !== "visibility" || ((a.visM ?? 1000) < 200) === ((r.visM ?? 1000) < 200));
    for (const a of this.readings) {
      if (a === r || a.senderId === r.senderId || !same(a) || Math.abs(a.km - r.km) > 2 || Math.abs(a.at - r.at) > 20 * 60_000) continue;
      for (const x of [a, r]) {
        if (x.source !== "roadside_post" || this.confirmedIds.has(x.id)) continue;
        const post = this.posts.find((p) => `post:${p.id}` === x.senderId);
        if (!post) continue;
        this.confirmedIds.add(x.id);
        this.monthOf(post);
        post.confirmed = (post.confirmed ?? 0) + 1;
      }
    }
  }

  private monthOf(post: RoadsidePost) {
    const m = new Date(this.clock() + 5.5 * 3600_000).toISOString().slice(0, 7);
    if (post.month !== m) Object.assign(post, { month: m, reports: 0, confirmed: 0 });
  }

  /**
   * Fog likely (the forecaster, or fog watch turned on): text each post "fog near you? reply 1, 2 or 3",
   * at most once in 6 hours, so a busy dhaba owner answers one digit instead of remembering a code.
   */
  askPosts(reason: string): OutboundSms[] {
    const now = this.clock();
    const sent: OutboundSms[] = [];
    for (const post of this.posts) {
      if (post.askedAt && now - post.askedAt < ASK_EVERY_MS) continue;
      post.askedAt = now;
      const text = `RoadSetu: ${post.name} ke paas dhund hai? Sirf ek ank bhejein: 1 = saaf, 2 = halki dhund, 3 = ghani dhund (50 m se kam dikhe).`;
      const msg: OutboundSms = { at: now, postId: post.id, name: post.name, text, sent: false };
      this.outbox.push(msg);
      sent.push(msg);
      this.sendSms?.(post.phone, text).then((ok) => { msg.sent = ok; }).catch(() => {});
    }
    if (this.outbox.length > 30) this.outbox.splice(0, this.outbox.length - 30);
    if (sent.length) { this.log("system", `Asked ${sent.length} roadside post${sent.length > 1 ? "s" : ""} about fog by SMS (${reason})`); this.notify(); }
    return sent;
  }

  /** A text from a registered post. Returns the reply to send back, or null for an unknown number. */
  postSms(from: string, text: string, t: Triage = triageRules(text)): { reply: string; reading: Reading | null; triage?: Triage } | null {
    const phone = from.replace(/\D/g, "").slice(-10);
    const post = this.posts.find((x) => x.phone === phone);
    if (!post) return null;
    if (!/^\s*[123]\s*$/.test(text)) this.addNote(post.km, "up", text, post.name);
    post.lastAt = this.clock();
    post.lastText = text.slice(0, 60);
    this.monthOf(post);
    // A one-digit answer to RoadSetu's own question ("1 saaf, 2 halki, 3 ghani dhund").
    const digit = text.trim().match(/^([123])\b/)?.[1];
    if (digit && post.askedAt && this.clock() - post.askedAt < ASK_REPLY_MS) {
      const visM = ASK_REPLY_VIS[digit];
      post.reports = (post.reports ?? 0) + 1;
      const reading = this.addReading({ kind: "visibility", source: "roadside_post", senderId: `post:${post.id}`, km: post.km, dir: "up", visM });
      const t2: Triage = { intent: digit === "1" ? "CLEAR" : "FOG", visibilityEst: visM, confidence: 0.99, by: "code" };
      return { reply: `RoadSetu: dhanyavaad, ${post.name}. km ${post.km}: ${digit === "1" ? "saaf" : `${visM} m`} darj. Is mahine aapki ${post.reports} report.`, reading, triage: t2 };
    }
    // The triage turns free Hinglish into readings: "truck kharab khada hai, kuch dikh nahi raha" is a
    // stopped vehicle and a visibility. The fixed codes (DHUND 50, GAADI RUKI) still work word for word.
    const { stopped, visM } = triageReadings(t);
    if (t.intent === "HELP") {
      this.proposePatrol(post.km, "up", `${post.name} asked for help by SMS: “${text.slice(0, 80)}”. Call back, or send the nearest patrol.`, [`Roadside post at km ${post.km}`], "rules", "Roadside post's help request");
      return { reply: `RoadSetu: ${post.name}, control room ko bata diya. Emergency ke liye 112.`, reading: null };
    }
    if (!stopped && visM == null) { this.notify(); return { reply: SMS_HELP, reading: null }; }
    // Visibility describes both directions; a stopped vehicle on a two-way road blocks both too.
    const sender = `post:${post.id}`;
    post.reports = (post.reports ?? 0) + 1;
    let reading: Reading | null = null;
    if (stopped) {
      reading = this.addReading({ kind: "stopped", source: "roadside_post", senderId: sender, km: post.km, dir: "up" });
      if (this.corridor.layout === "divided") this.addReading({ kind: "stopped", source: "roadside_post", senderId: sender, km: post.km, dir: "down" });
    }
    if (visM != null) reading = this.addReading({ kind: "visibility", source: "roadside_post", senderId: sender, km: post.km, dir: "up", visM }) ?? reading;
    const what = [stopped ? "gaadi ruki" : "", visM != null ? `${visM} m` : ""].filter(Boolean).join(" + ");
    return { reply: `RoadSetu: dhanyavaad, ${post.name}. km ${post.km}: ${what} darj. Ek aur report milte hi peeche ki gaadiyon ko bataya jayega.`, reading, triage: t };
  }

  /**
   * Leaving a demo season: its made-up road notes and the Crew's still-open proposals from it go, so a demo
   * never feeds a live run or waits in the officer's queue.
   */
  clearDemo() {
    const notes = this.roadNotes.length;
    this.roadNotes = this.roadNotes.filter((n) => !n.from.endsWith("(demo)"));
    let closed = 0;
    for (const p of this.proposals)
      if (p.status === "open" && p.evidence?.some((x) => x.startsWith("Setu Crew"))) {
        p.status = "rejected";
        p.decidedAt = this.clock();
        closed++;
      }
    this.demoSeason = null;
    if (notes !== this.roadNotes.length || closed) this.log("system", `Demo cleared: ${notes - this.roadNotes.length} demo notes and ${closed} open Crew proposals removed`);
  }

  /** Keeps a free-text note (last 2 hours, at most 40) for the Conditions agent. */
  addNote(km: number, dir: Dir, text: string, from: string) {
    const now = this.clock();
    this.roadNotes.push({ at: now, km, dir, text: text.slice(0, 200), from: from.slice(0, 40) });
    this.roadNotes = this.roadNotes.filter((n) => now - n.at < 2 * 3600_000).slice(-40);
  }

  /** Replace the conditions of the given origins (rules, agent; sensors come from bumps); the engine recomputes at once. */
  setConditions(list: BlockCondition[], by: BlockCondition["by"][] | "all") {
    this.conditions = [...this.conditions.filter((x) => by !== "all" && !by.includes(x.by)), ...list];
    this.recompute();
  }

  /**
   * Bumps felt by real phones (never simulated vehicles), per block and carriageway: vehicle id → last
   * time, kept 7 days. Road damage lasts; one vehicle counts once per block.
   */
  bumps = new Map<string, Map<string, number>>();
  /** Distinct vehicles that must feel a bump in a block before it is marked potholed. */
  static BUMP_VEHICLES = 3;

  private noteBumps(vehicleId: string, km: number, dir: Dir, samples: MotionSample[], at: number) {
    if (!detectBumps(samples).length) return;
    const b = Math.floor((km - this.corridor.kmStart) / this.corridor.blockKm);
    const key = `${this.corridor.layout === "two_way" ? "both" : dir}:${b}`;
    const m = this.bumps.get(key) ?? new Map<string, number>();
    const fresh = !m.has(vehicleId);
    m.set(vehicleId, at);
    this.bumps.set(key, m);
    if (fresh && m.size === World.BUMP_VEHICLES) this.log("report", `Potholes: ${m.size} vehicles felt bumps at km ${(this.corridor.kmStart + b * this.corridor.blockKm).toFixed(0)}; speed capped there`);
  }

  /** Pothole conditions from the bump map. */
  sensorConditions(now = this.clock()): BlockCondition[] {
    const out: BlockCondition[] = [];
    for (const [key, m] of this.bumps) {
      for (const [v, t] of m) if (now - t > 7 * 86_400_000) m.delete(v);
      if (m.size < World.BUMP_VEHICLES) continue;
      const b = Number(key.split(":")[1]);
      const fromKm = this.corridor.kmStart + b * this.corridor.blockKm;
      out.push({ fromKm: fromKm + 0.01, toKm: fromKm + this.corridor.blockKm - 0.01, surface: "dry", visCapM: null, season: "clear", defects: ["potholes"], reason: `bumps felt by ${m.size} vehicles in the last 7 days`, by: "sensors", confidence: Math.min(0.95, 0.5 + 0.1 * m.size), until: now + 86_400_000 });
    }
    return out;
  }

  /** Adds one GPS step of a school van to its weekly figures. */
  private addVanTime(vehicleId: string, speedKmh: number, limit: number, dtS: number, at: number) {
    let v = this.vanStats.get(vehicleId);
    if (!v) {
      v = { vehicleId, schoolId: this.vanSchool.get(vehicleId) ?? null, since: at, lastAt: at, movingS: 0, overS: 0, topOverKmh: 0, warnings: 0 };
      this.vanStats.set(vehicleId, v);
    }
    v.lastAt = at;
    if (speedKmh < 5 || dtS <= 0) return;
    v.movingS += dtS;
    if (speedKmh > limit + 2) {
      v.overS += dtS;
      v.topOverKmh = Math.max(v.topOverKmh, Math.round(speedKmh - limit));
    }
  }

  /** Registers (or updates) a school along the road. */
  registerSchool(s: Omit<SchoolContact, "id">): SchoolContact {
    const phone = s.phone.replace(/\D/g, "").slice(-10);
    const existing = this.schools.find((x) => x.name === s.name && Math.abs(x.km - s.km) < 0.5);
    const school = existing ?? { ...s, phone, id: newId("school") };
    if (existing) Object.assign(existing, { ...s, phone });
    else this.schools.push(school);
    this.notify();
    return school;
  }

  /** The school nearest to this km: a van with no school named drives for it. */
  /** The number the open speed lookup gives: the same limit the cab speaks, fog-watch precaution included. */
  speedAdvice(sig: { state: string } | null | undefined, km: number, kind: VehicleKind, now = this.clock()): { kmh: number; why: string | null } {
    const lim = limitHere(this.corridor, sig as never, km, kind, now);
    if ((!sig || sig.state === "nodata") && this.fogWatchActive) {
      const p = precautionKmh(kind, postedNow(this.corridor, now)[kind]);
      if (p < lim.kmh) return { kmh: p, why: `fog watch: not above ${p} until someone reports` };
    }
    return { kmh: lim.kmh, why: lim.label };
  }

  nearestSchool(km: number): SchoolContact | null {
    return this.schools.reduce<SchoolContact | null>((b, s) => (!b || Math.abs(s.km - km) < Math.abs(b.km - km) ? s : b), null);
  }

  /**
   * The dawn fog notice: when dense fog is likely, every school along the road and its van drivers get one
   * text, at most once a day per school (force: the control room sends it again). It never closes a school:
   * the district's own order always comes first, and the text says so.
   */
  notifySchools(reason: string, force = false): OutboundSms[] {
    const now = this.clock();
    const ist = new Date(now + 5.5 * 3600_000);
    const day = ist.toISOString().slice(0, 10);
    const when = ist.getUTCHours() >= 12 ? "Kal subah" : "Aaj subah";
    const kmh = precautionKmh("school_van", postedNow(this.corridor, now).school_van);
    const sent: OutboundSms[] = [];
    for (const s of this.schools) {
      if (!force && s.notifiedDay === day) continue;
      s.notifiedDay = day;
      const texts: [string, string, OutboundSms["to"], string][] = [
        [s.phone, s.name, "school", `RoadSetu: ${when} aapke raaste par ghani dhund ki sambhavna. School van ${kmh} km/h se upar na chalein, 30 min der se niklein. Zila prashasan ka aadesh aaye to wahi maanein.`],
        ...s.vanPhones.map((ph, i): [string, string, OutboundSms["to"], string] => [ph, `${s.name} · van ${i + 1}`, "van", `RoadSetu: ${when} ghani dhund. Bachche saath hon to ${kmh} se upar nahin, hazard light jalaayein, bachchon ko baayein darwaze se utaarein.`]),
      ];
      for (const [phone, name, to, text] of texts) {
        const msg: OutboundSms = { at: now, postId: s.id, name, text, sent: false, to };
        this.outbox.push(msg);
        sent.push(msg);
        this.sendSms?.(phone, text).then((ok) => { msg.sent = ok; }).catch(() => {});
      }
    }
    if (this.outbox.length > 30) this.outbox.splice(0, this.outbox.length - 30);
    if (sent.length) { this.log("system", `Dawn fog notice: ${sent.length} text${sent.length > 1 ? "s" : ""} to schools and van drivers (${reason})`); this.notify(); }
    return sent;
  }

  /**
   * The principal's weekly report: per van, driving minutes, minutes over the safe speed and warnings heard,
   * last 7 days. Only for schools that opted in; no live location, no children's data.
   */
  schoolReport(schoolId?: string) {
    const now = this.clock();
    const rows = [...this.vanStats.values()]
      .filter((v) => now - v.lastAt <= VAN_REPORT_MS && (!schoolId || v.schoolId === schoolId))
      .map((v) => ({
        van: v.vehicleId.replace(/^phone-school_van-/, "van "),
        school: this.schools.find((s) => s.id === v.schoolId)?.name ?? null,
        minutes: Math.round(v.movingS / 60),
        overMinutes: Math.round((v.overS / 60) * 10) / 10,
        overPct: v.movingS > 0 ? Math.round((100 * v.overS) / v.movingS) : 0,
        topOverKmh: v.topOverKmh,
        warnings: v.warnings,
      }));
    return { days: 7, vans: rows };
  }

  setFogWatch(on: boolean) {
    if (on && !this.fogWatchActive) this.askPosts("fog watch turned on");
    this.fogWatchActive = on;
    this.log("system", `Fog watch ${on ? "ON: green now needs fresh evidence" : "OFF"}`);
    this.recompute();
  }

  publicState() {
    const sim = [...this.positions.values()];
    return {
      world: this.id,
      corridor: this.corridor,
      fogWatchActive: this.fogWatchActive,
      conditions: [...this.conditions, ...this.sensorConditions()],
      autoCrew: this.autoCrew,
      inferred: this.inferred,
      demoSeason: this.demoSeason,
      crew: this.lastCrew,
      roadNotes: this.roadNotes.slice(-10),
      snapshot: this.snapshot,
      vehicles: sim.map((p) => ({ id: p.vehicleId, kind: p.kind, km: p.km, dir: p.dir, speedKmh: Math.round(p.speedKmh), simulated: !!p.simulated })),
      audit: this.audit.slice(-60),
      acks: this.ackSummary(),
      proposals: this.proposals.slice(-10),
      broadcasts: this.broadcasts.slice(-5).map(({ xml: _x, ...b }) => b),
      compliance: this.compliance(),
      hotspots: this.hotspots(),
      realUse: this.realUse(),
      readings: this.readings.slice(-40),
      posts: this.posts.map(({ phone, ...p }) => ({ ...p, phone: `••••${phone.slice(-3)}` })),
      outbox: this.outbox.slice(-8),
      schools: this.schools.map(({ phone, vanPhones, ...s }) => ({ ...s, phone: `••••${phone.slice(-3)}`, vans: vanPhones.length })),
      schoolReport: this.schoolReport(),
      serverTime: this.clock(),
    };
  }
}
