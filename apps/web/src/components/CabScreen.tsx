import type { BlockSignal, CabMessage, CabState } from "../api";
import { SignalIcon } from "./SignalIcon";
import { L, lowBeamKmh, LOW_BEAM_M, roundDist, type Lang } from "@roadsetu/brain";

/** The driver's signal area: distant warning, control-room notice, and the one big signal. */
export function CabScreen({ msg, cab, lang, lost, nudging = false, offlineNote = null, signals = [] }: { msg: CabMessage | null; cab: CabState | null; lang: Lang; lost: boolean; nudging?: boolean; offlineNote?: string | null; signals?: BlockSignal[] }) {
  const state = msg?.state ?? "nodata";
  const ahead = lost ? null : cab?.ahead ?? null;
  const notice = lost ? null : cab?.notice ?? null;
  const stopped = lost ? null : cab?.stopped ?? null;
  if (stopped)
    return (
      <div className="cab-sig stop-advice" role="alert" aria-live="assertive" data-state="stopped">
        <div className="t deva">{stopped.title}</div>
        <ol className="deva">
          {stopped.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        <a className="call-112" href="tel:112">📞 112</a>
        {msg?.state === "danger" && <div className="l deva" style={{ opacity: 0.85 }}>{msg.title}</div>}
      </div>
    );
  return (
    <>
      {ahead && (
        <div className={`ahead-banner ${ahead.state}`} role="alert">
          <span aria-hidden="true">⚠</span> <span className="deva">{ahead.text}</span>
        </div>
      )}
      {offlineNote && (
        <div className="ahead-banner nodata" role="status" style={{ animation: "none", background: "#5b6575" }}>
          <span aria-hidden="true">📵</span> <span className="deva">{offlineNote}</span>
        </div>
      )}
      {notice && (
        <div className="ahead-banner hold" role="alert" style={{ animation: "none" }}>
          <span aria-hidden="true">📣</span> <span className="deva">{notice}</span>
        </div>
      )}
      <div className={`cab-sig ${state}${nudging ? " nudging" : ""}`} role="status" aria-live="assertive" data-state={state} data-nudging={nudging || undefined}>
        <div className="speed-pair">
          <SignalIcon state={state} maxKmh={msg?.maxKmh} />
          {cab && !lost && (
            <div className={`speedo${msg?.maxKmh && cab.speedKmh > msg.maxKmh + 5 ? " over" : ""}`} data-speedo aria-label={`${L(lang, { hi: "आपकी स्पीड", en: "Your speed", pa: "ਤੁਹਾਡੀ ਸਪੀਡ", bn: "আপনার গতি" })} ${cab.speedKmh} km/h`}>
              <span className="n">{Math.round(cab.speedKmh)}</span>
              <span className="u deva">{L(lang, { hi: "आप · km/h", en: "you · km/h", pa: "ਤੁਸੀਂ · km/h", bn: "আপনি · km/h" })}</span>
            </div>
          )}
        </div>
        <div className="sig-text">
        <div className="t deva">{msg?.title ?? L(lang, { hi: "आपका किलोमीटर ढूँढ रहे हैं…", en: "Finding your kilometre…", pa: "ਤੁਹਾਡਾ ਕਿਲੋਮੀਟਰ ਲੱਭ ਰਹੇ ਹਾਂ…", bn: "আপনার কিলোমিটার খোঁজা হচ্ছে…" })}</div>
        {msg?.big && <div className="b">{msg.big}</div>}
        <div className="l deva">{msg?.line}</div>
        {state === "clear" && msg?.maxKmh && (
          <div className="l">
            max {msg.maxKmh} km/h{cab?.limit.label ? ` · ${L(lang, { hi: "धुंध के मौसम की सीमा", en: cab.limit.label, pa: "ਧੁੰਦ ਦੇ ਮੌਸਮ ਦੀ ਸੀਮਾ", bn: "কুয়াশার মরসুমের সীমা" })}` : ""}
          </div>
        )}
        {msg && cab && !lost && <Basis msg={msg} cab={cab} lang={lang} />}
        {state === "slow" && <div className="l" style={{ fontSize: 14, opacity: 0.85 }}>{L(lang, { hi: "यह अधिकतम सीमा है, लक्ष्य नहीं", en: "A maximum, not a target", pa: "ਇਹ ਵੱਧ ਤੋਂ ਵੱਧ ਸੀਮਾ ਹੈ, ਟੀਚਾ ਨਹੀਂ", bn: "এটি সর্বোচ্চ সীমা, লক্ষ্য নয়" })}</div>}
        </div>
      </div>
      {cab?.zone && !lost && <ZoneSign z={cab.zone} kind={cab.kind} lang={lang} />}
      {cab && !lost && <SignalsAhead signals={signals} cab={cab} lang={lang} />}
    </>
  );
}

const LAMP_SAY: Record<string, Record<Lang, string>> = {
  clear: { hi: "साफ़", en: "clear", pa: "ਸਾਫ਼", bn: "পরিষ্কার" },
  slow: { hi: "धीरे", en: "slow", pa: "ਹੌਲੀ", bn: "ধীরে" },
  danger: { hi: "खतरा", en: "danger", pa: "ਖ਼ਤਰਾ", bn: "বিপদ" },
  hold: { hi: "रुकें", en: "hold", pa: "ਰੁਕੋ", bn: "থামুন" },
  nodata: { hi: "पता नहीं", en: "no data", pa: "ਪਤਾ ਨਹੀਂ", bn: "জানা নেই" },
};

/**
 * The next four block signals in the direction of travel, drawn like railway signal posts: the driver
 * sees what is coming kilometres before the road shows it.
 */
function SignalsAhead({ signals, cab, lang }: { signals: BlockSignal[]; cab: CabState; lang: Lang }) {
  const mine = signals.filter((s) => s.dir === cab.dir).sort((a, b) => (cab.dir === "up" ? a.kmStart - b.kmStart : b.kmStart - a.kmStart));
  const i = mine.findIndex((s) => cab.km >= Math.min(s.kmStart, s.kmEnd) && cab.km < Math.max(s.kmStart, s.kmEnd));
  if (i < 0) return null;
  const next = mine.slice(i, i + 4);
  return (
    <div className="sig-ahead" aria-label={L(lang, { hi: "आगे के सिग्नल", en: "Signals ahead", pa: "ਅੱਗੇ ਦੇ ਸਿਗਨਲ", bn: "সামনের সংকেত" })}>
      <span className="sig-ahead-k deva">{L(lang, { hi: "आगे के सिग्नल", en: "Signals ahead", pa: "ਅੱਗੇ ਦੇ ਸਿਗਨਲ", bn: "সামনের সংকেত" })}</span>
      <div className="sig-posts">
        {next.map((s, j) => {
          const v = s.maxKmh?.[cab.kind];
          return (
            <div key={s.blockId} className={`sig-post ${s.state}`}>
              <span className="lamp" aria-hidden="true" />
              <b>{v ?? (s.state === "hold" ? "—" : "")}</b>
              <span className="deva">{j === 0 ? (L(lang, { hi: "अभी", en: "now", pa: "ਹੁਣ", bn: "এখন" })) : `+${j} km`} · {LAMP_SAY[s.state][lang]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const ZONE_ICON = { school: "🏫", market: "🛒", village: "🏘", curve: "↪" } as const;
const ZONE_NAME: Record<"school" | "market" | "village" | "curve", Record<Lang, string>> = {
  school: { hi: "स्कूल", en: "School", pa: "ਸਕੂਲ", bn: "স্কুল" },
  market: { hi: "बाज़ार", en: "Market", pa: "ਬਾਜ਼ਾਰ", bn: "বাজার" },
  village: { hi: "गाँव", en: "Village", pa: "ਪਿੰਡ", bn: "গ্রাম" },
  curve: { hi: "तीखा मोड़", en: "Sharp bend", pa: "ਤਿੱਖਾ ਮੋੜ", bn: "তীক্ষ্ণ বাঁক" },
};

/**
 * The in-cab road sign: what kind of zone, how far (500 m → 200 m → in it), and the two limits,
 * light and heavy, as a gantry would show them. This is signage on a road that has none.
 */
function ZoneSign({ z, kind, lang }: { z: NonNullable<CabState["zone"]>; kind: CabState["kind"]; lang: Lang }) {
  const heavy = kind === "truck" || kind === "bus" || kind === "tractor";
  const stage = z.distanceM <= 0 ? 2 : z.distanceM <= 200 ? 1 : 0;
  const steps = ["500 m", "200 m", L(lang, { hi: "ज़ोन में", en: "In zone", pa: "ਜ਼ੋਨ ਵਿੱਚ", bn: "জোনে" })];
  return (
    <div className={`zone-sign ${z.kind}`} role="status" aria-label={`${ZONE_NAME[z.kind].en} ${z.distanceM > 0 ? `in ${z.distanceM} m` : "here"}`} data-zone-stage={stage}>
      <span className="zs-icon" aria-hidden="true">{ZONE_ICON[z.kind]}</span>
      <div className="zs-mid">
        <b className="deva">{ZONE_NAME[z.kind][lang]}{z.distanceM > 0 ? ` · ${roundDist(z.distanceM)} m` : ""}</b>
        <div className="zs-steps">
          {steps.map((s, i) => <span key={i} className={i === stage ? "on" : i < stage ? "done" : ""}>{s}</span>)}
        </div>
        <small className="deva">{z.name}{z.source === "example" ? " · example zone" : z.source === "osm" ? " · OpenStreetMap" : ""}</small>
      </div>
      <div className="zs-limits">
        <span className={!heavy ? "me" : ""}>🚗 <b>{z.carKmh}</b></span>
        <span className={heavy ? "me" : ""}>🚚 <b>{z.heavyKmh}</b></span>
      </div>
    </div>
  );
}

/**
 * Why this speed, in one line: the driver (and a judge) can see what the number rests on,
 * and when it rests on nothing live.
 */
function Basis({ msg, cab, lang }: { msg: CabMessage; cab: CabState; lang: Lang }) {
  const s = cab.signal;
  const n = s?.evidence.length ?? 0;
  let text = "";
  if (msg.state === "tail") return null; // the tail-light message already says why
  if (cab.zone && msg.maxKmh === cab.zone.kmh)
    text = L(lang, { hi: "ज़ोन की तय सीमा", en: "Fixed zone limit", pa: "ਜ਼ੋਨ ਦੀ ਤੈਅ ਸੀਮਾ", bn: "জোনের নির্দিষ্ট সীমা" }) + (cab.nightUnlit && cab.zone.kind !== "curve" ? L(lang, { hi: " · रात की सीमा", en: " · night limit", pa: " · ਰਾਤ ਦੀ ਸੀਮਾ", bn: " · রাতের সীমা" }) : "");
  else if ((msg.state === "slow" || msg.state === "danger" || msg.state === "hold") && s?.visM != null && n === 0)
    text = L(lang, { hi: `दृश्यता ≈ ${s.visM} m (मौसम और रास्ते की ख़बरों से, ड्राइवर रिपोर्ट नहीं) → उतनी दूरी में रुक सकें`, en: `Visibility ≈ ${s.visM} m (from weather and road notes, no driver report yet) → you can stop within sight`, pa: `ਦਿੱਖ ≈ ${s.visM} m (ਮੌਸਮ ਅਤੇ ਸੜਕ ਦੀਆਂ ਖ਼ਬਰਾਂ ਤੋਂ) → ਓਨੀ ਦੂਰੀ ਵਿੱਚ ਰੁਕ ਸਕੋ`, bn: `দৃশ্যমানতা ≈ ${s.visM} m (আবহাওয়া ও রাস্তার খবর থেকে) → দেখার মধ্যে থামতে পারবেন` });
  else if ((msg.state === "slow" || msg.state === "danger" || msg.state === "hold") && s?.visM != null)
    text = L(lang, { hi: `दृश्यता ≈ ${s.visM} m (${n} रिपोर्ट) → उतनी दूरी में रुक सकें`, en: `Visibility ≈ ${s.visM} m (${n} report${n === 1 ? "" : "s"}) → you can stop within sight`, pa: `ਦਿੱਖ ≈ ${s.visM} m (${n} ਰਿਪੋਰਟ) → ਓਨੀ ਦੂਰੀ ਵਿੱਚ ਰੁਕ ਸਕੋ`, bn: `দৃশ্যমানতা ≈ ${s.visM} m (${n}টি রিপোর্ট) → দেখার মধ্যে থামতে পারবেন` });
  else if (msg.state === "danger")
    text = L(lang, { hi: `आगे रुकी गाड़ी (${n} रिपोर्ट)`, en: `Stopped vehicle ahead (${n} report${n === 1 ? "" : "s"})`, pa: `ਅੱਗੇ ਰੁਕੀ ਗੱਡੀ (${n} ਰਿਪੋਰਟ)`, bn: `সামনে থেমে থাকা গাড়ি (${n}টি রিপোর্ট)` });
  else if (msg.state === "nodata" && msg.maxKmh)
    text = L(lang, { hi: "कोई रिपोर्ट नहीं, धुंध की चेतावनी: 75 m में रुक सकें", en: "No report, fog watch on: you can stop within 75 m", pa: "ਕੋਈ ਰਿਪੋਰਟ ਨਹੀਂ, ਧੁੰਦ ਦੀ ਚੇਤਾਵਨੀ: 75 m ਵਿੱਚ ਰੁਕ ਸਕੋ", bn: "কোনো রিপোর্ট নেই, কুয়াশা সতর্কতা: 75 m-এর মধ্যে থামতে পারবেন" });
  else if (msg.state === "nodata")
    text = L(lang, { hi: "इस km का ताज़ा डेटा नहीं: सिर्फ़ तय सीमा और ज़ोन नियम", en: "No live data for this km: posted limit and zone rules only", pa: "ਇਸ km ਦਾ ਤਾਜ਼ਾ ਡਾਟਾ ਨਹੀਂ: ਸਿਰਫ਼ ਤੈਅ ਸੀਮਾ ਅਤੇ ਜ਼ੋਨ ਨਿਯਮ", bn: "এই km-এর লাইভ তথ্য নেই: শুধু নির্দিষ্ট সীমা ও জোন নিয়ম" });
  if (cab.nightUnlit && (msg.state === "clear" || msg.state === "nodata" || (cab.zone && msg.maxKmh === cab.zone.kmh))) {
    const b = lowBeamKmh(cab.kind);
    const rep = cab.nightUnlitWhy === "reported";
    text = (text ? text + " · " : "") + L(lang, { hi: rep ? "(अंधेरी बताई गई) " : "(गाँव की सड़क, नक़्शे में स्ट्रीट लाइट नहीं) ", en: rep ? "(reported unlit) " : "(rural road; OpenStreetMap maps no street lights here) ", pa: "", bn: "" }) + L(lang, { hi: `🌙 बिना रोशनी की सड़क: लो-बीम ≈ ${LOW_BEAM_M} m, उसमें रुकने को ≤ ${b}`, en: `🌙 Unlit road: low beams ≈ ${LOW_BEAM_M} m; to stop inside them ≤ ${b} km/h`, pa: `🌙 ਬਿਨਾਂ ਰੋਸ਼ਨੀ ਸੜਕ: ਲੋ-ਬੀਮ ≈ ${LOW_BEAM_M} m, ਉਸ ਵਿੱਚ ਰੁਕਣ ਲਈ ≤ ${b}`, bn: `🌙 আলোহীন রাস্তা: লো-বিম ≈ ${LOW_BEAM_M} m, তার মধ্যে থামতে ≤ ${b}` });
  }
  if (!text) return null;
  return <div className="basis deva" data-basis>{text}</div>;
}
