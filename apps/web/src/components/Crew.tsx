import { useEffect, useState } from "react";

export interface CrewStep { agent: string; text: string; tool?: string; ms?: number; by?: string; ok?: boolean }
export interface CrewItem { fromKm: number; toKm: number; surface: string; visCapM: number | null; season: string; reason: string; confidence?: number; by?: string; defects?: string[] }

const DEFECT: Record<string, string> = { potholes: "🕳️ potholes", unpaved: "unpaved", unmarked_breaker: "unmarked speed breaker", unlit: "no street lights" };
const defectText = (d?: string[]) => (d?.length ? `, ${d.map((x) => DEFECT[x] ?? x).join(", ")}` : "");
export interface CrewRunView {
  id: string;
  at: number;
  demo: string | null;
  weatherSource?: string;
  model: string;
  trace: CrewStep[];
  applied: CrewItem[];
  removedByVerifier: { item: CrewItem; why: string }[];
  blockedByGuard: { item: CrewItem; why: string }[];
  actions: { kind: string; km?: number; text: string; status: "proposed" | "blocked"; why?: string }[];
  message: { hi: string; en: string; pa: string; bn: string; by: "model" | "rules"; rejected?: string } | null;
  ms: number;
  agentMs: Record<string, number>;
}

type Terrain = "plains" | "hill" | "ghat" | "desert";
const SEASON_BTN: { id: string; icon: string; label: string; only?: Terrain[] }[] = [
  { id: "live", icon: "📡", label: "Live weather" },
  { id: "winter_fog", icon: "🌫️", label: "Winter fog" },
  { id: "hill_snow", icon: "❄️", label: "Snow + black ice", only: ["hill"] },
  { id: "cold_ice", icon: "🧊", label: "Cold wave + ice", only: ["plains", "desert", "ghat"] },
  { id: "ghat_monsoon", icon: "⛈️", label: "Cloudburst + rockfall", only: ["ghat"] },
  { id: "monsoon", icon: "🌧️", label: "Monsoon" },
  { id: "dust", icon: "🌪️", label: "Dust storm", only: ["plains", "desert"] },
  { id: "night", icon: "🌙", label: "Night" },
];

const AGENTS: { name: string; icon: string; job: string }[] = [
  { name: "Conditions", icon: "🔎", job: "reads weather, road notes, reports and the fog forecaster" },
  { name: "Verifier", icon: "⚖️", job: "a second model checks the evidence; can only remove" },
  { name: "Guard", icon: "🛡️", job: "code: never less cautious than the rules, every number from the facts" },
  { name: "Dispatcher", icon: "🚓", job: "proposes patrol, alerts, schools, posts for you to approve" },
  { name: "Messenger", icon: "🗣️", job: "drafts Hindi and English; numbers checked against the engine" },
];

const SURF: Record<string, string> = { dry: "dry", wet: "wet", snow: "snow", ice: "black ice" };

export const ROADS: { id: string; icon: string; label: string; terrain: Terrain }[] = [
  { id: "yamuna-mathura", icon: "🛣️", label: "Expressway (Yamuna)", terrain: "plains" },
  { id: "rural-sugar-belt", icon: "🌾", label: "Village highway (Shamli)", terrain: "plains" },
  { id: "manali-atal", icon: "⛰️", label: "Hill road (Manali → Atal Tunnel)", terrain: "hill" },
  { id: "khandala-ghat", icon: "🌧️", label: "Ghat road (Khandala)", terrain: "ghat" },
  { id: "jaisalmer-desert", icon: "🏜️", label: "Desert road (Jaisalmer)", terrain: "desert" },
];

export function CrewCard({ crew, autoCrew, demoSeason, act, terrain, corridorId, openRoad }: { crew: CrewRunView | null | undefined; autoCrew?: boolean; demoSeason: string | null | undefined; act: (path: string, extra?: Record<string, unknown>) => Promise<unknown>; terrain: Terrain; corridorId: string; openRoad?: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [run, setRun] = useState<CrewRunView | null>(crew ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { if (crew && (!run || crew.at > run.at)) setRun(crew); }, [crew]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setTick((x) => x + 1), 900);
    return () => clearInterval(t);
  }, [busy]);

  async function go(season: string) {
    setBusy(season);
    setErr(null);
    setTick(0);
    try {
      const r = (await act("/api/crew", { season })) as CrewRunView & { error?: string; cleared?: boolean };
      if (r?.error) setErr(r.error);
      else if (r?.cleared) setRun(null);
      else setRun(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const active = run?.demo ?? (run ? "live" : demoSeason ?? null);
  const proposed = run?.actions.filter((a) => a.status === "proposed") ?? [];
  const blocked = run?.actions.filter((a) => a.status === "blocked") ?? [];

  return (
    <div className="card crew" style={{ padding: 16 }} data-crew>
      <div className="panel-k">🤖 SETU CREW · 4 AI AGENTS FOR EVERY SEASON</div>
      <label className="crew-auto" title="Nobody presses a button at 3 am">
        <input type="checkbox" checked={!!autoCrew} disabled={!!busy} onChange={(ev) => act("/api/crew", { auto: ev.target.checked })} data-crew-auto />
        <span><b>Watch the road on its own</b> · live weather every 20 min, and within about 2 min of a new driver or roadside report. It only proposes; you approve.</span>
      </label>
      <div className="chips" style={{ margin: "8px 0" }}>
        {SEASON_BTN.filter((b) => !b.only || b.only.includes(terrain)).map((b) => (
          <button key={b.id} className={`btn small ${active === b.id ? "" : "ghost"}`} disabled={!!busy} onClick={() => go(b.id)} data-season={b.id}>
            {b.icon} {b.label}
            {b.id !== "live" ? <span className="demo-tag">demo</span> : null}
          </button>
        ))}
        {run && <button className="btn small ghost" disabled={!!busy} onClick={() => go("off")}>Clear</button>}
      </div>
      {openRoad && (
        <div className="chips crew-roads" style={{ margin: "0 0 8px" }}>
          <span className="note">Other kinds of road:</span>
          {ROADS.filter((r) => r.id !== corridorId).map((r) => (
            <button key={r.id} className="btn small ghost" disabled={!!busy} onClick={() => openRoad(r.id)} data-open-road={r.id}>{r.icon} {r.label}</button>
          ))}
        </div>
      )}
      {busy ? (
        <ol className="crew-trace" aria-live="polite">
          {AGENTS.map((a, i) => {
            const at = Math.min(AGENTS.length - 1, Math.floor(tick / 3));
            return (
              <li key={a.name} className={i < at ? "done" : i === at ? "now" : "wait"}>
                <span className="ca">{a.icon} {a.name}</span> <span className="note">{i === at ? "thinking…" : a.job}</span>
              </li>
            );
          })}
        </ol>
      ) : err ? (
        <p className="note" style={{ color: "var(--stop)" }}>{err}</p>
      ) : !run ? (
        <p className="note">Pick a season. The crew reads the road, the guard checks every proposal, and you approve anything public. Seasons other than live weather are labelled demo.</p>
      ) : (
        <>
          <p className="note" style={{ margin: "0 0 6px" }}>
            {run.demo ? <b className="demo-tag">demo season</b> : <b>live weather ({run.weatherSource === "airport" ? "nearest airport report" : "Open-Meteo"})</b>} · {run.model === "rules" ? "no model answered: rules only" : `model ${run.model}`} · {(run.ms / 1000).toFixed(1)} s
            {Object.keys(run.agentMs).length ? ` (${Object.entries(run.agentMs).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}`).join(", ")})` : ""}
          </p>
          <ol className="crew-trace">
            {run.trace.map((s, i) => (
              <li key={i} className={s.ok === false ? "bad" : "done"} data-agent={s.agent}>
                <span className="ca">{AGENTS.find((a) => a.name === s.agent)?.icon ?? "⚙️"} {s.agent}</span>
                {s.tool ? <code>{s.tool}</code> : null} <span>{s.text}</span>
              </li>
            ))}
          </ol>
          <div className="crew-out">
            <div>
              <div className="k">ON THE ROAD NOW</div>
              {run.applied.length ? run.applied.map((c, i) => (
                <p key={i} className="crew-cond" data-by={c.by}>
                  <b>km {c.fromKm}–{c.toKm}</b> {SURF[c.surface]}{c.visCapM != null ? `, visibility ${c.visCapM} m` : ""}{defectText(c.defects)} <span className={`by ${c.by}`}>{c.by === "agent" ? "found by the agent" : c.by === "sensors" ? "felt by phones" : "rules"}</span>
                  <br /><span className="note">{c.reason}</span>
                </p>
              )) : <p className="note">No stretch needs a lower speed.</p>}
            </div>
            {(run.blockedByGuard.length > 0 || run.removedByVerifier.length > 0 || blocked.length > 0) && (
              <div>
                <div className="k" style={{ color: "var(--stop)" }}>STOPPED BEFORE REACHING DRIVERS</div>
                {run.removedByVerifier.map((r, i) => <p key={`v${i}`} className="note">⚖️ Verifier removed km {r.item.fromKm}–{r.item.toKm} {SURF[r.item.surface]}{defectText(r.item.defects)}: {r.why}</p>)}
                {run.blockedByGuard.map((r, i) => <p key={`g${i}`} className="note">🛡️ Guard blocked km {r.item.fromKm}–{r.item.toKm} {SURF[r.item.surface]}{defectText(r.item.defects)}: {r.why}</p>)}
                {blocked.map((a, i) => <p key={`a${i}`} className="note">🛡️ Action not allowed ({a.kind}): {a.why}</p>)}
              </div>
            )}
            {proposed.length > 0 && (
              <div>
                <div className="k" style={{ color: "var(--hold)" }}>WAITING FOR YOUR APPROVAL</div>
                {proposed.map((a, i) => <p key={i} className="note">🚓 {a.text}</p>)}
              </div>
            )}
            {run.message && (
              <div>
                <div className="k">WHAT DRIVERS HEAR {run.message.by === "model" ? "· drafted by the Messenger, numbers checked" : "· template"}</div>
                <p className="crew-msg" lang="hi">{run.message.hi}</p>
                <p className="crew-msg">{run.message.en}</p>
                <p className="note" style={{ margin: 0 }}>ਪੰਜਾਬੀ: {run.message.pa}<br />বাংলা: {run.message.bn}<br />Punjabi and Bengali are reviewed templates.{run.message.rejected ? ` Model draft rejected: ${run.message.rejected}.` : ""}</p>
              </div>
            )}
          </div>
        </>
      )}
      <p className="note" style={{ marginBottom: 0 }}>The speed always comes from stopping-distance physics and IMD bands. An agent can only make the road slower, never faster. <a href="/scorecard">Scorecard: how often the crew is right</a></p>
    </div>
  );
}
