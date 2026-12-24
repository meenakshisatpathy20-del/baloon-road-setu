import { useEffect, useRef, useState } from "react";
import { post, saveStaffCode, staffCode, worldFromUrl, type Dir, dirName } from "../api";
import { Header } from "../components/Header";
import { ensureSandbox, useTick, useWorld } from "../hooks";

type Source = "toll" | "patrol" | "phone_line";
const SOURCES: { id: Source; hi: string; en: string; trust: string }[] = [
  { id: "toll", hi: "टोल स्टाफ़", en: "Toll staff", trust: "High trust: changes the signal at once" },
  { id: "patrol", hi: "हाईवे पेट्रोल", en: "Highway patrol", trust: "High trust: the only source that can clear a danger" },
  { id: "phone_line", hi: "नागरिक / हेल्पलाइन", en: "Citizen or helpline call", trust: "Medium trust: shows a possible hazard; a second sender on another network, or staff, confirms it" },
];

const UNDO_S = 5;

/** Four big buttons. A report is held for 5 s so a mistaken tap can be undone before it goes out. */
export function Reporter() {
  const world = worldFromUrl();
  const { state } = useWorld(world);
  const [source, setSource] = useState<Source>("toll");
  const [km, setKm] = useState(149.8);
  const [dir, setDir] = useState<Dir>("down");
  const [pending, setPending] = useState<{ label: string; body: any; left: number } | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  const timer = useRef<number | null>(null);
  useTick(pending ? 250 : 60_000);
  const [code, setCode] = useState(() => staffCode(world));
  const isStaff = source !== "phone_line";
  const senderId = useRef(`${source}-${Math.random().toString(36).slice(2, 6)}`);

  useEffect(() => {
    senderId.current = `${source}-${Math.random().toString(36).slice(2, 6)}`;
  }, [source]);

  function queue(label: string, body: any) {
    if (timer.current) clearTimeout(timer.current);
    const at = Date.now() + UNDO_S * 1000;
    const where = { world, source, km, dir, senderId: senderId.current, staffCode: isStaff ? code : undefined };
    if (isStaff && code) saveStaffCode(world, code);
    setPending({ label, body, left: at });
    timer.current = window.setTimeout(() => {
      setPending(null);
      post("/api/reports", { ...where, ...body })
        .then(() => setSent((s) => [`${new Date().toLocaleTimeString()} · ${label} · km ${where.km} ${where.dir === "up" ? "→" : "←"} ${dirName(c, where.dir)}`, ...s].slice(0, 8)))
        .catch((e) => setSent((s) => [`✖ ${e.message}`, ...s]));
    }, UNDO_S * 1000);
  }

  function undo() {
    if (timer.current) clearTimeout(timer.current);
    setPending(null);
  }

  const c = state?.corridor;
  const here = state?.snapshot.signals.find((s) => s.dir === dir && km >= s.kmStart && km < s.kmEnd);
  return (
    <>
      <Header right={<span className="pill">Setu Reporter</span>} />
      <div className="section" style={{ maxWidth: 620 }}>
        <p className="eyebrow">For toll staff, patrol and the helpline</p>
        <div className="choice" style={{ marginBottom: 14 }}>
          {SOURCES.map((s) => (
            <button key={s.id} className={source === s.id ? "on" : ""} onClick={() => setSource(s.id)}>
              <span className="deva">{s.hi}</span>
              <small style={{ fontWeight: 400 }}>{s.en}</small>
            </button>
          ))}
        </div>
        <p className="note" style={{ marginTop: -4 }}>{SOURCES.find((s) => s.id === source)!.trust}</p>
        {isStaff && (
          <label className="card" style={{ padding: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 14, fontWeight: 700 }}>
            Staff code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              placeholder="from your control room"
              inputMode="numeric"
              style={{ flex: "1 1 160px", minWidth: 0, fontSize: 18, padding: 6, borderRadius: 8, border: "1px solid var(--line)" }}
            />
            {!code && (
              <span style={{ fontWeight: 400, flexBasis: "100%", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn small"
                  onClick={async () => {
                    const r = await ensureSandbox(world, () => {});
                    location.href = `${location.pathname}?world=${r.world}`;
                  }}
                >
                  🔑 Try it: open my own sandbox with a staff code
                </button>
                <small className="muted">Real staff get the code from their control room.</small>
              </span>
            )}
          </label>
        )}
        <div className="card" style={{ padding: 14, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <label style={{ fontWeight: 700 }}>
            km{" "}
            <input
              type="number"
              step="0.1"
              min={c?.kmStart ?? 95}
              max={c?.kmEnd ?? 155}
              value={km}
              onChange={(e) => setKm(Math.round(Number(e.target.value) * 10) / 10)}
              style={{ width: 90, fontSize: 18, padding: 6, borderRadius: 8, border: "1px solid var(--line)" }}
            />
          </label>
          <div className="chips">
            <button className={`btn small ${dir === "up" ? "" : "ghost"}`} onClick={() => setDir("up")}>→ {dirName(c, "up")}</button>
            <button className={`btn small ${dir === "down" ? "" : "ghost"}`} onClick={() => setDir("down")}>← {dirName(c, "down")}</button>
          </div>
          {here && (
            <span className={`pill`} style={{ marginLeft: "auto" }}>
              Now: <span className={`blk ${here.state}`} style={{ display: "inline-block", width: 14, height: 14, verticalAlign: -2 }} /> {here.state}
            </span>
          )}
        </div>
        <p style={{ fontWeight: 700, margin: "8px 0" }} className="deva">कितनी दूर तक दिख रहा है? · How far can you see?</p>
        <div className="choice" style={{ marginBottom: 14 }}>
          {[
            [40, "< 50 m"],
            [80, "50–100 m"],
            [150, "100–200 m"],
            [400, "> 200 m"],
          ].map(([v, l]) => (
            <button key={v} onClick={() => queue(`Visibility ${l}`, { kind: "visibility", visM: v })}>
              <span style={{ fontSize: 22 }}>{l}</span>
            </button>
          ))}
        </div>
        <div style={{ display: "grid", gap: 10 }}>
          <button className="rep-btn stop" onClick={() => queue("Vehicle stopped in the carriageway", { kind: "stopped" })}>
            <span style={{ fontSize: 34 }}>⚠️</span>
            <span>
              <b className="deva">सड़क पर वाहन रुका है</b>
              <small>Vehicle stopped in the carriageway: danger to 2 blocks behind</small>
            </span>
          </button>
          <button className="rep-btn" onClick={() => queue("Road clear", { kind: "clear" })} disabled={source === "phone_line"}>
            <span style={{ fontSize: 34 }}>✅</span>
            <span>
              <b className="deva" style={{ color: "var(--go)" }}>रास्ता साफ़ है</b>
              <small>{source === "phone_line" ? "Only toll staff or patrol can clear a danger" : "Road clear: clears a danger at this spot"}</small>
            </span>
          </button>
        </div>
        {pending && (
          <div className="card" role="status" style={{ marginTop: 14, padding: 14, display: "flex", justifyContent: "space-between", alignItems: "center", borderColor: "var(--navy)" }}>
            <span>
              Sending “{pending.label}” in <b>{Math.max(1, Math.ceil((pending.left - Date.now()) / 1000))} s</b>
            </span>
            <button className="btn small ghost" onClick={undo}>Undo</button>
          </div>
        )}
        <div style={{ marginTop: 16 }} className="log">
          {sent.map((s) => (
            <div key={s}>✓ {s}</div>
          ))}
        </div>
      </div>
    </>
  );
}
