import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { dirName, post, worldFromUrl } from "../api";
import { ensureSandbox, useTick, useWorld } from "../hooks";
import { Header, Link } from "../components/Header";
import { Snow } from "../components/Snow";
import { SnowHills, Snowflake } from "../components/WinterArt";
import { WinterScene } from "../components/WinterScene";
import { LivePhone } from "../components/LivePhone";
import { Legend, Strip } from "../components/Strip";
import { Loading } from "../components/Loading";
import { SpeedPoster } from "../components/SpeedPoster";
import { SeasonRoad } from "../components/SeasonRoad";


export function Landing() {
  const [world, setWorld] = useState(worldFromUrl());
  const { state } = useWorld(world);
  useTick(1000);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [steps, setSteps] = useState<{ atS: number; label: string }[]>([]);
  const [sc, setSc] = useState<{ cases: number; crew: { casesCorrect: number }; rules: { casesCorrect: number }; reconstructions?: { crew: { casesCorrect: number; cases: number } }; unsafeReachedDrivers: number } | null>(null);
  useEffect(() => { fetch("/api/scorecard").then((r) => (r.ok ? r.json() : null)).then(setSc).catch(() => {}); }, []);

  const cabUrl = `${location.origin}/cab?world=${world}`;
  useEffect(() => {
    QRCode.toDataURL(cabUrl, { margin: 1, width: 168, color: { dark: "#0B3D91" } }).then(setQr);
  }, [cabUrl]);

  const rural = state?.corridor.layout === "two_way";
  const SCENE_FROM = rural ? 4 : 122;
  const SCENE_TO = rural ? 16 : 134;

  async function runRural() {
    setBusy(true);
    setErr("");
    try {
      const { world: id, code } = await ensureSandbox(world, setWorld, "rural-sugar-belt");
      const r = await post<{ steps: { atS: number; label: string }[] }>("/api/scenario", { world: id, speed: 1, staffCode: code });
      setSteps(r.steps);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // /?road=rural (linked from the cab when a tractor is chosen) starts the rural night directly.
  useEffect(() => {
    if (new URLSearchParams(location.search).get("road") === "rural") runRural();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run() {
    setBusy(true);
    setErr("");
    try {
      const { world: id, code } = await ensureSandbox(world, setWorld, rural ? "yamuna-mathura" : undefined);
      const r = await post<{ steps: { atS: number; label: string }[] }>("/api/scenario", { world: id, speed: 1, staffCode: code });
      setSteps(r.steps);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const done = state?.scenario ?? [];
  const latest = done[done.length - 1];
  const simCount = state?.vehicles.filter((v) => v.simulated).length ?? 0;

  return (
    <>
      <Header
        right={
          <>
            <span className="pill">
              ● Live ·{" "}
              {world === "public"
                ? state?.replay
                  ? `public world · next replay in ${Math.max(0, Math.ceil((state.replay.startedAt + state.replay.everyMs - Date.now()) / 1000))} s`
                  : "public world"
                : `your sandbox ${world}`}
            </span>
            {simCount > 0 && <span className="pill sim">🎭 {simCount} simulated vehicles</span>}
          </>
        }
      />
      <section className="hero">
        <Snow density={60} />
        <SnowHills />
        <div className="hero-grid">
          <div>
            <p className="eyebrow">
              <span aria-hidden="true">🛣️ </span>Safer speeds on rural roads and highways · every season: fog, rain, ice, snow, dust, night{" "}
              <span style={{ verticalAlign: "-2px" }}><Snowflake size={15} /></span>
            </p>
            <h1 className="deva">जहाँ नज़र रुके, वहाँ सेतु देखे।</h1>
            <p className="en">Signals like trains and planes have, for the road. The signboard speaks inside your cab: the safe speed for this kilometre, now.</p>
            <div className="who-row" aria-label="Who it protects">
              {["🚗", "🏍️", "🚚", "🚌", "🚜", "🚐", "🧒", "🚶"].map((e, i) => <span key={i} style={{ animationDelay: `${i * 80}ms` }}>{e}</span>)}
            </div>
            <div className="paths" role="group" aria-label="Choose a scenario">
              <button className="path rural" onClick={runRural} disabled={busy} data-path="rural">
                <span className="path-k">🚜 Every night, all year</span>
                <b>Rural road at night</b>
                <span>Shamli → Muzaffarnagar · unlit tractor, mandi zone, bends</span>
              </button>
              <button className="path fog" onClick={run} disabled={busy} data-path="fog">
                <span className="path-k">❄ Winter fog mode</span>
                <b>Foggy crash replay</b>
                <span>Yamuna Expressway · 16 Dec 2025, km 127</span>
              </button>
            </div>
            <div className="roles-cta">
              <Link to={`/cab?world=${world}`} className="btn small">📱 Be the driver · Setu Cab</Link>
              <Link to={`/control?world=${world}`} className="btn small ghost">🖥 Be the authority · Setu Control</Link>
            </div>
            {err && <p style={{ color: "var(--stop)", fontSize: 13 }}>{err}</p>}
            <div className="story">
              <b>16 Dec 2025, 4:30 am · Yamuna Expressway km 127.</b> Buses drove into a crash they could not see in fog. 13 died. Nobody behind was warned.
            </div>
            <div className="stat-row">
              <div><b>70.4%</b><span>of road deaths linked to speeding</span></div>
              <div><b>17,015</b><span>killed in fog (MoRTH)</span></div>
              <div><b>1 km</b><span>a live safe speed for every block</span></div>
            </div>
            <div className="qr">
              {qr && <img src={qr} width={84} height={84} alt="QR code to open the cab screen on your phone" />}
              <span>
                <b style={{ color: "var(--ink)" }}>Scan to be a driver in this sandbox.</b>
                <br />
                Your phone becomes the cab screen, on the same live signals.
                <br />
                <Link to={`/cab?world=${world}`}>or open the cab here →</Link>
              </span>
            </div>
          </div>
          <div className="scene-wrap">
            <WinterScene key={state?.corridor.id} state={state} kmFrom={SCENE_FROM} kmTo={SCENE_TO} dir={state?.corridor.demoDir ?? "up"} />
            <LivePhone world={world} />
            <div className="scene-legend" style={{ right: "auto", left: 12 }} aria-hidden="true">
              <b style={{ fontSize: 12 }}>Live · km {SCENE_FROM}–{SCENE_TO} towards {dirName(state?.corridor, state?.corridor.demoDir ?? "up")}</b>
              <span><span className="dot" style={{ background: "var(--go)" }} />Clear</span>
              <span><span className="dot" style={{ background: "var(--slow)" }} />Slow</span>
              <span><span className="dot" style={{ background: "var(--stop)" }} />Danger ahead</span>
              <span><span className="dot" style={{ background: "var(--hold)" }} />Hold</span>
              <span><span className="dot" style={{ background: "#98a2b3" }} />No fresh data</span>
              <span><span className="dot" style={{ background: "#ff9933" }} />Your phone</span>
            </div>
            <div className="scene-caption with-phone">
              {latest ? <span className="step">{latest}</span> : <span className="step">Each gantry lamp is a live block signal. Press ▶ to replay a foggy morning.</span>}
              <span className="pill sim">{rural ? "Simulated replay · Shamli–Muzaffarnagar highway (real road, example zones)" : "Simulated replay · Lucknow airport fog curve, 16 Dec 2025"}</span>
            </div>
          </div>
        </div>
      </section>
      <section className="section smartify" style={{ paddingBottom: 0 }}>
        <p className="eyebrow">Smartify the physical world · new</p>
        <div className="smartify-grid">
          <a className="card smartify-card" href="/board" data-go="board">
            <span className="smartify-ico">📟</span>
            <b>Smart signboard</b>
            <span>An ESP32 on the pole shows the live safe speed for cars and trucks. Cut its power: the control room sees it go offline.</span>
          </a>
          <a className="card smartify-card" href="/fleet" data-go="fleet">
            <span className="smartify-ico">💳</span>
            <b>Fleet API over UPI</b>
            <span>Transporters pay 10 paise per live speed. 402 when empty, top up by UPI, signed callback, ledger.</span>
          </a>
          <a className="card smartify-card" href="/cab?world=public" data-go="fastag">
            <span className="smartify-ico">🏷️</span>
            <b>FASTag rewards</b>
            <span>Drive within the safe speed and earn cashback to your FASTag, from the server's own record of the trip.</span>
          </a>
        </div>
        <p className="note">Sandboxes, disclosed: the boards are simulated nodes and the Wokwi ESP32; no money moves.</p>
      </section>

      <section className="section">
        <p className="eyebrow">Two ideas, one system: signals like trains and planes have, and the signboard inside your cab</p>
        <div className="screens three" style={{ marginBottom: 22 }}>
          {[
            ["🚆", "Block signals, like railways", "1 km blocks: green, yellow, red, purple. A crash turns the blocks behind it red."],
            ["✈️", "Reports, like aviation", "“Kitni door tak dikh raha hai?” One answer, a second driver confirms."],
            ["🪧", "The signboard comes to you", "A tone, then one Hindi sentence for your kilometre."],
          ].map(([icon, h, p]) => (
            <div key={h} className="card screen-card idea-card">
              <div style={{ fontSize: 34 }} aria-hidden="true">{icon}</div>
              <h3>{h}</h3>
              <p>{p}</p>
            </div>
          ))}
        </div>
        <div className="compare card">
          <b>What exists today, and what it misses</b>
          <ul>
            <li><b>Fog signboards:</b> a few fixed poles. <span>→ every km, spoken in the cab</span></li>
            <li><b>Map apps:</b> unconfirmed reports, no speed. <span>→ confirmed, a speed per vehicle, an expiry</span></li>
            <li><b>In-car signage:</b> new cars only. <span>→ any phone; basic phones by SMS</span></li>
          </ul>
        </div>
        <p className="eyebrow" style={{ marginTop: 26 }}>AI senses, forecasts and proposes; physics and a person decide</p>
        <div className="screens three ai-row">
          {[
            ["📷", "Camera reads the fog", "Point the phone at the road; it gives metres of visibility.", "Computer vision", "30–400 m", "on synthetic fog"],
            ["🌫️", "Fog forecast, 3 h ahead", "Learned from 7 winters of airport weather.", "Machine learning", "AUC 0.96", "85% of fog onsets caught"],
            ["🤖", "Setu Crew: 4 AI agents", "Read weather and people's words, place the hazard, check each other.", "AI agents · Azure OpenAI", sc ? `${sc.crew.casesCorrect}/${sc.cases}` : "—", sc ? `right · rules alone ${sc.rules.casesCorrect} · ${sc.unsafeReachedDrivers} unsafe` : "AI Scorecard"],
          ].map(([icon, h, p, tag, big, small]) => (
            <div key={h} className="card screen-card idea-card ai-card">
              <div className="ai-icon" aria-hidden="true">{icon}</div>
              <h3>{h}</h3>
              <div className="ai-big"><b>{big}</b><span>{small}</span></div>
              <p>{p}</p>
              <span className="ai-tag">{tag}</span>
            </div>
          ))}
        </div>
        <p className="eyebrow" style={{ marginTop: 26 }}>One road, every season</p>
        <SeasonRoad />
        <p className="eyebrow" style={{ marginTop: 26 }}>Every vehicle, every season: the speed only goes down</p>
        <SpeedPoster />
        <p className="eyebrow" style={{ marginTop: 26 }}>Every kind of road</p>
        <div className="card road-kinds" style={{ padding: 16 }}>
          <div className="chips">
            {[
              ["🛣️", "Expressway", "fog pile-ups"],
              ["🌾", "Village road", "tractors, mandi, schools"],
              ["🏔️", "Hill", "snow, black ice"],
              ["⛰️", "Ghat", "monsoon, slips"],
              ["🏜️", "Desert", "dust storms"],
              ["🕳️", "Broken road", "potholes, kachchi"],
            ].map(([i, h, p]) => (
              <span key={h} className="road-kind"><span className="rk-icon" aria-hidden="true">{i}</span><b>{h}</b><span className="note">{p}</span></span>
            ))}
          </div>
        </div>
        <p className="eyebrow" style={{ marginTop: 26 }}>Why drivers can trust the signal</p>
        <div className="screens three">
          {[
            ["🟢", "Green needs someone who can see", "Moving traffic alone never turns fog green."],
            ["👥", "Two reports, not one", "One voice makes it yellow; a second confirms."],
            ["⏱", "Alerts expire", "Only a person extends them."],
          ].map(([icon, h, p]) => (
            <div key={h} className="card screen-card">
              <div style={{ fontSize: 30 }} aria-hidden="true">{icon}</div>
              <h3>{h}</h3>
              <p>{p}</p>
            </div>
          ))}
        </div>
        <nav className="screen-links" aria-label="Screens for road staff and the control room">
          {[
            ["/control", "Setu Control", "control room"],
            ["/cab", "Setu Cab", "driver"],
            ["/reporter", "Setu Reporter", "toll staff, patrol"],
            ["/feed", "Setu Feed", "signboards, map apps, alerts"],
          ].map(([to, h, who]) => (
            <Link key={to} to={`${to}?world=${world}`} className="screen-link">
              <b>{h}</b> <span>{who}</span> →
            </Link>
          ))}
        </nav>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="card" style={{ padding: 20 }}>
          <div className="chips" style={{ justifyContent: "space-between", marginBottom: 10 }}>
            <b style={{ color: "var(--navy)" }}>Block signals, km {state?.corridor.kmStart ?? 95}–{state?.corridor.kmEnd ?? 155}, both carriageways</b>
            <Legend />
          </div>
          {state ? <Strip state={state} kmFrom={state.corridor.kmStart} kmTo={state.corridor.kmEnd} /> : <Loading label="Connecting to the live road…" />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 8, marginTop: 14 }}>
            {(steps.length ? steps : []).map((s) => {
              const ok = done.includes(s.label);
              return (
                <div key={s.label} className="note" style={{ opacity: ok ? 1 : 0.45 }}>
                  {ok ? "✅" : "⏳"} {s.label}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <p className="eyebrow">What is real here</p>
        <div className="truth">
          <div><b style={{ color: "var(--go)" }}>Real</b>Signal rules, trust checks, stopping-distance physics, the road lines and GPS (OpenStreetMap), the camera estimator, the fog forecaster on real airport data, the agent's tools, live updates, alerts that survive a restart. All tested.</div>
          <div><b style={{ color: "var(--hold)" }}>Simulated 🎭</b>The fleet of vehicles and the foggy morning. The fog curve is the real Lucknow airport record of 16 Dec 2025, placed on this stretch.</div>
          <div><b style={{ color: "var(--blue)" }}>Evidence</b>MoRTH 2025: 17,015 fog deaths (+12.6%); rear-end crashes 44,114 deaths (+17.9%); over-speeding in 70.4% of deaths.</div>
          <div><b style={{ color: "var(--muted)" }}>Not yet</b>A pilot with NHAI or a state police control room. Real drivers' trip answers are counted apart from the simulation in Setu Control, ready for that pilot.</div>
        </div>
        <p className="note" style={{ marginTop: 18 }}>
          Research prototype. Advisory only: RoadSetu never replaces road signs, police instructions or the driver's judgement. Built by Meenakshi Satpathy.{" "}
          <Link to="/method">How it works and where it fails →</Link>
        </p>
      </section>
    </>
  );
}
