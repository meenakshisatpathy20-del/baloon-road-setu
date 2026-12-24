import { useEffect, useState, type ReactNode } from "react";

/** /pitch: the presentation lives inside the prototype. Arrow keys or click to move; F for full screen. */

const C = { bg: "#0b1220", card: "#121c33", line: "#23345a", ink: "#e8eefc", dim: "#9fb0d0", hi: "#ffb020", red: "#ff4d3d", green: "#3ecf8e", blue: "#7aa2ff" };

function Big({ n, label, color = C.hi }: { n: string; label: string; color?: string }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 18, padding: "22px 26px", flex: 1, minWidth: 220 }}>
      <div style={{ fontSize: 54, fontWeight: 800, color, lineHeight: 1.05 }}>{n}</div>
      <div style={{ fontSize: 19, color: C.dim, marginTop: 8 }}>{label}</div>
    </div>
  );
}

function Box({ title, children, color = C.blue }: { title: string; children?: ReactNode; color?: string }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderTop: `4px solid ${color}`, borderRadius: 14, padding: "14px 18px", flex: 1, minWidth: 180 }}>
      <div style={{ fontSize: 21, fontWeight: 800 }}>{title}</div>
      {children && <div style={{ fontSize: 16, color: C.dim, marginTop: 6, lineHeight: 1.45 }}>{children}</div>}
    </div>
  );
}

const Row = ({ children, gap = 18 }: { children: ReactNode; gap?: number }) => <div style={{ display: "flex", gap, flexWrap: "wrap", alignItems: "stretch" }}>{children}</div>;
const Arrow = () => <div style={{ textAlign: "center", fontSize: 30, color: C.dim, margin: "6px 0" }}>↓</div>;
const Kicker = ({ children }: { children: ReactNode }) => <div style={{ color: C.hi, fontWeight: 800, letterSpacing: 2, fontSize: 16, textTransform: "uppercase", marginBottom: 10 }}>{children}</div>;
const H = ({ children }: { children: ReactNode }) => <h1 style={{ fontSize: 52, margin: "0 0 22px", lineHeight: 1.1 }}>{children}</h1>;

const go = (p: string) => window.open(p, "_blank");

const SLIDES: { name: string; body: ReactNode }[] = [
  {
    name: "Introduction",
    body: (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "100%" }}>
        <Kicker>Baloon National Hackathon 2.0 · Smartify the Physical World</Kicker>
        <div style={{ fontSize: 120, fontWeight: 800, lineHeight: 1 }}>Road<span style={{ color: C.hi }}>Setu</span></div>
        <div style={{ fontSize: 40, margin: "18px 0 8px" }}>जहाँ नज़र रुके, वहाँ सेतु देखे।</div>
        <div style={{ fontSize: 28, color: C.dim }}>Where your sight ends, Setu sees for you.</div>
        <div style={{ fontSize: 30, marginTop: 44, maxWidth: 1150, lineHeight: 1.4 }}>
          A live safety signal for <b style={{ color: C.hi }}>every kilometre</b> of road, on the <b>sign</b>, in the <b>cab</b> in Hindi, in the <b>fleet's tracker</b>, and as a <b>public alert</b>.
        </div>
        <div style={{ fontSize: 22, color: C.dim, marginTop: 40 }}>Meenakshi Satpathy · BIT Mesra · built solo · live on AWS</div>
      </div>
    ),
  },
  {
    name: "Problem",
    body: (
      <>
        <Kicker>The problem</Kicker>
        <H>
          The speed sign says <span style={{ color: C.hi }}>100</span>. A car has stopped 300 m ahead in fog.
          <br />
          <span style={{ color: C.dim, fontSize: 40 }}>Nobody tells the truck.</span>
        </H>
        <Row>
          <Big n="70.4%" label="of road deaths linked to over-speeding" color={C.red} />
          <Big n="44,114" label="died in rear-end crashes, the largest type" color={C.red} />
          <Big n="17,015" label="died in fog and mist, up 12.6% in a year" color={C.red} />
        </Row>
        <div style={{ fontSize: 15, color: C.dim, margin: "8px 0 26px" }}>Source: MoRTH, Road Accidents in India</div>
        <Row>
          <Box title="16 Dec 2025, Yamuna Expressway" color={C.red}>Cars, then buses, drove into a crash they could not see in fog. <b style={{ color: C.ink }}>13 people died.</b> The cars ahead had braked; toll staff saw the fog. The road "knew".</Box>
          <Box title="Today's answer: a VMS gantry" color={C.hi}><b style={{ color: C.ink }}>₹50 lakh – ₹1 crore each</b>, at a few points only. Most highways and almost all rural roads will never get one.</Box>
        </Row>
      </>
    ),
  },
  {
    name: "Solution",
    body: (
      <>
        <Kicker>The solution</Kicker>
        <H>Make the road we already have smart.</H>
        <Row>
          <Box title="📱 Drivers' phones" color={C.green}>braking, voice reports</Box>
          <Box title="🧑‍✈️ Toll staff, patrols" color={C.green}>trusted reports</Box>
          <Box title="✉️ Roadside posts" color={C.green}>one SMS, a dhaba owner</Box>
          <Box title="📡 Smart boards" color={C.green}>heartbeat every poll</Box>
        </Row>
        <Arrow />
        <div style={{ background: "#1b2a4a", border: `2px solid ${C.hi}`, borderRadius: 16, padding: "16px 22px", fontSize: 22 }}>
          <b style={{ color: C.hi }}>One rule engine, every 1 km block</b> (like railway block signals): a safe speed for <b>cars</b> and for <b>trucks</b>, from what drivers can see and how far they need to stop. Trust levels, evidence that expires, a human approves public alerts.
        </div>
        <Arrow />
        <Row>
          <Box title="🪧 Smart signboard" color={C.hi}>ESP32 on the pole, ₹10–15k. Fail-safe: no fresh data → DRIVE WITH CARE</Box>
          <Box title="🗣️ Cab voice, Hindi" color={C.hi}>no install, voice-first, works offline</Box>
          <Box title="🚚 Fleet API" color={C.hi}>10 paise a lookup, paid over UPI</Box>
          <Box title="📢 Public alert" color={C.hi}>only after an officer approves</Box>
        </Row>
        <div style={{ fontSize: 20, marginTop: 18, color: C.dim }}>
          <b style={{ color: C.green }}>Fleets pay, careful drivers earn</b> FASTag credit. Drivers never pay for a warning.
        </div>
      </>
    ),
  },
  {
    name: "Architecture",
    body: (
      <>
        <Kicker>Technical architecture</Kicker>
        <H>One signal, four outputs, never in disagreement.</H>
        <Row>
          <div style={{ flex: 1.3, minWidth: 420 }}>
            <Box title="RoadSetu server · Node.js + TypeScript" color={C.blue}>
              HTTP + WebSocket · rule engine (packages/brain) · trust and evidence expiry · human approval gate and audit log · fleet API with UPI and HMAC-SHA256 callbacks · FASTag rewards from the server's own trip record · offline-queue sync (≤10 min old, ≤5 km away, once only)
            </Box>
            <div style={{ height: 14 }} />
            <Row gap={14}>
              <Box title="Web app" color={C.green}>React + Vite · cab, control room, boards, fleet</Box>
              <Box title="Firmware" color={C.green}>ESP32 + OLED + RGB LED · Wokwi</Box>
            </Row>
            <div style={{ height: 14 }} />
            <Row gap={14}>
              <Box title="Hosting" color={C.hi}>AWS EC2 Mumbai · HTTPS · auto-deploys from GitHub</Box>
              <Box title="AI, kept in its place" color={C.hi}>small local model drafts and triages Hinglish; rules decide speeds</Box>
            </Row>
          </div>
          <div style={{ flex: 1, minWidth: 360 }}>
            <Box title="What a board receives: ~50 bytes" color={C.red}>
              <div style={{ fontFamily: "monospace", fontSize: 19, color: C.ink, background: "#0f1a30", padding: "10px 12px", borderRadius: 8, margin: "8px 0" }}>DANGER|20|20|STOPPED VEHICLE 0.6 KM|ff4d3d|2|bbe26d54</div>
              state · car km/h · truck km/h · text · colour · next poll · frame id. No JSON: works on 2G.
            </Box>
            <div style={{ height: 14 }} />
            <Box title="Proof it works" color={C.green}>
              98 server tests pass · network-kill test: offline detected in ~39 ms, saved report applied 36–45 ms after reconnect, 0 left pending
            </Box>
            <div style={{ height: 14 }} />
            <Box title="Built in this hackathon" color={C.blue}>smart signboard + firmware · UPI fleet API · FASTag rewards + leaderboard · offline queue. (The signal engine came before.)</Box>
          </div>
        </Row>
      </>
    ),
  },
  {
    name: "Feasibility",
    body: (
      <>
        <Kicker>Feasibility, scale and impact</Kicker>
        <H>Cheap enough for every road. Pays for itself.</H>
        <Row>
          <Big n="₹10–15k" label="per smart board, vs ₹50 lakh+ per gantry" color={C.green} />
          <Big n="10 paise" label="per fleet lookup, paid over UPI" />
          <Big n="₹54,000/mo" label="from 300 trucks: runs boards and servers for ~40 km" />
        </Row>
        <div style={{ height: 20 }} />
        <Row>
          <Box title="Scales" color={C.blue}>Any road with an OpenStreetMap line, one rule everywhere. One small server per district.</Box>
          <Box title="Evidence" color={C.green}>Fog speed advice on gantries: Dutch A16 speeds −8 to −10 km/h; I-77 Virginia low-visibility crashes halved. Our −63% severe impacts is <b style={{ color: C.ink }}>from simulation</b>.</Box>
          <Box title="Honest scope" color={C.red}>Vehicles, board hardware, UPI and FASTag are simulated or sandboxed, and labelled. Code, tests and the AWS server are real.</Box>
        </Row>
        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: "14px 20px", marginTop: 18, fontSize: 21 }}>
          <b style={{ color: C.hi }}>Next:</b> two real boards on one fog stretch with a toll plaza, and a winter pilot with one school-van fleet on a live payment gateway.
        </div>
      </>
    ),
  },
  {
    name: "Live demo",
    body: (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "100%" }}>
        <Kicker>Live prototype demonstration</Kicker>
        <H>Let me show you it working.</H>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 18, marginTop: 10 }}>
          {[
            ["1", "🏛️ Control room", "fog replay, 1 km blocks, human approval", "/control"],
            ["2", "🪧 Smart boards", "step down to the hazard, cut power", "/board"],
            ["3", "🚚 Fleet API", "402 → pay ₹10 over UPI → 200", "/fleet"],
            ["4", "🗣️ Driver's cab", "Hindi warning, offline, FASTag reward", "/cab"],
            ["5", "💻 Code", "GitHub: README, tests, firmware", "https://github.com/meenakshisatpathy20-del/baloon-road-setu"],
          ].map(([n, t, d, href]) => (
            <button key={n} onClick={(e) => { e.stopPropagation(); go(href); }}
              style={{ textAlign: "left", background: C.card, color: C.ink, border: `1px solid ${C.line}`, borderLeft: `5px solid ${C.hi}`, borderRadius: 14, padding: "18px 20px", cursor: "pointer", font: "inherit" }}>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{t}</div>
              <div style={{ fontSize: 18, color: C.dim, marginTop: 6 }}>{d}</div>
            </button>
          ))}
        </div>
        <div style={{ fontSize: 22, color: C.dim, marginTop: 40 }}>
          {location.host} · Thank you. Questions welcome.
        </div>
      </div>
    ),
  },
];

export function Pitch() {
  const [i, setI] = useState(() => Math.max(0, Math.min(SLIDES.length - 1, Number(location.hash.slice(1)) - 1 || 0)));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); setI((x) => Math.min(SLIDES.length - 1, x + 1)); }
      if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
      if (e.key === "f" || e.key === "F") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => { history.replaceState(null, "", `#${i + 1}`); document.title = `RoadSetu · ${SLIDES[i].name}`; }, [i]);
  return (
    <div onClick={(e) => setI((x) => (e.clientX < window.innerWidth / 4 ? Math.max(0, x - 1) : Math.min(SLIDES.length - 1, x + 1)))}
      style={{ position: "fixed", inset: 0, background: `radial-gradient(ellipse at 20% 0%, #1b2a4a 0%, ${C.bg} 60%)`, color: C.ink, fontFamily: '"Noto Sans","Noto Sans Devanagari",system-ui,sans-serif', overflow: "hidden", userSelect: "none" }}>
      <div style={{ position: "absolute", top: 22, left: 40, right: 40, display: "flex", alignItems: "center", gap: 14, fontSize: 18 }}>
        <b style={{ fontSize: 22 }}>Road<span style={{ color: C.hi }}>Setu</span></b>
        <span style={{ border: `1px solid ${C.hi}`, color: C.hi, borderRadius: 999, padding: "2px 12px", fontWeight: 700, fontSize: 14, letterSpacing: 1 }}>{i + 1} · {SLIDES[i].name.toUpperCase()}</span>
        <span style={{ marginLeft: "auto", color: C.green, fontSize: 15 }}>● live prototype</span>
      </div>
      <div key={i} style={{ position: "absolute", top: 80, bottom: 60, left: "5vw", right: "5vw", animation: "pitchIn .35s ease-out" }}>{SLIDES[i].body}</div>
      <div style={{ position: "absolute", bottom: 22, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 10 }}>
        {SLIDES.map((s, k) => (
          <span key={s.name} onClick={(e) => { e.stopPropagation(); setI(k); }} title={s.name}
            style={{ width: k === i ? 34 : 12, height: 12, borderRadius: 6, background: k === i ? C.hi : C.line, cursor: "pointer", transition: "all .2s" }} />
        ))}
      </div>
      <div style={{ position: "absolute", bottom: 20, right: 30, fontSize: 13, color: C.dim }}>← → to move · F full screen</div>
      <style>{`@keyframes pitchIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}
