import { useEffect, useState } from "react";
import { get, STATE_LABEL, type Dir } from "../api";
import { Header, Link } from "../components/Header";
import { useTick } from "../hooks";
import { Loading } from "../components/Loading";

/**
 * The page behind a public alert's link: what a person sees when a relative forwards the alert
 * on WhatsApp an hour later. It shows the alert with its deadline while it is active. At the
 * deadline it says "expired" and nothing else from the old alert, then shows the same stretch as
 * it is right now. A road warning that outlives its deadline is worse than none.
 */

interface View {
  world: string;
  corridor: { id: string; name: string; shortName?: string; dirNames?: Record<Dir, string> };
  status: "active" | "expired";
  alert: {
    id: string;
    zone: { dir: Dir; state: "danger" | "hold"; kmFrom: number; kmTo: number; maxKmh: number | null };
    revision: number;
    sentAt: number;
    updatedAt: number;
    expires: number;
    sms: string;
    history: { at: number; revision: number; what: string }[];
    withdrawnAt?: number;
  };
  live: { kmFrom: number; kmTo: number; state: string; maxKmh: Record<string, number | null> | null; reason: string; dataAt: number | null }[];
  serverTime: number;
}

type Lang = "hi" | "en";

const T = {
  active: { hi: "चालू चेतावनी", en: "Active alert" },
  expired: { hi: "यह चेतावनी ख़त्म हो चुकी है", en: "This alert has expired" },
  danger: { hi: "खतरा आगे: वाहन रुका है", en: "Danger ahead: vehicle stopped" },
  hold: { hi: "बहुत कम दृश्यता (50 m से कम)", en: "Very low visibility (under 50 m)" },
  doDanger: (kmh: number | null) => ({
    hi: `गति ${kmh ?? 20} km/h तक कम करें, दूरी रखें। रुकना पड़े तो हैज़र्ड लाइट जलाएँ, सब लोग बाईं ओर से उतरकर रेलिंग के पीछे जाएँ।`,
    en: `Slow to ${kmh ?? 20} km/h and keep your distance. If you must stop: hazard lights on, everyone out by the left and behind the crash barrier.`,
  }),
  doHold: {
    hi: "कॉन्वॉय के साथ चलें। रुकना पड़े तो हैज़र्ड लाइट जलाएँ और सब लोग रेलिंग के पीछे जाएँ।",
    en: "Follow the convoy. If you must stop: hazard lights on, everyone out and behind the crash barrier.",
  },
  validUntil: { hi: "तक मान्य", en: "Valid until" },
  left: (m: number) => ({ hi: `${m} मिनट बाकी`, en: `${m} min left` }),
  expiredAt: { hi: "ख़त्म हुई", en: "Expired at" },
  withdrawn: { hi: "कंट्रोल रूम ने यह चेतावनी वापस ले ली", en: "The control room withdrew this alert" },
  withdrawnAt: { hi: "वापस ली गई", en: "Withdrawn at" },
  expiredNote: {
    hi: "यह पेज सिर्फ़ इस चेतावनी के बारे में था। पुरानी चेतावनी आगे न भेजें। सड़क अभी कैसी है, नीचे देखें।",
    en: "This page told you about this alert only. Please do not forward it. See below for the road right now.",
  },
  updated: (rev: number) => ({ hi: `संशोधन ${rev}`, en: `revision ${rev}` }),
  sameDeadline: { hi: "समय-सीमा नहीं बदली", en: "the deadline did not move" },
  now: { hi: "अभी इस हिस्से पर", en: "This stretch right now" },
  changed: { hi: "चेतावनी के बाद सड़क बदल गई है। नीचे की ताज़ा स्थिति मानें।", en: "The road has changed since this alert was issued. Go by the live state below." },
  nodataNote: { hi: "ताज़ा रिपोर्ट नहीं। इसका मतलब “साफ़” नहीं है।", en: "No fresh reports. That is not the same as clear." },
  evidence: (m: number) => ({ hi: `${m} मिनट पुरानी जानकारी`, en: `evidence ${m} min old` }),
  share: { hi: "समय-सीमा के साथ भेजें", en: "Share, with the deadline" },
  openCab: { hi: "Setu Cab में सड़क खोलें", en: "Open this road in Setu Cab" },
  history: { hi: "बदलाव", en: "What changed" },
  towards: (to: string) => ({ hi: `${to} की ओर`, en: `towards ${to}` }),
  notFound: {
    hi: "यह लिंक मान्य नहीं है, या डेमो वर्ल्ड बंद हो चुका है। चेतावनी न मिलना सड़क साफ़ होने का सबूत नहीं है।",
    en: "This link is not valid, or the demo world has closed. A missing alert is not proof that the road is clear.",
  },
  exercise: {
    hi: "अभ्यास (Exercise): यह प्रोटोटाइप SACHET से जुड़ा नहीं है; वाहन और समय सिम्युलेटेड हैं।",
    en: "Exercise: this prototype is not connected to SACHET; vehicles and times are simulated.",
  },
};

const ist = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });

export function Alert() {
  const q = new URLSearchParams(location.search);
  const world = q.get("world") ?? "public";
  const id = q.get("id") ?? "";
  const [lang, setLang] = useState<Lang>(q.get("lang") === "en" ? "en" : "hi");
  const [v, setV] = useState<View | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useTick(1000);

  useEffect(() => {
    let stop = false;
    const load = () =>
      get<View>(`/api/alert?world=${encodeURIComponent(world)}&id=${encodeURIComponent(id)}`)
        .then((x) => !stop && (setV(x), setFetchedAt(Date.now()), setErr(null)))
        .catch((e) => !stop && setErr((e as Error).message));
    load();
    const t = setInterval(load, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [world, id]);

  const t = (x: { hi: string; en: string }) => x[lang];
  const langToggle = (
    <div className="chips" role="group" aria-label="Language">
      <button className={`btn small ${lang === "hi" ? "" : "ghost"}`} aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>हिंदी</button>
      <button className={`btn small ${lang === "en" ? "" : "ghost"}`} aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
    </div>
  );

  if (err && !v)
    return (
      <>
        <Header right={langToggle} />
        <div className="section alert-page">
          <div className="alert-card gone" role="status">
            <h1>⚠ {lang === "hi" ? "चेतावनी नहीं मिली" : "Alert not found"}</h1>
            <p>{t(T.notFound)}</p>
          </div>
        </div>
      </>
    );
  if (!v)
    return (
      <>
        <Header right={langToggle} />
        <div className="section alert-page"><Loading rows={1} label={lang === "hi" ? "चेतावनी खुल रही है…" : "Opening the alert…"} /></div>
      </>
    );

  // The page clock follows the server's clock, so a replayed exercise expires on its own time.
  const now = v.serverTime + (Date.now() - fetchedAt);
  const a = v.alert;
  const z = a.zone;
  const to = v.corridor.dirNames?.[z.dir] ?? (z.dir === "up" ? "km ↑" : "km ↓");
  const road = v.corridor.shortName ?? v.corridor.name;
  const active = v.status === "active" && now < a.expires;
  const minsLeft = Math.max(0, Math.ceil((a.expires - now) / 60_000));
  const stillRed = v.live.some((s) => s.state === "danger" || s.state === "hold");
  const anyNoData = v.live.some((s) => s.state === "nodata");
  const shareText =
    lang === "hi"
      ? `RoadSetu: ${road} km ${z.kmFrom}–${z.kmTo} ${to} की ओर: ${t(z.state === "danger" ? T.danger : T.hold)}। ${ist(a.expires)} बजे तक मान्य। ताज़ा स्थिति: ${location.href}`
      : `RoadSetu: ${road} km ${z.kmFrom}–${z.kmTo} towards ${to}: ${t(z.state === "danger" ? T.danger : T.hold)}. Valid until ${ist(a.expires)} IST. Latest: ${location.href}`;

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "RoadSetu alert", text: shareText });
        return;
      } catch {
        /* the person closed the share sheet */
      }
    }
    await navigator.clipboard?.writeText(shareText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <>
      <Header right={langToggle} />
      <div className="section alert-page" lang={lang === "hi" ? "hi" : "en"}>
        {active ? (
          <div className={`alert-card ${z.state}`} role="alert" data-status="active">
            <div className="alert-k">● {t(T.active)} · {road}</div>
            <h1>{t(z.state === "danger" ? T.danger : T.hold)}</h1>
            <p className="alert-where">
              km {z.kmFrom}–{z.kmTo} · {t(T.towards(to))}
            </p>
            <p className="alert-do">{t(z.state === "danger" ? T.doDanger(z.maxKmh) : T.doHold)}</p>
            <div className="alert-deadline">
              <span>{t(T.validUntil)}</span>
              <b>{ist(a.expires)} IST</b>
              <span className="alert-left">{t(T.left(minsLeft))}</span>
            </div>
            {a.revision > 1 && (
              <p className="alert-rev">
                {lang === "hi" ? "अपडेट" : "Updated"} {ist(a.updatedAt)} · {t(T.updated(a.revision))}
                {!a.history.at(-1)!.what.startsWith("Extended") && <> · {t(T.sameDeadline)}</>}
              </p>
            )}
          </div>
        ) : (
          <div className="alert-card gone" role="status" data-status="expired">
            <div className="alert-k">{road} · km {z.kmFrom}–{z.kmTo} · {t(T.towards(to))}</div>
            <h1>{t(a.withdrawnAt ? T.withdrawn : T.expired)}</h1>
            <p className="alert-deadline">
              <span>{t(a.withdrawnAt ? T.withdrawnAt : T.expiredAt)}</span> <b>{ist(a.expires)} IST</b>
            </p>
            <p>{t(T.expiredNote)}</p>
          </div>
        )}

        <h2 className="alert-h">{t(T.now)}</h2>
        {active && !stillRed && <p className="alert-warn">{t(T.changed)}</p>}
        <ol className="alert-live">
          {v.live.map((s) => {
            const inZone = s.kmFrom >= z.kmFrom && s.kmTo <= z.kmTo;
            const age = s.dataAt ? Math.max(0, Math.round((now - s.dataAt) / 60_000)) : null;
            // Cars and heavy vehicles, as a sign would show them (not the tractor's own limit).
            const car = s.maxKmh?.car ?? null;
            const heavy = s.maxKmh?.truck ?? null;
            return (
              <li key={s.kmFrom} className={inZone ? "in-zone" : undefined}>
                <span className={`blk ${s.state}`} aria-hidden="true" />
                <span className="alert-km">km {s.kmFrom}–{s.kmTo}</span>
                <b>{STATE_LABEL[s.state]?.[lang] ?? s.state}</b>
                {car != null && (s.state === "danger" || s.state === "slow") && (
                  <span>
                    · 🚗 {car}
                    {heavy != null && heavy !== car ? ` · 🚚 ${heavy}` : ""} km/h
                  </span>
                )}
                <span className="note">{age != null ? `· ${t(T.evidence(age))}` : ""}</span>
              </li>
            );
          })}
        </ol>
        {anyNoData && <p className="note">⬜ {t(T.nodataNote)}</p>}

        <div className="chips" style={{ margin: "18px 0" }}>
          {active && (
            <button className="btn" onClick={share}>
              📤 {copied ? (lang === "hi" ? "कॉपी हो गया" : "Copied") : t(T.share)}
            </button>
          )}
          <Link to={`/cab?world=${encodeURIComponent(v.world)}`} className="btn ghost">🚗 {t(T.openCab)}</Link>
          <a className="btn ghost" href={`/api/cap?world=${encodeURIComponent(v.world)}&id=${encodeURIComponent(a.id)}`} target="_blank" rel="noreferrer">
            CAP 1.2 XML
          </a>
        </div>

        <details className="alert-hist">
          <summary>{t(T.history)} ({a.history.length})</summary>
          <ol>
            {a.history.map((h) => (
              <li key={h.revision}>
                {ist(h.at)} IST · {t(T.updated(h.revision))} · {h.what}
              </li>
            ))}
          </ol>
        </details>
        <p className="note">{t(T.exercise)}</p>
      </div>
    </>
  );
}
