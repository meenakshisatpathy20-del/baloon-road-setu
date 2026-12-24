import { useEffect, useRef, useState } from "react";
import { dirName, worldFromUrl, type Dir } from "../api";
import { useTick, useWorld } from "../hooks";
import { Header } from "../components/Header";

/** The frame the server sends a board node, as the firmware reads it: STATE|car|truck|text|colour|poll|frame. */
interface Frame {
  state: string;
  car: number;
  truck: number;
  text: string;
  color: string;
  pollS: number;
  frameId: string;
}

function parse(line: string): Frame | null {
  const p = line.trim().split("|");
  if (p.length < 7) return null;
  return { state: p[0], car: Number(p[1]), truck: Number(p[2]), text: p[3], color: "#" + p[4], pollS: Number(p[5]), frameId: p[6] };
}

const HINDI: Record<string, string> = { DANGER: "खतरा आगे · वाहन रुका", HOLD: "बहुत कम दृश्यता", SLOW: "धीरे चलें", NODATA: "सावधानी से चलें", CLEAR: "सुरक्षित चलें" };

/**
 * One roadside signboard node, simulated in this browser. It does exactly what the ESP32 sketch in
 * hardware/esp32-signboard does: poll GET /api/board?format=txt for its km, draw the frame, and report
 * the frame it is showing (the heartbeat the control room watches).
 */
function Node({ world, km, dir, toward, main }: { world: string; km: number; dir: Dir; toward: string; main?: boolean }) {
  const nodeId = `sim-km${km}-${dir}`;
  const [frame, setFrame] = useState<Frame | null>(null);
  const [raw, setRaw] = useState("");
  const [meta, setMeta] = useState({ at: 0, ms: 0, bytes: 0, polls: 0 });
  const [power, setPower] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const shown = useRef<string>("");
  const boot = useRef(Date.now());
  useTick(1000);
  useEffect(() => {
    if (!power) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const t0 = performance.now();
      try {
        const q = new URLSearchParams({ world, km: String(km), dir, format: "txt", node: nodeId, shown: shown.current, up: String(Math.round((Date.now() - boot.current) / 1000)) });
        const r = await fetch(`/api/board?${q}`);
        const text = await r.text();
        if (!r.ok) throw new Error(text.slice(0, 80));
        const f = parse(text);
        if (stop) return;
        if (f) { setFrame(f); shown.current = f.frameId; }
        setRaw(text.trim());
        setErr(null);
        setMeta((m) => ({ at: Date.now(), ms: Math.round(performance.now() - t0), bytes: new Blob([text]).size, polls: m.polls + 1 }));
        timer = setTimeout(poll, (f?.pollS ?? 3) * 1000);
      } catch (e) {
        if (stop) return;
        setErr((e as Error).message);
        timer = setTimeout(poll, 5000);
      }
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [world, km, dir, power]);

  const lit = power && frame;
  const c = frame?.color ?? "#36d16b";
  const showNumbers = lit && frame!.state !== "HOLD";
  return (
    <figure className={`node${main ? " main" : ""}`} data-state={lit ? frame!.state.toLowerCase() : "off"} style={{ margin: 0 }}>
      <div className="node-board" style={{ boxShadow: lit ? `inset 0 0 40px #000, 0 0 0 3px ${c}33` : "inset 0 0 40px #000" }}>
        {showNumbers && (
          <div className="node-roundels">
            {[["CARS", frame!.car], ["TRUCKS", frame!.truck]].map(([l, v]) => (
              <div key={l as string} className="node-r">
                <div className="node-num" style={{ color: c, textShadow: `0 0 10px ${c}` }}>{v as number}</div>
                <span style={{ color: c }}>{l}</span>
              </div>
            ))}
          </div>
        )}
        {lit && frame!.state === "HOLD" && <div className="node-num hold" style={{ color: c }}>✋</div>}
        <div className="node-led" style={{ color: c, textShadow: lit ? `0 0 8px ${c}` : "none" }}>
          {lit ? (
            <>
              <div className="deva">{HINDI[frame!.state] ?? ""}</div>
              <div>{frame!.text}</div>
            </>
          ) : (
            <div style={{ color: "#3b4250" }}>{power ? "BOOTING…" : "NO POWER"}</div>
          )}
        </div>
      </div>
      <div className="node-pole" aria-hidden="true">
        <span />
        <div className="node-box">
          <b>ESP32</b> · 4G · ☀️ solar
          <i className={`node-dot ${power && !err ? "on" : ""}`} />
        </div>
        <span />
      </div>
      <figcaption>
        <b>km {km}</b> · towards {toward}
        <button className="btn small ghost" style={{ marginLeft: 8 }} onClick={() => setPower(!power)} data-power={nodeId}>
          {power ? "⏻ Cut power" : "⏻ Power on"}
        </button>
      </figcaption>
      {main && (
        <div className="node-console">
          <div><span>node</span> {nodeId}</div>
          <div><span>GET</span> /api/board?km={km}&amp;dir={dir}&amp;format=txt</div>
          <div><span>reply</span> <code>{power ? raw || "…" : "—"}</code></div>
          <div><span>size</span> {meta.bytes} bytes · {meta.ms} ms · polls {meta.polls} · next in {frame?.pollS ?? "—"} s</div>
          <div><span>last</span> {meta.at ? `${Math.round((Date.now() - meta.at) / 1000)} s ago` : "—"} {err && <b style={{ color: "#ff6b5e" }}> · {err}</b>}</div>
        </div>
      )}
    </figure>
  );
}

export function Board() {
  const world = worldFromUrl();
  const { state } = useWorld(world);
  const [km, setKm] = useState<number | null>(null);
  const [dir, setDir] = useState<Dir>("down");
  const sigs = state?.snapshot.signals ?? [];
  const corridor = state?.corridor;
  // Start where it matters: the board 3 km before the worst block, then the two after it.
  useEffect(() => {
    if (km !== null || !sigs.length) return;
    const rank: Record<string, number> = { hold: 4, danger: 3, slow: 2, clear: 1, nodata: 0 };
    const worst = [...sigs].sort((a, b) => rank[b.state] - rank[a.state])[0];
    const k = Math.round(worst.kmStart) + (worst.dir === "down" ? 3 : -3);
    setDir(worst.dir);
    setKm(Math.max(corridor!.kmStart, Math.min(corridor!.kmEnd - 2, k)));
  }, [sigs.length, km]);
  const step = dir === "up" ? 1 : -1;
  const toward = dirName(corridor, dir);
  return (
    <>
      <Header right={<span className="pill">Smart signboard · IoT node</span>} />
      <div className="section">
        <p className="eyebrow">Smartify the physical world</p>
        <h2 style={{ color: "var(--navy)", marginTop: 0 }}>A dumb speed sign, made smart</h2>
        <p className="note" style={{ maxWidth: 820 }}>
          A painted speed board shows one number all year. A RoadSetu board node is a small ESP32 on the same pole, with a 4G link and a solar panel.
          Every few seconds it asks the server what is true now at its kilometre, and shows the safe speed for cars and trucks: the same number the
          driver hears in the cab. Cut a board's power and the control room sees it go offline.
        </p>
        <div className="note" style={{ background: "#fff8e1", border: "1px solid #f2d27a", borderRadius: 10, padding: "8px 12px", maxWidth: 820 }}>
          <b>Disclosure:</b> these three boards are simulated nodes running in your browser. They use the same protocol as the ESP32 firmware in{" "}
          <code>hardware/esp32-signboard</code>, which also runs in the Wokwi ESP32 simulator. No physical board is installed on a road.
        </div>
        <div className="chips" style={{ margin: "14px 0" }}>
          <label>
            First board at km{" "}
            <input type="number" value={km ?? ""} min={corridor?.kmStart} max={corridor?.kmEnd} onChange={(e) => setKm(Number(e.target.value))} style={{ width: 70, padding: 6, borderRadius: 8, border: "1px solid var(--line)" }} />
          </label>
          <button className={`btn small ${dir === "up" ? "" : "ghost"}`} onClick={() => setDir("up")}>→ {dirName(corridor, "up")}</button>
          <button className={`btn small ${dir === "down" ? "" : "ghost"}`} onClick={() => setDir("down")}>← {dirName(corridor, "down")}</button>
          <a className="btn small ghost" href={`/control?world=${world}`}>See them in Setu Control →</a>
        </div>
        {km !== null && (
          <div className="node-row">
            {[0, 1, 2].map((j) => (
              <Node key={`${km}-${dir}-${j}`} world={world} km={km + j * step} dir={dir} toward={toward} main={j === 0} />
            ))}
          </div>
        )}
        <h3 style={{ color: "var(--navy)", marginTop: 26 }}>How a board stays honest</h3>
        <ul className="note" style={{ maxWidth: 820 }}>
          <li><b>One rule everywhere.</b> The board's number comes from the same stopping-distance rule as the cab, so the pole and the phone never disagree.</li>
          <li><b>Tiny and offline-tolerant.</b> One reply is a single line of about 60 bytes, cheap on 2G or NB-IoT. If the link drops, the firmware blanks the numbers after 30 s and shows "DRIVE WITH CARE" instead of an old speed.</li>
          <li><b>Watched.</b> Each poll carries the frame the board is showing. Setu Control lists every board as OK, stuck on an old frame, or offline.</li>
        </ul>
      </div>
    </>
  );
}
