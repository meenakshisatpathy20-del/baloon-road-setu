import { useEffect, useState } from "react";
import { get, worldFromUrl, type BlockSignal, type Dir, dirName } from "../api";
import { useWorld } from "../hooks";
import { Header } from "../components/Header";
import { Snowflake } from "../components/WinterArt";

/** What a roadside digital signboard (VMS gantry) at this block would show: the same signal and speed the cab speaks. */
function vmsText(s: BlockSignal | undefined): [string, string, string] {
  if (!s) return ["", "", "#98a2b3"];
  switch (s.state) {
    case "danger":
      return ["खतरा आगे · DANGER AHEAD", s.hazardDistM != null ? `VEHICLE STOPPED ${(Math.floor(s.hazardDistM / 100) / 10).toFixed(1)} KM` : "VEHICLE STOPPED · KEEP BACK", "#ff4d3d"];
    case "hold":
      return ["बहुत कम दृश्यता · HOLD", "HAZARD LIGHTS · WAIT FOR CONVOY", "#c9a7ff"];
    case "slow":
      return [`धुंध · FOG${s.visM ? " " + s.visM + " M" : ""}`, "धीरे चलें · SLOW DOWN", "#ffc21a"];
    case "nodata":
      return ["सावधानी से चलें", "DRIVE WITH CARE", "#ffc21a"];
    default:
      return ["", "", "#36d16b"];
  }
}

/** One speed roundel on the board: the advised maximum for that vehicle, or no number at all. */
function Roundel({ v, label, color }: { v: number | null | undefined; label: string; color: string }) {
  return (
    <div className="roundel-wrap">
      <div className="roundel" style={{ color, textShadow: `0 0 8px ${color}` }}>{v ?? "—"}</div>
      <span>{label}</span>
    </div>
  );
}

/** A roadside gantry: steel frame, LED board, speed roundels for cars and trucks, and the message. */
function Gantry({ s, km, toward, small = false }: { s: BlockSignal | undefined; km: number; toward: string; small?: boolean }) {
  const [a, b, color] = vmsText(s);
  const lit = !!s && s.state !== "clear";
  const showNumbers = lit && s!.state !== "hold" && s!.state !== "nodata";
  return (
    <figure className={`gantry${small ? " small" : ""}`} data-state={s?.state ?? "none"}>
      <div className="gantry-beam">
        <svg className="gantry-snow" viewBox="0 0 400 18" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 18 Q20 2 50 10 T110 8 T170 11 T240 6 T310 10 T400 8 V18Z" fill="#fff" stroke="#dce3ed" />
        </svg>
        <div className="gantry-board">
          {showNumbers && (
            <div className="roundels">
              <Roundel v={s!.maxKmh?.car} label="🚗" color={color} />
              <Roundel v={s!.maxKmh?.truck} label="🚚" color={color} />
            </div>
          )}
          {s?.state === "hold" && <div className="roundel hold" style={{ color, textShadow: `0 0 8px ${color}` }}>✋</div>}
          <div className="led" style={{ color, textShadow: lit ? `0 0 8px ${color}` : "none" }}>
            <div className="deva">{lit ? a : "— — —"}</div>
            <div>{lit ? b : ""}</div>
          </div>
        </div>
      </div>
      <div className="gantry-legs" aria-hidden="true"><span /><span /></div>
      <figcaption>km {km} · towards {toward}</figcaption>
    </figure>
  );
}

/** A basic (feature) phone showing the alert as a cell broadcast would. */
function BasicPhone({ sms }: { sms?: string }) {
  return (
    <div style={{ width: 220, margin: "8px 0 10px", background: "#1f2937", borderRadius: "28px 28px 22px 22px", padding: "18px 14px 20px", boxShadow: "var(--shadow)" }}>
      <div style={{ background: sms ? "#d6f0c8" : "#a9b8a0", borderRadius: 6, minHeight: 170, padding: 10, fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, color: "#132013", lineHeight: 1.45 }}>
        <div style={{ fontWeight: 700, borderBottom: "1px solid #6a8a5e", marginBottom: 6 }}>{sms ? "⚠ Emergency alert" : "Airtel 4G   12:00"}</div>
        {sms ?? "…"}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 14 }}>
        {"123456789*0#".split("").map((k) => (
          <span key={k} style={{ background: "#374151", color: "#e5e7eb", borderRadius: 8, textAlign: "center", fontSize: 12, padding: "4px 0" }}>{k}</span>
        ))}
      </div>
    </div>
  );
}

export function Feed() {
  const world = worldFromUrl();
  const { state } = useWorld(world);
  const [feed, setFeed] = useState<any>(null);
  const [km, setKm] = useState<number | null>(null);
  const [dir, setDir] = useState<Dir>("down");
  const sigs = state?.snapshot.signals ?? [];
  const kms = sigs.map((s) => Math.round(s.kmStart));
  const kmMin = kms.length ? Math.min(...kms) : 0;
  const kmMax = kms.length ? Math.max(...kms) : 0;
  // Open on the stretch that matters: a few km before the worst live block, so the boards below show the approach.
  useEffect(() => {
    if (km !== null || !sigs.length) return;
    const rank: Record<string, number> = { hold: 4, danger: 3, slow: 2, clear: 1, nodata: 0 };
    const worst = [...sigs].sort((a, b) => rank[b.state] - rank[a.state])[0];
    const k = Math.round(worst.kmStart) + (worst.dir === "down" ? 3 : -3);
    setDir(worst.dir);
    setKm(Math.min(kmMax, Math.max(kmMin, k)));
  }, [sigs.length, km]);
  useEffect(() => {
    get(`/api/feed?world=${world}`).then(setFeed);
  }, [world, state?.snapshot.computedAt]);
  const sig = sigs.find((s) => s.dir === dir && Math.round(s.kmStart) === km);
  const url = `${location.origin}/api/feed?world=${world}`;
  const latest = state?.broadcasts[state.broadcasts.length - 1];
  return (
    <>
      <Header right={<span className="pill">Setu Feed · open data</span>} />
      <div className="section feed-grid">
        <div>
          <p className="eyebrow" style={{ display: "flex", gap: 8 }}>
            <Snowflake size={16} /> The same signal, everywhere
          </p>
          <h2 style={{ color: "var(--navy)", marginTop: 0 }}>Digital signboards and map apps read one feed</h2>
          <p className="note">
            India already has variable message signs on expressways and apps such as Rajmargyatra, Mappls and Google Maps. They need one trusted source
            that says, block by block, what is true now. RoadSetu publishes it. This is what the gantry at the chosen km would show, live:
          </p>
          <div className="chips" style={{ margin: "12px 0 22px" }}>
            <label>
              km{" "}
              <input type="number" value={km ?? ""} min={kmMin} max={kmMax} onChange={(e) => setKm(Number(e.target.value))} style={{ width: 70, padding: 6, borderRadius: 8, border: "1px solid var(--line)" }} />
            </label>
            <button className={`btn small ${dir === "up" ? "" : "ghost"}`} onClick={() => setDir("up")}>→ {dirName(state?.corridor, "up")}</button>
            <button className={`btn small ${dir === "down" ? "" : "ghost"}`} onClick={() => setDir("down")}>← {dirName(state?.corridor, "down")}</button>
          </div>
          <Gantry s={sig} km={km ?? 0} toward={dirName(state?.corridor, dir)} />
          <p className="note">
            The speed on the board comes from the same rule as the cab: the speed at which a car or a truck can stop within what can be seen,
            stepping down 40 → 30 → 20 km/h towards a stopped vehicle. Under 50 m there is no number at all: hold, and wait for the convoy.
            A green block leaves the board dark, so drivers learn that a lit board always means something.
          </p>
          <h3 style={{ color: "var(--navy)", marginTop: 24 }}>The next boards towards {dirName(state?.corridor, dir)}</h3>
          <div className="gantry-row">
            {[1, 2, 3].map((j) => {
              const k = dir === "up" ? (km ?? 0) + j : (km ?? 0) - j;
              const s2 = state?.snapshot.signals.find((x) => x.dir === dir && Math.round(x.kmStart) === k);
              return <Gantry key={k} s={s2} km={k} toward={dirName(state?.corridor, dir)} small />;
            })}
          </div>
          <h3 style={{ color: "var(--navy)", marginTop: 28 }}>Phones without RoadSetu</h3>
          <p className="note">
            Many drivers carry basic phones, or have another app open, or a locked screen. When the control room approves, each red zone
            becomes a standard public alert (CAP 1.2, the format of India's SACHET alert system) that cell broadcast and SMS can deliver to
            every phone near the crash. No app, no data connection, no touching the phone.
          </p>
          <p className="note">
            Every alert also has a page that is safe to forward on WhatsApp. It shows the deadline. An update never moves the deadline;
            only a person in the control room can extend it. After the deadline the page says “expired” and shows the same stretch as it
            is right now, so an old forward cannot keep scaring people, or keep them calm, after the road has changed.
          </p>
          <BasicPhone sms={latest?.sms} />
          {latest ? (
            <p className="note">
              Issued {new Date(latest.sentAt).toLocaleTimeString()} ·{" "}
              <a href={`/alert?world=${world}&id=${encodeURIComponent(latest.id)}`}>open the forwardable alert page</a> ·{" "}
              <a href={`/api/cap?world=${world}&id=${encodeURIComponent(latest.id)}`} target="_blank" rel="noreferrer">
                open the CAP 1.2 XML
              </a>{" "}
              · status “Exercise”: this prototype is not connected to SACHET.
            </p>
          ) : (
            <p className="note">No public alert yet. Run the foggy morning, then approve “Send a public alert” in Setu Control.</p>
          )}
        </div>
        <div className="card" style={{ padding: 16 }}>
          <div className="chips" style={{ justifyContent: "space-between" }}>
            <b>GET /api/feed</b>
            <a href={url} target="_blank" rel="noreferrer" className="note">open raw JSON</a>
          </div>
          <pre style={{ fontSize: 11.5, maxHeight: 520, overflow: "auto", background: "var(--frost)", padding: 12, borderRadius: 10 }}>
            {feed ? JSON.stringify({ ...feed, blocks: feed.blocks.filter((b: any) => b.state !== "nodata").slice(0, 8) }, null, 2) : "Loading the live feed…"}
          </pre>
          <p className="note">Shown: the first 8 blocks that have data. The raw feed has all {feed?.blocks.length ?? 120} blocks.</p>
        </div>
      </div>
    </>
  );
}
