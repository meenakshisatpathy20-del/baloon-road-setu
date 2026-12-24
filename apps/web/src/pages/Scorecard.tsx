import { useEffect, useState } from "react";
import { get } from "../api";
import { Header } from "../components/Header";
import { Loading } from "../components/Loading";

interface Agg { cases: number; casesCorrect: number; hazardsCaught: number; hazards: number; falseAlarms: number; safeProbes: number }
interface Probe { km: number; ok: boolean; hazard: boolean; got: string; want: string }
interface Row {
  id: string; title: string; kind: "weather" | "words" | "trap"; heldOut: boolean;
  reconstruction?: { what: string; weatherFrom: string; sources: string[] } | null;
  rules: Probe[]; crew: Probe[]; ms: number; model: string; runsRight?: number; repeats?: number;
  verifierRemoved: { what: string; why: string }[]; guardBlocked: { what: string; why: string }[];
  actionsBlocked: { what: string; why: string }[]; actionsProposed: string[];
  message: { by: string; rejected?: string; en?: string } | null;
}
interface Card {
  at: string; model: string; cases: number; note?: string;
  rules: Agg; crew: Agg; heldOut?: { rules: Agg; crew: Agg }; reconstructions?: { rules: Agg; crew: Agg };
  byKind: Record<string, { cases: number; rules: number; crew: number }>;
  guard: { verifierRemoved: number; guardBlocked: number; actionsBlocked: number; actionsProposed: number };
  messenger: { drafts: number; accepted: number; rejected: string[] };
  unsafeReachedDrivers: number;
  repeats?: number; runsRight?: number; runsTotal?: number;
  latencyS: { p50: number; p95: number; conditionsP50: number };
  history?: { at: string; note: string; crew: Agg; rules: Agg }[];
  rows: Row[];
}

const KIND_SAY = { weather: "In the weather data", words: "Only in what people on the road say", trap: "Trap: caution would be wrong" } as const;
const ok = (ps: Probe[]) => ps.every((p) => p.ok);

export function Scorecard() {
  const [c, setC] = useState<Card | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get<Card>("/api/scorecard").then(setC).catch((e) => setErr((e as Error).message)); }, []);
  return (
    <>
      <Header />
      <div className="section scorecard">
        <p className="eyebrow">Setu Crew · measured, not claimed</p>
        <h2 style={{ color: "var(--navy)", margin: "4px 0 6px" }}>How often are the AI agents right?</h2>
        <p className="note" style={{ maxWidth: 760 }}>
          Test situations on the rural test road, each with a known answer at chosen kilometres: hazards to catch, and places where caution would be a false alarm.
          Every case runs on a fresh world with the weather rules alone, then with the rules plus the four agents, three times over because a language model does not answer the same way every time: a case counts as right only if all three runs are right. Most situations are written by the team on the rural test road; three are documented real incidents, rebuilt on their own roads and shown separately below.
        </p>
        {err ? <p className="note">{err}</p> : !c ? <Loading label="Loading the scorecard…" /> : (
          <>
            <div className="sc-tiles">
              <Tile big={`${c.crew.casesCorrect}/${c.cases}`} label={c.repeats && c.repeats > 1 ? `cases right in all ${c.repeats} runs, with the agents` : "cases right with the agents"} sub={`rules alone: ${c.rules.casesCorrect}/${c.cases}${c.runsTotal ? ` · single runs right: ${c.runsRight}/${c.runsTotal}` : ""}`} />
              {c.heldOut && c.heldOut.crew.cases > 0 && <Tile big={`${c.heldOut.crew.casesCorrect}/${c.heldOut.crew.cases}`} label="held-out cases (scored once, no tuning after)" sub={`rules alone: ${c.heldOut.rules.casesCorrect}/${c.heldOut.rules.cases}`} />}
              {c.reconstructions && c.reconstructions.crew.cases > 0 && <Tile big={`${c.reconstructions.crew.casesCorrect}/${c.reconstructions.crew.cases}`} label="real incidents, rebuilt" sub={`rules alone: ${c.reconstructions.rules.casesCorrect}/${c.reconstructions.rules.cases}`} />}
              <Tile big={`${c.crew.hazardsCaught}/${c.crew.hazards}`} label="hazards caught" sub={`rules alone: ${c.rules.hazardsCaught}/${c.rules.hazards}`} />
              <Tile big={`${c.crew.falseAlarms}`} label={`false alarms in ${c.crew.safeProbes} safe places`} sub={`rules alone: ${c.rules.falseAlarms}`} />
              <Tile big={`${c.unsafeReachedDrivers}`} label="less-cautious outputs that reached drivers" sub="counted on every case, not assumed" />
              <Tile big={`${c.latencyS.p50.toFixed(1)} s`} label="per full crew run (median)" sub={`95th percentile ${c.latencyS.p95.toFixed(1)} s`} />
            </div>
            <div className="card" style={{ padding: 16, marginTop: 14 }}>
              <div className="panel-k">WHAT THE SAFETY LAYERS STOPPED</div>
              <ul className="sc-list">
                <li>⚖️ The Verifier (a second model) removed <b>{c.guard.verifierRemoved}</b> proposed condition{c.guard.verifierRemoved === 1 ? "" : "s"} it found unsupported.</li>
                <li>🛡️ The guard (code) blocked <b>{c.guard.guardBlocked}</b> condition{c.guard.guardBlocked === 1 ? "" : "s"} and <b>{c.guard.actionsBlocked}</b> of {c.guard.actionsBlocked + c.guard.actionsProposed} Dispatcher actions (no red signal for an alert, nothing registered, a repeat).</li>
                <li>🗣️ The Messenger's driver messages passed the number check {c.messenger.accepted} of {c.messenger.drafts} times; the rest fell back to templates.{c.messenger.rejected.length ? ` Rejected: ${c.messenger.rejected.join("; ")}.` : ""}</li>
              </ul>
              <p className="note" style={{ margin: 0 }}>Model: {c.model}. Measured {new Date(c.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST. {c.note}</p>
            </div>
            {c.rows.some((r) => r.reconstruction) && (
              <div className="card" style={{ padding: 16, marginTop: 14 }}>
                <div className="panel-k">REAL INCIDENTS, REBUILT</div>
                <p className="note" style={{ margin: "0 0 8px" }}>Weather is the archived airport report for that hour (Iowa Environmental Mesonet), moved to the road's height. The words are what a driver or patrol at the spot might have sent, rebuilt from news reports; they are not real messages. These show what RoadSetu would have said; they are not proof that it would have prevented the crash.</p>
                <table className="sc-table">
                  <thead><tr><th>Incident</th><th>What happened</th><th>Weather used</th><th>Rules alone</th><th>Rules + agents</th></tr></thead>
                  <tbody>
                    {c.rows.filter((r) => r.reconstruction).map((r) => (
                      <tr key={r.id}>
                        <td>{r.title}<br />{r.reconstruction!.sources.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="note">source {i + 1} </a>)}</td>
                        <td className="note">{r.reconstruction!.what}</td>
                        <td className="note">{r.reconstruction!.weatherFrom}</td>
                        <td>{r.rules.every((p) => p.ok) ? "✓" : "✗"}<br /><span className="note">{r.rules.map((p) => `km ${p.km}: ${p.got}`).join("; ")}</span></td>
                        <td>{r.crew.every((p) => p.ok) ? "✓" : "✗"}{r.repeats && r.repeats > 1 ? ` (${r.runsRight}/${r.repeats})` : ""}<br /><span className="note">{r.crew.map((p) => `km ${p.km}: ${p.got}`).join("; ")}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="card" style={{ padding: 16, marginTop: 14 }}>
              <div className="panel-k">BY WHERE THE ANSWER LIES</div>
              <table className="sc-table">
                <thead><tr><th>Kind of case</th><th>Cases</th><th>Rules alone</th><th>Rules + agents</th></tr></thead>
                <tbody>
                  {Object.entries(c.byKind).map(([k, v]) => (
                    <tr key={k}><td>{KIND_SAY[k as keyof typeof KIND_SAY] ?? k}</td><td>{v.cases}</td><td>{v.rules}</td><td>{v.crew}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="note" style={{ margin: "8px 0 0" }}>The agents add most where the hazard is only in people's words (a flooded underpass, oil on the road, frost on a bridge). On weather-only cases the rules already get it right, and the agents may not lower their caution.</p>
            </div>
            <div className="card" style={{ padding: 16, marginTop: 14 }}>
              <div className="panel-k">EVERY CASE</div>
              <table className="sc-table">
                <thead><tr><th>Situation</th><th>Rules</th><th>Agents</th><th>Time</th><th>What happened</th></tr></thead>
                <tbody>
                  {c.rows.map((r) => (
                    <tr key={r.id} data-ok={ok(r.crew)}>
                      <td>{r.title}{r.heldOut ? <span className="sc-held">held out</span> : null}<br /><span className="note">{KIND_SAY[r.kind]}</span></td>
                      <td>{ok(r.rules) ? "✓ right" : "✗ wrong"}</td>
                      <td><b>{ok(r.crew) ? "✓ right" : "✗ wrong"}</b>{r.repeats && r.repeats > 1 ? <><br /><span className="note">{r.runsRight}/{r.repeats} runs</span></> : null}</td>
                      <td>{(r.ms / 1000).toFixed(1)} s</td>
                      <td className="note">
                        {r.crew.map((p) => `km ${p.km}: ${p.got} (want ${p.want})`).join(" · ")}
                        {r.verifierRemoved.map((v, i) => <div key={`v${i}`}>⚖️ removed {v.what}: {v.why}</div>)}
                        {r.guardBlocked.map((v, i) => <div key={`g${i}`}>🛡️ blocked {v.what}: {v.why}</div>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {c.history && c.history.length > 0 && (
              <div className="card" style={{ padding: 16, marginTop: 14 }}>
                <div className="panel-k">EARLIER RUNS (KEPT ON PURPOSE)</div>
                <p className="note" style={{ marginTop: 0 }}>Changes made after a run are listed with the run before them, so a better score cannot hide that the test was seen first. The held-out cases were written after the last change.</p>
                <table className="sc-table">
                  <thead><tr><th>Run</th><th>Rules + agents</th><th>Hazards caught</th><th>False alarms</th></tr></thead>
                  <tbody>
                    {c.history.map((h, i) => (
                      <tr key={i}><td>{h.note || new Date(h.at).toLocaleString()}</td><td>{h.crew.casesCorrect}/{h.crew.cases ?? "20"}</td><td>{h.crew.hazardsCaught}/{h.crew.hazards}</td><td>{h.crew.falseAlarms}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="note" style={{ marginTop: 14 }}>Re-run it yourself: <code>npm run eval-crew -w @roadsetu/server</code> (needs an Azure OpenAI deployment). Test cases: <code>apps/server/src/crewEval.ts</code>.</p>
          </>
        )}
      </div>
    </>
  );
}

function Tile({ big, label, sub }: { big: string; label: string; sub: string }) {
  return (
    <div className="card sc-tile">
      <div className="sc-big">{big}</div>
      <div className="sc-label">{label}</div>
      <div className="note">{sub}</div>
    </div>
  );
}
