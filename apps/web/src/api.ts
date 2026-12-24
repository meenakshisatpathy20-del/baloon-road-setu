import type { AheadNote, HotspotCell, StopAdvice, BlockSignal, CabMessage, Corridor, Dir, Reading, SignalSnapshot, VehicleKind } from "@roadsetu/brain";

export type { HotspotCell, BlockSignal, CabMessage, Corridor, Dir, Reading, SignalSnapshot, VehicleKind };

export interface WorldState {
  world: string;
  crew?: import("./components/Crew").CrewRunView | null;
  demoSeason?: string | null;
  autoCrew?: boolean;
  conditions?: { fromKm: number; toKm: number; surface: string; visCapM: number | null; season: string; reason: string; by: string }[];
  corridor: Corridor;
  fogWatchActive: boolean;
  snapshot: SignalSnapshot;
  vehicles: { id: string; kind: VehicleKind; km: number; dir: Dir; speedKmh: number; simulated: boolean }[];
  audit: { at: number; kind: string; text: string }[];
  acks: { inDanger: number; acknowledged: number };
  readings: Reading[];
  serverTime: number;
  scenario: string[];
  /** Public world only: the replay's start and period. */
  replay?: { startedAt: number; everyMs: number } | null;
  proposals: { id: string; kind: string; dir: Dir; atKm: number; place: string; text: string; evidence?: string[]; writtenBy?: "rules" | "model"; status: "open" | "approved" | "rejected"; createdAt: number; decidedAt?: number; sop?: { id: string; checks: string[]; officer?: string } }[];
  compliance: { inScope: number; within: number };
  hotspots: { windowMin: number; cells: HotspotCell[]; top: HotspotCell[] };
  realUse?: { phonesNow: number; gps: RealUseMode; demo: RealUseMode };
  posts?: { id: string; name: string; km: number; phone: string; example?: boolean; lastAt?: number; lastText?: string; askedAt?: number; month?: string; reports?: number; confirmed?: number }[];
  outbox?: { at: number; postId: string; name: string; text: string; sent: boolean; to?: "post" | "school" | "van" }[];
  schools?: { id: string; name: string; km: number; phone: string; vans: number; source: "osm" | "example"; osm?: string; notifiedDay?: string }[];
  schoolReport?: { days: number; vans: { van: string; school: string | null; minutes: number; overMinutes: number; overPct: number; topOverKmh: number; warnings: number }[] };
  broadcasts: { id: string; zoneKey: string; text: string; sms: string; sentAt: number; expires: number; revision: number; updatedAt: number; zone: { dir: Dir; kmFrom: number; kmTo: number }; delivered?: { via: string; ref: string } | null }[];
}

export interface CabState {
  vehicleId: string;
  kind: VehicleKind;
  km: number;
  dir: Dir;
  speedKmh: number;
  signal: BlockSignal | null;
  message: CabMessage;
  ahead: AheadNote | null;
  notice: string | null;
  /** Stopped in fog: get out to safety first. */
  stopped: StopAdvice | null;
  limit: { kmh: number; label: string | null };
  dataAgeMs: number | null;
  simulatedFleet: boolean;
  /** Ask the driver how far they can see (grey block, fog watch on). */
  askVisibility?: boolean;
  /** A village, school, market or bend within 500 m ahead (or here), with car and heavy limits. */
  zone?: { kind: "village" | "school" | "market" | "curve"; name: string; distanceM: number; kmh: number; carKmh: number; heavyKmh: number; source: "osm" | "example" | null } | null;
  /** After dark on a road with no street lights. */
  nightUnlit?: boolean;
  nightUnlitWhy?: "reported" | "assumed";
}

export async function post<T = any>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export async function get<T = any>(path: string): Promise<T> {
  const res = await fetch(path);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

/** The world id from the URL (?world=…), else "public". */
export function worldFromUrl(): string {
  return new URLSearchParams(location.search).get("world") || "public";
}

export function wsUrl(params: Record<string, string>): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const base = (import.meta.env.VITE_WS_URL as string | undefined) ?? `${proto}://${location.host}/ws`;
  return `${base}?${new URLSearchParams(params)}`;
}

/**
 * A WebSocket that reconnects, and reports the time of the last message so the UI can show
 * "signal lost" when beats stop (never a stale green).
 */
export function liveSocket(params: Record<string, string>, onMessage: (m: any) => void, onBeat: (at: number) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 500;
  const open = () => {
    if (closed) return;
    ws = new WebSocket(wsUrl(params));
    ws.onmessage = (ev) => {
      retry = 500;
      onBeat(Date.now());
      try {
        const m = JSON.parse(ev.data);
        if (m.type !== "beat") onMessage(m);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (!closed) setTimeout(open, (retry = Math.min(retry * 2, 8000)));
    };
  };
  open();
  return () => {
    closed = true;
    ws?.close();
  };
}

export const STATE_LABEL: Record<string, { hi: string; en: string }> = {
  clear: { hi: "साफ़", en: "Clear" },
  slow: { hi: "धीरे", en: "Slow" },
  danger: { hi: "खतरा", en: "Danger" },
  hold: { hi: "रुकें-कॉन्वॉय", en: "Hold / convoy" },
  nodata: { hi: "जानकारी नहीं", en: "No data" },
};

export const KIND_LABEL: Record<VehicleKind, { hi: string; en: string; pa: string; bn: string; icon: string }> = {
  car: { hi: "कार", en: "Car", pa: "ਕਾਰ", bn: "গাড়ি", icon: "🚗" },
  truck: { hi: "ट्रक", en: "Truck", pa: "ਟਰੱਕ", bn: "ট্রাক", icon: "🚚" },
  bus: { hi: "बस", en: "Bus", pa: "ਬੱਸ", bn: "বাস", icon: "🚌" },
  two_wheeler: { hi: "दो-पहिया", en: "Two-wheeler", pa: "ਦੋ-ਪਹੀਆ", bn: "দু-চাকা", icon: "🏍️" },
  tractor: { hi: "ट्रैक्टर", en: "Tractor", pa: "ਟਰੈਕਟਰ", bn: "ট্রাক্টর", icon: "🚜" },
  school_van: { hi: "स्कूल वैन", en: "School van", pa: "ਸਕੂਲ ਵੈਨ", bn: "স্কুল ভ্যান", icon: "🚐" },
};

/** Staff codes are kept per world in this browser only (a sandbox's code is given to its creator). */
export function staffCode(world: string): string {
  return localStorage.getItem(`staff:${world}`) ?? "";
}
export function saveStaffCode(world: string, code: string) {
  localStorage.setItem(`staff:${world}`, code);
}

/** "Agra" / "Noida" on the expressway; the corridor's own names elsewhere. */
export function dirName(c: Corridor | undefined, dir: Dir): string {
  return c?.dirNames?.[dir] ?? (dir === "up" ? "km ↑" : "km ↓");
}

export interface RealUseMode {
  trips: number;
  useful: number;
  issues: Record<"too_many" | "wrong_place" | "could_not_hear" | "too_late", number>;
  medianWithinPct: number | null;
  minutes: number;
}
