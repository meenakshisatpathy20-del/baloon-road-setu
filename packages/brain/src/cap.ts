import type { BlockSignal, Corridor, Dir } from "./types.js";

/**
 * Public alerts for phones that do not have RoadSetu: basic phones, locked screens, other apps.
 * Red and hold zones become CAP 1.2 alerts (the Common Alerting Protocol used by India's
 * SACHET integrated alert system, which can send cell broadcasts and SMS to every phone in an
 * area) and a short SMS text. Every word comes from fixed templates, never generated text.
 */
export interface AlertZone {
  key: string;
  dir: Dir;
  state: "danger" | "hold";
  kmFrom: number;
  kmTo: number;
  hazardKm: number | null;
  maxKmh: number | null;
}

/** Contiguous red (or hold) blocks in one direction become one zone. */
/** The lowest limit any vehicle is given in a block: the speed near the hazard, as the cab says it there. */
function lowestKmh(b: BlockSignal): number | null {
  const v = Object.values(b.maxKmh ?? {}).filter((x): x is number => x != null);
  return v.length ? Math.min(...v) : null;
}

export function alertZones(signals: BlockSignal[]): AlertZone[] {
  const out: AlertZone[] = [];
  for (const dir of ["up", "down"] as Dir[]) {
    for (const state of ["danger", "hold"] as const) {
      const bs = signals.filter((s) => s.dir === dir && s.state === state).sort((a, b) => a.kmStart - b.kmStart);
      let cur: AlertZone | null = null;
      for (const b of bs) {
        const low = lowestKmh(b);
        if (cur && Math.abs(b.kmStart - cur.kmTo) < 1e-6) {
          cur.kmTo = b.kmEnd;
          if (low != null) cur.maxKmh = Math.min(cur.maxKmh ?? low, low);
          cur.hazardKm ??= b.hazardKm;
          continue;
        }
        cur = { key: "", dir, state, kmFrom: b.kmStart, kmTo: b.kmEnd, hazardKm: b.hazardKm, maxKmh: low };
        out.push(cur);
      }
    }
  }
  for (const z of out) {
    if (z.state === "hold") z.maxKmh = null;
    // Key by the hazard (or the zone start) so the same incident keeps the same alert.
    z.key = `${z.dir}:${z.state}:${z.hazardKm != null ? z.hazardKm.toFixed(1) : z.kmFrom}`;
  }
  return out;
}

const towards = (c: Corridor, dir: Dir) => c.dirNames?.[dir] ?? (dir === "up" ? "km up" : "km down");

/** SMS text: GSM-7 characters only (Roman Hindi), at most 160 characters, so it is one SMS on any phone. */
export function alertSms(c: Corridor, z: AlertZone): string {
  const road = c.shortName ?? c.name;
  const where = `${road} km ${z.kmFrom}-${z.kmTo} ${towards(c, z.dir)} ki taraf`;
  const text =
    z.state === "danger"
      ? `RoadSetu ALERT: ${where}: KHATRA, vahan ruka hai. Uske paas ${z.maxKmh ?? 20} km/h, doori rakhein. Rukna pade to sab railing ke peeche jayein.`
      : `RoadSetu ALERT: ${where}: dikhna 50m se kam. Convoy ke saath chalein. Rukna pade to sab railing ke peeche jayein.`;
  return text.length <= 160 ? text : text.slice(0, 157) + "...";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** CAP time: ISO 8601 with the India offset and no fractional seconds. */
export function capTime(ms: number): string {
  const d = new Date(ms + 5.5 * 3600_000);
  return d.toISOString().replace(/\.\d{3}Z$/, "+05:30");
}

export function capXml(
  c: Corridor,
  z: AlertZone,
  o: {
    identifier: string;
    sender: string;
    sent: number;
    expires: number;
    status: "Actual" | "Exercise" | "Test";
    /** "Update" for a later revision of the same alert; it must reference the one it replaces. */
    msgType?: "Alert" | "Update" | "Cancel";
    /** CAP references: "sender,identifier,sent" of the message this one updates. */
    references?: string;
    /** A link a person can open (or forward) to see this alert, its deadline and the road now. */
    web?: string;
  },
): string {
  const area = `${c.name}: km ${z.kmFrom}–${z.kmTo}, carriageway towards ${towards(c, z.dir)}`;
  const info = (lang: "hi-IN" | "en-IN") => {
    const hi = lang === "hi-IN";
    const danger = z.state === "danger";
    const headline = danger
      ? hi
        ? `खतरा आगे: वाहन रुका है, km ${z.kmFrom}–${z.kmTo}`
        : `Danger ahead: vehicle stopped, km ${z.kmFrom}–${z.kmTo}`
      : hi
        ? `बहुत कम दृश्यता (50 m से कम), km ${z.kmFrom}–${z.kmTo}`
        : `Very low visibility (under 50 m), km ${z.kmFrom}–${z.kmTo}`;
    const instruction = danger
      ? hi
        ? `रुके वाहन के पास गति ${z.maxKmh ?? 20} km/h तक कम करें; हर किलोमीटर की सीमा ऐप बताता है। दूरी रखें। रुकना पड़े तो हैज़र्ड लाइट जलाएँ और सब लोग रेलिंग के पीछे जाएँ।`
        : `Near the stopped vehicle, slow to ${z.maxKmh ?? 20} km/h (the app gives each kilometre's limit) and keep your distance. If you must stop: hazard lights on, everyone out and behind the crash barrier.`
      : hi
        ? "कॉन्वॉय के साथ चलें। रुकना पड़े तो हैज़र्ड लाइट जलाएँ और सब लोग रेलिंग के पीछे जाएँ।"
        : "Follow the convoy. If you must stop: hazard lights on, everyone out and behind the crash barrier.";
    return `  <info>
    <language>${lang}</language>
    <category>Transport</category>
    <event>${danger ? "Road hazard in fog" : "Very low visibility on road"}</event>
    <urgency>Immediate</urgency>
    <severity>${danger ? "Severe" : "Moderate"}</severity>
    <certainty>Observed</certainty>
    <expires>${capTime(o.expires)}</expires>
    <senderName>RoadSetu control room (prototype)</senderName>
    <headline>${esc(headline)}</headline>
    <instruction>${esc(instruction)}</instruction>
${o.web ? `    <web>${esc(o.web)}</web>\n` : ""}    <parameter><valueName>maxSpeedKmh</valueName><value>${z.maxKmh ?? "none"}</value></parameter>
    <area>
      <areaDesc>${esc(area)}</areaDesc>
      <geocode><valueName>roadsetu:corridor</valueName><value>${esc(c.id)}</value></geocode>
      <geocode><valueName>roadsetu:chainageKm</valueName><value>${z.kmFrom}-${z.kmTo}</value></geocode>
    </area>
  </info>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${esc(o.identifier)}</identifier>
  <sender>${esc(o.sender)}</sender>
  <sent>${capTime(o.sent)}</sent>
  <status>${o.status}</status>
  <msgType>${o.msgType ?? "Alert"}</msgType>
  <scope>Public</scope>
${o.references ? `  <references>${esc(o.references)}</references>\n` : ""}${info("hi-IN")}
${info("en-IN")}
</alert>
`;
}

/**
 * A forwarded alert must never outlive its deadline. An alert is "active" until it expires; after
 * that it is "expired" whatever the road is doing, and the page shows the road as it is now
 * instead. Revisions (a zone that grew or shrank) keep the deadline; only a person extends it.
 */
export type AlertStatus = "active" | "expired";
export function alertStatus(expires: number, now: number): AlertStatus {
  return now >= expires ? "expired" : "active";
}

/** How long before expiry the control room is asked whether to extend an alert that is still red. */
export const EXTEND_ASK_MS = 5 * 60_000;
/** How long one public alert (or one extension) lasts. */
export const ALERT_LIFE_MS = 20 * 60_000;

/** CAP references value: "sender,identifier,sent". */
export function capReference(sender: string, identifier: string, sent: number): string {
  return `${sender},${identifier},${capTime(sent)}`;
}
