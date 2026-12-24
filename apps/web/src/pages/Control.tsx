import { useEffect, useState } from "react";
import { get, KIND_LABEL, post, staffCode, STATE_LABEL, worldFromUrl, type BlockSignal, type VehicleKind, type RealUseMode, type WorldState, dirName } from "../api";
import { ensureSandbox, useTick, useWorld } from "../hooks";
import { Header } from "../components/Header";
import { Legend, Strip } from "../components/Strip";
import { WinterScene } from "../components/WinterScene";
import { Hotspots } from "../components/Hotspots";
import { Loading } from "../components/Loading";
import { GAPS } from "../gaps";
import { CrewCard } from "../components/Crew";

const TRUST: Record<string, string> = { patrol: "high", toll: "high", camera: "high", driver_voice: "medium", phone_camera: "medium", phone_line: "medium", roadside_post: "medium", auto_flare: "medium", probe: "medium", nowcast: "low" };

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

const SOURCE_SAY: Record<string, string> = {
  roadside_post: "🏪 Roadside post",
  patrol: "🚓 Patrol",
  toll: "🛂 Toll staff",
  camera: "📷 Camera",
  driver_voice: "🗣 Driver",
  phone_camera: "📷 Phone camera",
  phone_line: "📞 Phone line",
  auto_flare: "⚠ Phone (hard stop)",
  probe: "📱 Moving phones",
  nowcast: "🌦 Weather model",
};
const TRUST_SAY: Record<string, string> = { high: "counts alone", medium: "needs a 2nd sender", low: "advice only" };
function sayReading(kind: string, visM?: number | null) {
  if (kind === "visibility") return `can see about ${visM ?? "?"} m`;
  if (kind === "stopped") return "vehicle stopped in the lane";
  if (kind === "clear") return "road clear";
  if (kind === "slowdown") return "traffic much slower than normal";
  if (kind === "flowing") return "traffic moving normally";
  return kind;
}

export function Control() {
  const [world, setWorld] = useState(worldFromUrl());
  const { state, lastBeat, error } = useWorld(world);
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<"strip" | "3d">("strip");
  // Kept here, not in the card: the 1-click test may switch to a rural sandbox, which reloads the page body.
  const scenario = useState<{ busy: boolean; steps: { k: string; text: string; sub?: string }[] }>({ busy: false, steps: [] });
  useTick(1000);

  /** Control actions need this browser's staff code; without one, a private sandbox is made. */
  async function act(path: string, extra: Record<string, unknown> = {}) {
    const { world: id, code } = await ensureSandbox(world, setWorld);
    return post(path, { world: id, staffCode: code, ...extra });
  }

  if (error) return (<><Header /><div className="section">Could not load this world: {error}. <a href="/control">Open the public world</a>.</div></>);
  if (!state) return (<><Header /><div className="section"><Loading label="Connecting to the control room…" /></div></>);

  // Nothing picked: show the most urgent block, so its evidence and timers are visible at once.
  const worst = [...state.snapshot.signals].sort((a, b) => SEV[b.state] - SEV[a.state] || a.since - b.since)[0];
  const sig: BlockSignal | undefined = state.snapshot.signals.find((s) => s.blockId === picked) ?? (worst && SEV[worst.state] >= 2 ? worst : undefined);
  const counts = state.snapshot.signals.reduce<Record<string, number>>((a, s) => ((a[s.state] = (a[s.state] ?? 0) + 1), a), {});
  const offline = Date.now() - lastBeat > 20_000;
  const sim = state.vehicles.filter((v) => v.simulated).length;
  const phones = state.vehicles.filter((v) => v.id.startsWith("phone-")).length;

  return (
    <>
      <Header
        right={
          <>
            <span className="pill" style={offline ? { color: "var(--stop)" } : undefined}>{offline ? "⚠ offline" : "● live"} · {world}</span>
            {sim > 0 && <span className="pill sim">🎭 {sim} simulated</span>}
            {staffCode(world) && world !== "public" && (
              <span className="pill" title="Enter this code in Setu Reporter to report as toll staff or patrol">🔑 Staff code {staffCode(world)}</span>
            )}
          </>
        }
      />
      <div className="section">
        <div className="chips" style={{ justifyContent: "space-between", marginBottom: 14 }}>
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>Setu Control</p>
            <h2 style={{ margin: "4px 0 0", color: "var(--navy)" }}>{state.corridor.name}</h2>
          </div>
          <div className="chips">
            <button className={`btn small ${state.fogWatchActive ? "" : "ghost"}`} onClick={() => act("/api/fogwatch", { on: !state.fogWatchActive })}>
              ❄ Fog watch {state.fogWatchActive ? "ON" : "OFF"}
            </button>
            <button className="btn small ghost" onClick={() => act("/api/scenario", { speed: 1 })}>{state.corridor.layout === "two_way" ? "▶ Rural night replay" : "▶ Foggy morning"}</button>
            <button className="btn small ghost" onClick={() => act("/api/reset")}>Reset</button>
          </div>
        </div>

        <Situation state={state} counts={counts} act={act} />

        <div className="ctl-grid">
          <div className="card" style={{ padding: 18 }}>
            <div className="chips" style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <div className="chips">
                <button className={`btn small ${view === "strip" ? "" : "ghost"}`} onClick={() => setView("strip")}>Block strip</button>
                <button className={`btn small ${view === "3d" ? "" : "ghost"}`} onClick={() => setView("3d")}>3D corridor</button>
              </div>
              <Legend />
            </div>
            {view === "strip" ? (
              <Strip state={state} kmFrom={state.corridor.kmStart} kmTo={state.corridor.kmEnd} onPick={(s) => setPicked(s.blockId)} highlight={picked ?? undefined} />
            ) : (
              <div className="scene-wrap" style={{ height: 420 }}>
                <WinterScene state={state} kmFrom={state.corridor.layout === "two_way" ? 2 : 120} kmTo={state.corridor.layout === "two_way" ? 18 : 138} dir={state.corridor.demoDir ?? "up"} />
              </div>
            )}
            <div className="chips" style={{ marginTop: 12, fontSize: 13 }}>
              {(["danger", "hold", "slow", "nodata", "clear"] as const).map((k) => (
                <span key={k} className="pill" style={{ background: "#fff" }}>
                  <span className={`blk ${k}`} style={{ display: "inline-block", width: 12, height: 12, verticalAlign: -1 }} /> {STATE_LABEL[k].en}: {counts[k] ?? 0}
                </span>
              ))}
            </div>
            {state.fogWatchActive && !counts.clear && (
              <p className="why-note">
                Why no green? Under fog watch a block turns green only after someone reports 200 m or more and it holds for 10 minutes, or toll staff or
                patrol report the road clear. Moving traffic alone never makes it green: on 16 Dec traffic was moving fast right up to the crash.
              </p>
            )}

            <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <div className="action">
                <div className="k">{picked ? "Selected block" : sig ? "Most urgent block" : "Selected block"}</div>
                {sig ? (
                  <>
                    <h4>
                      km {sig.kmStart}–{sig.kmEnd} {sig.dir === "up" ? "→" : "←"} {dirName(state.corridor, sig.dir)} · {STATE_LABEL[sig.state].en}
                    </h4>
                    <p>{sig.reason}</p>
                    <TrustPills sig={sig} state={state} />
                    <p>
                      Visibility: {sig.visM != null ? `${sig.visM} m` : "not confirmed"} · in this state {ago(state.serverTime - sig.since)} · evidence {sig.dataAt ? ago(state.serverTime - sig.dataAt) : "none"}
                    </p>
                    {sig.maxKmh && (
                      <p>
                        Max:{" "}
                        {(Object.keys(sig.maxKmh) as VehicleKind[]).map((k) => `${KIND_LABEL[k].icon} ${sig.maxKmh![k] ?? "—"}`).join("  ")}
                      </p>
                    )}
                  </>
                ) : (
                  <p>Click a block to see why it shows what it shows: the rule, the evidence and the max speed for each vehicle type.</p>
                )}
              </div>
              <div className="action">
                <div className="k">Speed compliance now</div>
                <h4>
                  {state.compliance.inScope ? `${Math.round((100 * state.compliance.within) / state.compliance.inScope)}%` : "—"} at or under the advised max
                </h4>
                <p>
                  {state.compliance.within} of {state.compliance.inScope} moving vehicles in yellow and red blocks (5 km/h tolerance).
                  {sim > 0 ? " 🎭 The simulated fleet obeys 60% of the time, so this shows the method, not a measured result." : ""}
                </p>
              </div>
              <div className="action">
                <div className="k">Drivers told about red</div>
                {state.acks.inDanger ? (
                  <>
                    <h4>
                      {state.acks.acknowledged} of {state.acks.inDanger} said “theek hai”
                    </h4>
                    <p>Drivers in red blocks who confirmed the warning in the last 10 minutes, like a pilot reading back to the tower. Phones connected: {phones}.</p>
                  </>
                ) : (
                  <>
                    <h4>No red blocks now</h4>
                    <p>When a block turns red, each driver there is asked to say “theek hai”, like a pilot reading back to the tower, and you see who heard. Phones connected: {phones}.</p>
                  </>
                )}
              </div>
            </div>
            <Hotspots state={state} onPick={setPicked} />
            {state.realUse && <RealUse r={state.realUse} />}
            <PilotPanel state={state} />
          </div>

          <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
            {state.proposals.length > 0 && (
              <div className="card" style={{ padding: 16, borderColor: state.proposals.some((p) => p.status === "open") ? "var(--hold)" : undefined }}>
                <div className="panel-k" style={{ color: "var(--hold)" }}>DECISIONS WAITING FOR YOU</div>
                {[...state.proposals].reverse().slice(0, 4).map((p) => (
                  <div key={p.id} style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
                    <p style={{ margin: "0 0 8px", fontSize: 14 }}>
                      {p.kind === "broadcast" ? "📣 " : p.kind === "fogwatch" ? "🌫️ " : p.kind === "extend" ? "⏱ " : "🚓 "}
                      {p.text}
                    </p>
                    {p.evidence && <p className="note" style={{ margin: "0 0 8px" }}>Evidence: {p.evidence.join("; ")}</p>}
                    {p.writtenBy === "model" && <p className="note" style={{ margin: "0 0 8px" }}>✍️ Worded by the language model on our own server; the rule above made the proposal.</p>}
                    {p.status === "open" && p.kind === "broadcast" ? (
                      <AlertSop onDecide={(approve, sop) => act("/api/proposals", { id: p.id, approve, sop })} />
                    ) : p.status === "open" ? (
                      <div className="chips">
                        <button className="btn small" onClick={() => act("/api/proposals", { id: p.id, approve: true })}>
                          {p.kind === "extend" ? "Extend 20 min" : "Approve and tell drivers"}
                        </button>
                        <button className="btn small ghost" onClick={() => act("/api/proposals", { id: p.id, approve: false })}>
                          {p.kind === "extend" ? "Let it expire" : "Reject"}
                        </button>
                      </div>
                    ) : (
                      <span className="pill" style={{ color: p.status === "approved" ? "var(--go)" : "var(--muted)" }}>
                        {p.status === "approved" ? `✓ Approved${p.sop ? ` under ${p.sop.id}${p.sop.officer ? ` by ${p.sop.officer}` : ""}` : ""}` : "Rejected"} · {ago(state.serverTime - (p.decidedAt ?? p.createdAt))}
                      </span>
                    )}
                  </div>
                ))}
                <p className="note" style={{ marginBottom: 0 }}>The rules only propose. Nothing reaches drivers until a person approves.</p>
                {state.broadcasts.length > 0 && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
                    <div className="k" style={{ fontSize: 11, fontWeight: 700, color: "var(--go)", letterSpacing: 0.8 }}>PUBLIC ALERTS ISSUED (EXERCISE)</div>
                    {state.broadcasts.map((b) => (
                      <p key={b.id} className="note" style={{ margin: "6px 0" }}>
                        SMS: “{b.sms}” ·{" "}
                        {b.delivered ? <b style={{ color: "var(--go)" }}>sent via {b.delivered.via} · </b> : null}
                        {state.serverTime < b.expires ? (
                          <b>valid until {new Date(b.expires).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false })}</b>
                        ) : (
                          <b style={{ color: "var(--muted)" }}>expired</b>
                        )}
                        {b.revision > 1 ? ` · revision ${b.revision}` : ""} ·{" "}
                        <a href={`/alert?world=${world}&id=${encodeURIComponent(b.id)}`} target="_blank" rel="noreferrer">
                          alert page (forwardable)
                        </a>{" "}
                        ·{" "}
                        <a href={`/api/cap?world=${world}&id=${encodeURIComponent(b.id)}`} target="_blank" rel="noreferrer">
                          CAP 1.2 XML
                        </a>
                        {state.serverTime < b.expires && (
                          <>
                            {" "}
                            <button className="linkish" onClick={() => act("/api/alert/withdraw", { id: b.id, reason: "road reported clear" })}>
                              withdraw (road clear)
                            </button>
                          </>
                        )}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
            <Boards world={world} />
            <SyncCard world={world} />
            <CrewCard crew={state.crew} autoCrew={state.autoCrew} demoSeason={state.demoSeason} act={act} terrain={state.corridor.terrain ?? (state.corridor.hill ? "hill" : "plains")} corridorId={state.corridor.id} openRoad={(id) => ensureSandbox(world, setWorld, id).then(() => undefined)} />
            <FusionCard world={world} computedAt={state.snapshot.computedAt} />
            <AIScenario world={world} state={state} setWorld={setWorld} store={scenario} />
            {state.posts && state.posts.length > 0 && <Posts state={state} act={act} />}
            {state.schools && state.schools.length > 0 && <Schools state={state} act={act} />}
            <Assistant act={act} />
            <div className="card" style={{ padding: 16 }}>
              <div className="panel-k">WHAT PEOPLE ON THE ROAD REPORT</div>
              <div className="evidence">
                {[...state.readings].reverse().slice(0, 8).map((r) => (
                  <div key={r.id} className="ev-row">
                    <span className="ev-who">{SOURCE_SAY[r.source] ?? r.source}</span>
                    <span className="ev-what">
                      km {r.km.toFixed(1)} towards {dirName(state.corridor, r.dir)}: <b>{sayReading(r.kind, r.visM)}</b>
                    </span>
                    <span className={`ev-trust t-${TRUST[r.source]}`}>{TRUST_SAY[TRUST[r.source]] ?? TRUST[r.source]}</span>
                    <span className="ev-ago">{ago(state.serverTime - r.at)}</span>
                  </div>
                ))}
                {!state.readings.length && <p className="note">Nothing reported yet. Reports from toll staff, patrol, cameras and drivers appear here, newest first.</p>}
              </div>
            </div>
            <div className="card" style={{ padding: 16 }}>
              <div className="panel-k">AUDIT LOG · EVERY DECISION, WITH ITS TIME</div>
              <div className="log" style={{ marginTop: 8 }}>
                {[...state.audit].reverse().slice(0, 30).map((a, i) => (
                  <div key={i}>
                    {new Date(a.at).toLocaleTimeString()} · {a.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="note" style={{ marginTop: 14 }}>
          Trust is decided by the server from the source, never by the sender. A medium-trust report needs a second sender. Danger clears only on a toll or patrol “road clear”. Expired evidence turns a block grey, never green.
        </p>
      </div>
    </>
  );
}

/**
 * Helpers for the officer: a fog-risk check from airport weather (rules and the forecaster decide;
 * the language model on our server may word it) and a shift handover draft. Both are read by a person; neither sets a signal.
 */
function Assistant({ act }: { act: (path: string, extra?: Record<string, unknown>) => Promise<unknown> }) {
  const [busy, setBusy] = useState("");
  const [out, setOut] = useState<{ title: string; text: string; by?: string } | null>(null);
  const [q, setQ] = useState("");
  async function ask(question = q) {
    if (!question.trim()) return;
    setQ(question);
    setBusy("ask");
    try {
      const r = (await act("/api/agent", { question })) as { answer: string; by: "model" | "rules"; used: string[] };
      setOut({
        title: `Setu agent · “${question}”`,
        text: r.answer,
        by:
          (r.by === "model" ? "🧠 Answered by the language model on our server" : "📏 Answered by the rules (language model not reachable)") +
          (r.used.length ? ` · looked at: ${r.used.join(", ")}` : "") +
          ". It can only propose; any patrol it suggests waits above for you.",
      });
    } catch (e) {
      setOut({ title: "Not available", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }
  async function run(kind: "fog" | "summary") {
    setBusy(kind);
    try {
      if (kind === "fog") {
        const r = (await act("/api/fogcheck")) as { risk: boolean; evidence: string[]; proposed: boolean; raw: string[]; forecast: { station: string; p: number; drivers?: { label: string; contribution: number }[] }[]; model: { auc: number; recall: number; fewerAlarmsPct: number } };
        window.dispatchEvent(new Event("rs-weather")); // the fusion card shows this same weather, not an older fetch
        setOut({
          title: r.risk ? (r.proposed ? "Fog risk: a proposal is waiting above" : "Fog risk (fog watch already on, or proposed recently)") : "No fog risk in the latest airport weather",
          text: [
            ...r.forecast.map((f) => `Forecaster · ${f.station}: ${Math.round(f.p * 100)}% chance of dense fog (under 200 m) within 3 h${f.drivers?.length ? `\n   Why: ${f.drivers.map((d) => `${d.label} (${d.contribution >= 0 ? "+" : "−"}${Math.abs(d.contribution).toFixed(2)} log-odds)`).join(" · ")}` : ""}`),
            ...r.evidence,
            ...r.raw.map((m) => `METAR ${m}`),
          ].join("\n"),
          by: `Forecaster: a model trained on seven winters of Delhi, Lucknow and Agra airport weather. On two winters it never saw, it caught ${Math.round(r.model.recall * 100)}% of dense-fog onsets with ${r.model.fewerAlarmsPct}% fewer alarms than the old rule (AUC ${r.model.auc}). An airport can be 50–100 km from the road, so drivers' and cameras' reports decide each block.`,
        });
      } else {
        const r = (await act("/api/summary")) as { text: string; by: string };
        setOut({ title: "Shift handover (draft)", text: r.text, by: r.by === "model" ? "Drafted by the language model on our server from the audit log: check it against the log." : "Written by the rules (AI not connected)." });
      }
    } catch (e) {
      setOut({ title: "Not available", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="panel-k">SETU AGENT · WATCHES, PROPOSES; YOU DECIDE</div>
      <p className="note" style={{ margin: "6px 0 0" }}>It reads airport weather and every report, and proposes fog watch, alerts, convoys, patrols and extensions above. Ask it about the road: the code gathers the live facts, the rules pick any patrol, and the open model on this server only words the answer; an answer that names a kilometre not in the facts is replaced by the rules' answer. It never changes a signal by itself.</p>
      <div className="chips" style={{ marginTop: 8 }}>
        <button className="btn small ghost" disabled={!!busy} onClick={() => run("fog")}>{busy === "fog" ? "Checking…" : "🌫️ Check fog risk (Agra, Delhi airports)"}</button>
        <button className="btn small ghost" disabled={!!busy} onClick={() => run("summary")}>{busy === "summary" ? "Writing…" : "📝 Draft shift handover"}</button>
      </div>
      <form
        className="agent-ask"
        onSubmit={(ev) => {
          ev.preventDefault();
          ask();
        }}
      >
        <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Ask the agent: where should I send the patrol? Is fog coming?" aria-label="Question for the Setu agent" maxLength={300} />
        <button className="btn small" disabled={!!busy || !q.trim()}>{busy === "ask" ? "Thinking…" : "Ask"}</button>
      </form>
      <div className="chips" style={{ marginTop: 6 }}>
        {["Where should the patrol go now?", "Which blocks are danger and why?", "Is dense fog coming in the next 3 hours?"].map((x) => (
          <button key={x} className="chip-q" disabled={!!busy} onClick={() => ask(x)}>{x}</button>
        ))}
      </div>
      {out && (
        <div style={{ marginTop: 10 }}>
          <b style={{ fontSize: 14 }}>{out.title}</b>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13, margin: "6px 0" }}>{out.text}</pre>
          {out.by && <p className="note" style={{ margin: 0 }}>{out.by}</p>}
        </div>
      )}
    </div>
  );
}

const ISSUE_LABEL = { too_many: "too many alerts", wrong_place: "wrong place", could_not_hear: "couldn't hear", too_late: "too late" } as const;

/** What real people said after their trips: the pilot's evidence, never mixed with the simulated fleet. */
function RealUse({ r }: { r: NonNullable<WorldState["realUse"]> }) {
  const row = (label: string, m: RealUseMode) => {
    const issues = (Object.keys(ISSUE_LABEL) as (keyof typeof ISSUE_LABEL)[]).filter((k) => m.issues[k] > 0).map((k) => `${ISSUE_LABEL[k]} ${m.issues[k]}`);
    return (
      <tr>
        <th scope="row">{label}</th>
        <td>{m.trips}</td>
        <td>{m.trips ? `${Math.round((100 * m.useful) / m.trips)}%` : "–"}</td>
        <td>{m.medianWithinPct != null ? `${m.medianWithinPct}%` : "–"}</td>
        <td>{issues.join(" · ") || "–"}</td>
      </tr>
    );
  };
  return (
    <div className="card real-use" style={{ padding: 16, marginTop: 16 }}>
      <div className="k" style={{ fontSize: 11, fontWeight: 700, color: "var(--navy)", letterSpacing: 0.8 }}>REAL USE · PEOPLE, NOT THE SIMULATED FLEET</div>
      <p className="note" style={{ margin: "4px 0 8px" }}>
        {r.phonesNow} real phone{r.phonesNow === 1 ? "" : "s"} on the road now. After each trip the cab asks one question; the answers are the pilot's evidence.
      </p>
      <table>
        <thead><tr><th /><th>Trips</th><th>Useful</th><th>Median time within advice</th><th>What went wrong</th></tr></thead>
        <tbody>
          {row("Real GPS drives", r.gps)}
          {row("Demo drives", r.demo)}
        </tbody>
      </table>
    </div>
  );
}

function Situation({ state, counts, act }: { state: WorldState; counts: Record<string, number>; act: (p: string, e?: Record<string, unknown>) => Promise<unknown> }) {
  const open = state.proposals.filter((p) => p.status === "open").length;
  const danger = (counts.danger ?? 0) + (counts.hold ?? 0);
  const live = state.broadcasts.filter((b) => state.serverTime < b.expires).length;
  let tone = "calm", icon = "🟢", head = "Road normal", next = state.corridor.layout === "two_way" ? "Press ▶ Rural night replay: an unlit tractor with no phone, found from how the cars behind it brake." : "Press ▶ Foggy morning to replay 16 Dec 2025 on this road.";
  if (state.fogWatchActive) {
    tone = "watch"; icon = "🌫️";
    head = `Fog watch on · ${counts.slow ?? 0} km slow · ${counts.nodata ?? 0} km with no fresh report`;
    next = (counts.nodata ?? 0) > 0
      ? "Grey blocks have no recent report. Drivers there are asked by voice how far they can see; toll staff and patrol can report from Setu Reporter."
      : "Every block has a fresh report. Speeds follow the visibility drivers and staff report.";
  }
  if (danger > 0) {
    tone = "danger"; icon = "🔴";
    head = `Danger on ${danger} km · drivers behind are being warned`;
    next = live ? `${live} public alert${live > 1 ? "s" : ""} active. Withdraw it when patrol reports the road clear.` : "Approve the public alert below to reach every phone near the crash, including basic phones.";
  }
  if (open > 0) {
    tone = "decide"; icon = "⚠️";
    head = `${open} decision${open > 1 ? "s" : ""} waiting for you`;
    next = "The rules have proposed an action. Nothing reaches the public until you approve it, on the right.";
  }
  return (
    <div className={`situation ${tone}`} role="status" aria-live="polite">
      <span className="sit-icon" aria-hidden="true">{icon}</span>
      <div>
        <b>{head}</b>
        <p>{next}</p>
      </div>
      {!state.fogWatchActive && danger === 0 && open === 0 && (
        <button className="btn small" onClick={() => act("/api/scenario", { speed: 1 })}>{state.corridor.layout === "two_way" ? "▶ Rural night replay" : "▶ Foggy morning"}</button>
      )}
    </div>
  );
}

const SEV: Record<string, number> = { clear: 0, nodata: 1, slow: 2, hold: 3, danger: 4 };
const TTL_MS = 20 * 60_000;
const HOLD_MS = 10 * 60_000;
const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/**
 * Trust and expiry for one block, in plain pills: what the signal rests on, when that evidence
 * expires (20-minute rule), and the 10-minute hold that stops a block flickering between states.
 */
function TrustPills({ sig, state }: { sig: BlockSignal; state: WorldState }) {
  const ev = state.readings.filter((r) => sig.evidence.includes(r.id));
  const high = ev.filter((r) => TRUST[r.source] === "high");
  const medSenders = new Set(ev.filter((r) => TRUST[r.source] === "medium").map((r) => r.senderId ?? r.id)).size;
  const trust =
    high.length ? { cls: "t-high", text: `Verified · ${[...new Set(high.map((r) => SOURCE_SAY[r.source] ?? r.source))].join(", ")}` }
    : medSenders >= 2 ? { cls: "t-medium", text: `${medSenders} independent drivers agree` }
    : ev.length ? { cls: "t-low", text: "1 report · unconfirmed, needs a second sender" }
    : { cls: "t-none", text: "No live data · posted limit and zone rules only" };
  const left = sig.dataAt ? sig.dataAt + TTL_MS - state.serverTime : null;
  const inState = state.serverTime - sig.since;
  return (
    <div className="trust-pills" data-trust={trust.cls}>
      <span className={`tp ${trust.cls}`}>{trust.text}</span>
      {left != null && <span className="tp tp-time" title="Evidence older than 20 minutes is dropped; the block turns grey, never green">⏳ evidence expires in {mmss(left)}</span>}
      {sig.state !== "clear" && sig.state !== "nodata" && (
        <span className="tp tp-time" title="A better state must hold 10 minutes before it shows, so a block does not flicker">
          🔒 {inState < HOLD_MS ? `clear-hold: no quick green for ${mmss(HOLD_MS - inState)}` : "better evidence must hold 10 min to change it"}
        </span>
      )}
    </div>
  );
}

/** Pilot cost: one Azure B4ms VM (Central India, pay-as-you-go, with disk and IP), both pilot roads. */
// aiUsdMonth: a Setu Crew run every 15 min on both roads, 2,845 + 424 tokens a run (scripts/crew-tokens.ts) at $0.44/$1.76 per million
const PILOT = { usdMonth: 130, aiUsdMonth: 11.5, inrPerUsd: 85, km: 100 };

/** What it takes to run this after the pilot, and who does what: visible to the agency, not buried in a README. */
function PilotPanel({ state }: { state: WorldState }) {
  const [st, setSt] = useState<{ model?: { reachable: boolean; model: string }; alertWebhook?: boolean; persistent?: boolean } | null>(null);
  useEffect(() => { fetch("/api/status").then((r) => r.json()).then(setSt).catch(() => setSt({})); }, []);
  const c = state.corridor;
  const blocks = state.snapshot.signals.length;
  const live = state.snapshot.signals.filter((s) => s.state !== "nodata").length;
  const inrKm = Math.round((PILOT.usdMonth * PILOT.inrPerUsd) / PILOT.km);
  const inrAiKm = Math.round((PILOT.aiUsdMonth * PILOT.inrPerUsd) / PILOT.km);
  const row = (ok: boolean | undefined, label: string, detail: string) => (
    <li><span className={`dot ${ok ? "ok" : "off"}`} aria-hidden="true" /> <b>{label}</b> · {detail}</li>
  );
  return (
    <div className="pilot-panel">
      <div className="k hot-k">PILOT READINESS · WHAT IT TAKES TO RUN</div>
      <div className="pilot-grid">
        <div>
          <ul className="pilot-list">
            <li><b>Coverage</b> · km {c.kmStart}–{c.kmEnd}, {blocks} blocks (both directions), {live} with live evidence now</li>
            <li><b>Running cost</b> · one Azure VM, model included: ≈ ${PILOT.usdMonth}/month ≈ <b>₹{inrKm} per km per month</b> over both pilot roads ({PILOT.km} km), plus ≈ <b>₹{inrAiKm}</b> per km per month for the AI agents on Azure OpenAI (measured tokens per run, a run every 15 minutes): ≈ <b>₹{inrKm + inrAiKm} per km per month</b> in all.</li>
            {row(true, "CAP 1.2 feed", "live at /api/cap for SACHET / NDMA")}
            {row(st?.alertWebhook, "Alert webhook", st?.alertWebhook ? "connected" : "not set (ALERT_WEBHOOK_URL); alerts are exercises")}
            {row(false, "SMS (DLT)", "needs the agency's DLT sender ID and template approval")}
            {row(st?.model?.reachable, "Language model", st?.model?.reachable ? `${st.model.model} on this server` : "off: every feature uses its rules")}
            {row(st?.persistent, "State on disk", st?.persistent ? "survives restarts" : "in memory (demo)")}
          </ul>
        </div>
        <div>
          <table className="roles">
            <thead><tr><th>Who</th><th>Does</th></tr></thead>
            <tbody>
              <tr><td>NHAI / State PWD engineer</td><td>Owns the road map and zones; reads hotspots; orders rumble strips, chevrons, studs</td></tr>
              <tr><td>Control room officer</td><td>Approves public alerts, convoys, patrol dispatch (staff code)</td></tr>
              <tr><td>Highway patrol</td><td>High-trust reports; the only “road clear” besides toll staff; enforcement at hotspots</td></tr>
              <tr><td>Toll plaza staff</td><td>High-trust visibility and stopped-vehicle reports; convoy entry</td></tr>
              <tr><td>Drivers</td><td>Medium-trust voice reports; need two senders to count</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="k hot-k" style={{ marginTop: 14 }}>HONEST GAPS AND THE PATH TO PRODUCTION</div>
      <table className="roles gaps" data-gaps={GAPS.length}>
        <thead><tr><th>#</th><th>Gap</th><th>Level</th><th>Path</th></tr></thead>
        <tbody>
          {GAPS.map((g, i) => (
            <tr key={g.gap}><td>{i + 1}</td><td><b>{g.gap}</b></td><td><span className={`lvl ${g.level.toLowerCase()}`}>{g.level}</span></td><td>{g.path}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SOP_CHECKS: { key: string; label: string; required: boolean }[] = [
  { key: "evidence", label: "Two independent sources agree, the latest under 10 min old (see Evidence above)", required: true },
  { key: "verify", label: "I asked a patrol, CCTV or the toll booth to verify (recommended, not required)", required: false },
  { key: "advisory", label: "The alert is advisory, expires by itself in 20 min, and I will withdraw it when the road is clear", required: true },
];

/**
 * A public alert follows SOP RS-ALERT-01 (docs/SOP.md). The officer ticks the checklist; it is logged
 * with the approval, so an officer who followed the SOP is covered if the alert turns out to be a false alarm.
 */
function AlertSop({ onDecide }: { onDecide: (approve: boolean, sop?: { checks: string[]; officer?: string }) => Promise<unknown> }) {
  const [checks, setChecks] = useState<string[]>([]);
  const [officer, setOfficer] = useState("");
  const ok = SOP_CHECKS.filter((c) => c.required).every((c) => checks.includes(c.key));
  return (
    <div className="sop" data-sop>
      <div className="panel-k">SOP RS-ALERT-01 · BEFORE A PUBLIC ALERT</div>
      {SOP_CHECKS.map((c) => (
        <label key={c.key} className="sop-check">
          <input type="checkbox" checked={checks.includes(c.key)} onChange={(e) => setChecks((x) => (e.target.checked ? [...x, c.key] : x.filter((k) => k !== c.key)))} data-check={c.key} />
          <span>{c.label}</span>
        </label>
      ))}
      <input className="sop-officer" value={officer} onChange={(e) => setOfficer(e.target.value)} placeholder="Officer ID (optional, goes in the audit log)" maxLength={40} aria-label="Officer ID" />
      <div className="chips">
        <button className="btn small" disabled={!ok} onClick={() => onDecide(true, { checks, officer: officer.trim() || undefined })}>Approve under SOP and tell drivers</button>
        <button className="btn small ghost" onClick={() => onDecide(false)}>Reject</button>
      </div>
      <p className="note" style={{ margin: "6px 0 0" }}>Your checklist is recorded with the approval, as the record that you followed the SOP. A false alarm costs a few minutes of slow traffic and is withdrawn in one click; a missed pile-up costs lives.</p>
    </div>
  );
}

/**
 * Roadside posts: on a road with no toll plaza, camera or patrol, the reporters who are always there.
 * A petrol pump, a dhaba, a school gate, a panchayat office, each registered once at its km, texting
 * from any basic phone. The box below sends the same text an SMS gateway would forward.
 */
function Posts({ state, act }: { state: WorldState; act: (p: string, e?: Record<string, unknown>) => Promise<unknown> }) {
  const posts = state.posts!;
  const [pick, setPick] = useState(posts[0]?.id ?? "");
  const [text, setText] = useState("DHUND 60");
  const examples = ["DHUND 60", "GAADI RUKI", "3", "aage truck kharab khada hai, kuch dikh nahi raha", "SAFE TRUCK"];
  const [reply, setReply] = useState("");
  async function send() {
    const p = posts.find((x) => x.id === pick);
    if (!p) return;
    try {
      const r = (await act("/api/sms/inbound", { postId: p.id, text })) as { reply: string; triage?: { intent: string; visibilityEst: number | null; confidence: number; by: string; ms: number } };
      setReply(r.reply + (r.triage ? `\nTriage: ${r.triage.intent}${r.triage.visibilityEst != null ? `, ${r.triage.visibilityEst} m` : ""} · confidence ${Math.round(r.triage.confidence * 100)}% · by ${r.triage.by} · ${r.triage.ms} ms` : ""));
    } catch (e) {
      setReply((e as Error).message);
    }
  }
  return (
    <div className="card posts" style={{ padding: 16 }}>
      <div className="panel-k">ROADSIDE POSTS · REPORTERS WHO ARE ALWAYS THERE</div>
      <p className="note" style={{ margin: "4px 0 8px" }}>
        No toll plaza, camera or patrol on this road, so the authority registers fixed reporters once. Each texts from any basic phone: <b>DHUND 50</b> or <b>GAADI RUKI</b>. One post makes a block yellow; a second post or a driver confirms it. <b>Any</b> driver with a basic phone can text <b>SAFE</b> (or SAFE TRUCK) to the same number and gets the live road back in one SMS.
      </p>
      <ul className="post-list">
        {posts.map((p) => (
          <li key={p.id}>
            <span>🏪 <b>{p.name}</b> · km {p.km}{p.example ? <em> example</em> : null}</span>
            <span className="note">{p.lastAt ? `“${p.lastText}” · ${ago(state.serverTime - p.lastAt)}` : "no text yet"}</span>
            <span className="note" data-post-stats>🙏 This month: {p.reports ?? 0} report{(p.reports ?? 0) === 1 ? "" : "s"} · {p.confirmed ?? 0} confirmed by another source{p.askedAt ? ` · asked about fog ${ago(state.serverTime - p.askedAt)}` : ""}</span>
          </li>
        ))}
      </ul>
      <div className="chips" style={{ margin: "8px 0" }}>
        <button className="btn small ghost" onClick={async () => { try { const r = (await act("/api/posts/ask")) as { asked: number; gateway: boolean }; setReply(r.asked ? `Asked ${r.asked} post${r.asked > 1 ? "s" : ""} by SMS: “fog near you? reply 1, 2 or 3”.${r.gateway ? "" : " (Demo: no SMS gateway set, so the texts are shown below, not sent.)"} Simulate a reply of 3 below.` : "Every post was already asked in the last 6 hours."); } catch (e) { setReply((e as Error).message); } }} data-ask-posts>
          📤 Ask posts about fog now
        </button>
      </div>
      <p className="note" style={{ margin: "0 0 8px" }}>Posts are not expected to remember a code every morning. When the fog forecaster sees dense fog likely, or fog watch is turned on, RoadSetu texts each post once (at most every 6 h) and a one-digit reply is enough. Each post's monthly count goes to the panchayat and the district road safety committee as thanks.</p>
      {(state.outbox ?? []).some((m) => !m.to || m.to === "post") && (
        <ul className="post-list outbox">
          {state.outbox!.filter((m) => !m.to || m.to === "post").slice(-3).reverse().map((m, i) => (
            <li key={i}><span>📤 to <b>{m.name}</b> · {ago(state.serverTime - m.at)} · {m.sent ? "sent" : "demo, not sent"}</span><span className="note">{m.text}</span></li>
          ))}
        </ul>
      )}
      <div className="post-sim">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Post">
          {posts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Text message" maxLength={160} />
        <button className="btn small" onClick={send}>📩 Simulate the text</button>
      </div>
      <div className="chips" style={{ marginTop: 6 }}>
        {examples.map((x) => <button key={x} className="chip-btn" onClick={() => setText(x)}>{x}</button>)}
      </div>
      {reply && <p className="note" role="status" style={{ margin: "6px 0 0", whiteSpace: "pre-line" }}>↩ {reply}</p>}
    </div>
  );
}

/**
 * School vans: the school run is at 7 am, the worst hour of fog. Each school along the road gets one dawn
 * fog notice (principal and van drivers); each van's cab never goes above the school-vehicle limit; the
 * principal gets a weekly report per van. No live tracking for parents, no children's data.
 */
function Schools({ state, act }: { state: WorldState; act: (p: string, e?: Record<string, unknown>) => Promise<unknown> }) {
  const schools = state.schools!;
  const rep = state.schoolReport?.vans ?? [];
  const sent = (state.outbox ?? []).filter((m) => m.to === "school" || m.to === "van");
  const [reply, setReply] = useState("");
  return (
    <div className="card posts schools" style={{ padding: 16 }} data-schools>
      <div className="panel-k">🚐 SCHOOL VANS · THE 7 AM RUN IS THE FOGGIEST HOUR</div>
      <p className="note" style={{ margin: "4px 0 8px" }}>
        A school van's cab never goes above <b>40 km/h</b> (CBSE school-bus rule), steps down earlier in fog, and says <i>"bachche saath hain"</i> before every speed. School-gate zones drop to <b>25 km/h for everyone</b> in school hours.
      </p>
      <ul className="post-list">
        {schools.map((s) => (
          <li key={s.id}>
            <span>🏫 <b>{s.name}</b> · km {s.km}{s.source === "osm" ? <em className="osm"> OpenStreetMap</em> : <em> example</em>}</span>
            <span className="note">principal {s.phone} · {s.vans} van driver{s.vans === 1 ? "" : "s"}{s.notifiedDay ? ` · fog notice sent ${s.notifiedDay}` : ""}</span>
          </li>
        ))}
      </ul>
      <div className="chips" style={{ margin: "8px 0" }}>
        <button className="btn small ghost" data-notify-schools onClick={async () => { try { const r = (await act("/api/schools/notify")) as { sent: number; gateway: boolean }; setReply(`Sent ${r.sent} text${r.sent === 1 ? "" : "s"} to principals and van drivers.${r.gateway ? "" : " (Demo: no SMS gateway set, so the texts are shown below, not sent.)"}`); } catch (e) { setReply((e as Error).message); } }}>
          🌫️ Send the dawn fog notice now
        </button>
      </div>
      <p className="note" style={{ margin: "0 0 8px" }}>Automatic when the fog forecaster sees dense fog likely before the school run (03:00–07:30) or the evening before (18:00–22:00), once a day per school. It never closes a school: the district's own order comes first, and the text says so.</p>
      {reply && <p className="note" role="status" style={{ margin: "0 0 6px" }}>↩ {reply}</p>}
      {sent.length > 0 && (
        <ul className="post-list outbox">
          {[sent.filter((m) => m.to === "school").at(-1), sent.filter((m) => m.to === "van").at(-1)].filter((m) => m != null).map((m, i) => (
            <li key={i}><span>📤 to <b>{m.name}</b> · {ago(state.serverTime - m.at)} · {m.sent ? "sent" : "demo, not sent"}</span><span className="note">{m.text}</span></li>
          ))}
        </ul>
      )}
      <div className="panel-k" style={{ marginTop: 10 }}>📋 PRINCIPAL'S WEEKLY REPORT · LAST 7 DAYS</div>
      {rep.length ? (
        <table className="van-report">
          <thead><tr><th>Van</th><th>School</th><th>Driving</th><th>Over the safe speed</th><th>Warnings heard</th></tr></thead>
          <tbody>
            {rep.map((v) => (
              <tr key={v.van}><td>🚐 {v.van}</td><td>{v.school ?? "—"}</td><td>{v.minutes} min</td><td className={v.overPct > 5 ? "bad" : "good"}>{v.overMinutes} min ({v.overPct}%){v.topOverKmh ? ` · up to +${v.topOverKmh} km/h` : ""}</td><td>{v.warnings}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="note" style={{ margin: "4px 0 0" }}>No school van has driven yet. Open the cab, pick 🚐 School van and drive: its minutes over the safe speed show up here.</p>
      )}
      <p className="note" style={{ margin: "6px 0 0" }}>Only for schools that opt in. Per van, never per child; no live location for anyone. Includes demo drives.</p>
    </div>
  );
}

type Modality = { key: string; label: string; status: "elevated" | "normal" | "no_data"; detail: string };
type FusionView = { modalities: Modality[]; agreement: { agree: number; of: number; label: string }; aiConfidence: number; corridorRiskBrief: string; by: "model" | "rules"; note?: string; speedAuthority: string };

const MODALITY_ICON: Record<string, string> = { weather: "🌫️", vision: "📷", kinematics: "🚛", human: "🏪" };
const STATUS_SAY: Record<Modality["status"], string> = { elevated: "risk rising", normal: "normal", no_data: "no data" };

/**
 * Multi-modal AI fusion: four kinds of evidence (weather ML, camera CV, vehicle physics, human sensors),
 * which agree, and a two-sentence brief. The model may word the brief; the rules count, check and set speeds.
 */
/** Human name for a model id: Azure deployment or local model. */
export function modelName(id: string) {
  if (/gpt-?4\.?1-?mini|gpt-41-mini/i.test(id)) return "GPT-4.1-mini (Azure OpenAI)";
  if (/qwen2\.5:3b/i.test(id)) return "Qwen 2.5 3B (our server)";
  return id;
}

function FusionCard({ world, computedAt }: { world: string; computedAt: number }) {
  const [f, setF] = useState<FusionView | null>(null);
  const [ai, setAi] = useState<{ online: boolean; latencyMs: number; model?: string } | null>(null);
  const [last, setLast] = useState(0);
  useEffect(() => {
    if (Date.now() - last < 15_000 && f) return;
    setLast(Date.now());
    get<FusionView>(`/api/fusion?world=${encodeURIComponent(world)}`).then(setF).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, computedAt]);
  useEffect(() => {
    const again = () => get<FusionView>(`/api/fusion?world=${encodeURIComponent(world)}`).then(setF).catch(() => {});
    window.addEventListener("rs-weather", again);
    return () => window.removeEventListener("rs-weather", again);
  }, [world]);
  useEffect(() => { fetch("/api/health/ai").then((r) => r.json()).then(setAi).catch(() => setAi({ online: false, latencyMs: 0 })); }, []);
  const weather = f?.modalities.find((m) => m.key === "weather");
  const vision = f?.modalities.find((m) => m.key === "vision");
  return (
    <div className="card fusion" style={{ padding: 16 }} data-fusion>
      <div className="panel-k">🧠 MULTI-MODAL AI FUSION PIPELINE</div>
      <div className="pipe">
        <span className={`pipe-b ${vision?.status === "no_data" ? "idle" : "on"}`} title="packages/brain/src/visibility.ts, runs on the phone">📷 Edge CV · dark-channel haze, Koschmieder β · {vision?.status === "no_data" ? "waiting for a camera reading" : "reading"}</span>
        <span className={`pipe-b ${weather?.status === "no_data" ? "idle" : "on"}`} title="apps/server/ml: logistic regression on airport METARs">🌫️ Predictive ML · fog forecaster, AUC 0.96 on unseen winters · {weather?.status === "no_data" ? "no weather yet" : "live"}</span>
        <span className={`pipe-b ${ai?.online ? "on" : "idle"}`} title="Grounded LLM: words only; km and numbers fact-checked">🧠 Grounded LLM · {ai?.model ? modelName(ai.model) : "model"} + physics lock · {ai?.online ? `live (${ai.latencyMs} ms)` : "rules writing"}</span>
      </div>
      {!f ? (
        <Loading rows={1} label="Fusing weather, camera, vehicle and human reports…" />
      ) : (
        <>
          <ul className="modalities">
            {f.modalities.map((m) => (
              <li key={m.key} data-status={m.status}>
                <span className="mi" aria-hidden="true">{MODALITY_ICON[m.key]}</span>
                <span><b>{m.label}</b> <span className={`ms ${m.status}`}>{STATUS_SAY[m.status]}</span><br /><span className="note">{m.detail}</span></span>
              </li>
            ))}
          </ul>
          <p className="agree" data-agree={f.agreement.agree}><b>{f.agreement.label}</b> · agreement {Math.round(f.aiConfidence * 100)}%</p>
          <p className="brief" data-by={f.by}>{f.corridorRiskBrief}</p>
          <p className="note" style={{ margin: 0 }}>
            {f.by === "model" ? `✍️ Brief worded by ${ai?.model ? modelName(ai.model) : "the language model"}; every km and number in it was checked against the facts.` : "Brief written by the rules."}
            {f.note ? ` ${f.note}` : ""} Speeds: {f.speedAuthority}.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * One click for a judge: a roadside post texts DHUND 50, then the Setu agent is asked to assess the
 * corridor. On a road with no posts it opens a private rural-road sandbox first.
 */
type ScenarioStore = [{ busy: boolean; steps: { k: string; text: string; sub?: string }[] }, React.Dispatch<React.SetStateAction<{ busy: boolean; steps: { k: string; text: string; sub?: string }[] }>>];
function AIScenario({ world, state, setWorld, store }: { world: string; state: WorldState; setWorld: (w: string) => void; store: ScenarioStore }) {
  const [{ busy, steps }, setStore] = store;
  const setBusy = (b: boolean) => setStore((x) => ({ ...x, busy: b }));
  async function run() {
    setStore({ busy: true, steps: [] });
    const add = (k: string, text: string, sub?: string) => setStore((x) => ({ ...x, steps: [...x.steps, { k, text, sub }] }));
    try {
      const hasPost = state.posts?.some((p) => /butrara/i.test(p.name));
      const { world: id, code } = await ensureSandbox(world, setWorld, hasPost ? undefined : "rural-sugar-belt");
      if (!hasPost) add("0", "Opened a private sandbox on the rural road (Shamli → Muzaffarnagar), which has roadside posts.");
      const st = await get<WorldState>(`/api/state?world=${encodeURIComponent(id)}`);
      const p = st.posts?.find((x) => /butrara/i.test(x.name));
      if (!p) throw new Error("No Butrara post on this road");
      const sms = await post<{ reply: string; triage?: { intent: string; visibilityEst: number | null; confidence: number; by: string; ms: number } }>("/api/sms/inbound", { world: id, staffCode: code, postId: p.id, text: "DHUND 50" });
      add("1", `📩 SMS sensor · ${p.name} texts “DHUND 50”`, `${sms.reply}${sms.triage ? ` · triage ${JSON.stringify({ intent: sms.triage.intent, visibilityEst: sms.triage.visibilityEst, confidence: sms.triage.confidence, by: sms.triage.by })} in ${sms.triage.ms} ms` : ""}`);
      // The rules answer at once; the model's wording (slow on a CPU server) replaces step 3 when it passes the fact check.
      const f = await get<FusionView>(`/api/fusion?world=${encodeURIComponent(id)}&model=0`);
      add("2", `🧠 Fusion · ${f.agreement.label}`, f.corridorRiskBrief);
      const question = "Assess corridor risk and recommend patrol action";
      type Ans = { answer: string; by: string; used: string[]; note?: string };
      const show = (a: Ans, wait?: string) => `${a.answer}${a.note ? ` (${a.note})` : ""} · tools: ${a.used.join(", ")}${wait ?? ""}`;
      const fast = await post<Ans>("/api/agent", { world: id, staffCode: code, question, useModel: false });
      const live = !!(await get<{ online: boolean }>("/api/health/ai").catch(() => null))?.online;
      add("3", "🤖 Setu agent · answered by the rules", show(fast, live ? " · the language model is now wording it…" : ""));
      setBusy(false);
      if (!live) return;
      const a = await post<Ans>("/api/agent", { world: id, staffCode: code, question }).catch(() => null);
      setStore((x) => ({
        ...x,
        steps: x.steps.map((st) =>
          st.k !== "3" ? st : a?.by === "model"
            ? { k: "3", text: "🤖 Setu agent · worded by the language model, fact-checked", sub: show(a) }
            : { k: "3", text: "🤖 Setu agent · answered by the rules", sub: show(fast, " · the model's wording did not pass the fact check, so the rules' answer stands") },
        ),
      }));
    } catch (e) {
      add("!", "Could not finish", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card ai-scenario" style={{ padding: 16 }}>
      <div className="panel-k">⚡ 1-CLICK AI SCENARIO TEST</div>
      <p className="note" style={{ margin: "4px 0 8px" }}>A roadside post texts DHUND 50, the four inputs are fused, and the Setu agent assesses the corridor and proposes a patrol for you to approve.</p>
      <button className="btn small" onClick={run} disabled={busy} data-ai-scenario>{busy ? "Running…" : "⚡ 1-Click AI Scenario Test"}</button>
      {steps.length > 0 && (
        <ol className="ai-steps">
          {steps.map((s, i) => (
            <li key={i} data-step={s.k}><b>{s.text}</b>{s.sub && <span className="note">{s.sub}</span>}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Roadside signboard nodes reporting to this control room: what each shows, and whether it is healthy. */
function Boards({ world }: { world: string }) {
  const [boards, setBoards] = useState<any[]>([]);
  useEffect(() => {
    let on = true;
    const load = () => get<{ boards: any[] }>(`/api/boards?world=${world}`).then((r) => on && setBoards(r.boards)).catch(() => {});
    load();
    const id = setInterval(load, 2000);
    return () => { on = false; clearInterval(id); };
  }, [world]);
  const say: Record<string, [string, string]> = { ok: ["● online", "#15803d"], stale: ["● stuck on an old frame", "#b54708"], offline: ["● offline", "#b42318"] };
  return (
    <div className="card" style={{ padding: 16 }} data-boards>
      <div className="panel-k">ROADSIDE SIGNBOARDS · IoT NODES</div>
      {boards.length ? (
        <div className="evidence">
          {boards.map((b) => (
            <div key={b.nodeId} className="ev-row" data-health={b.health}>
              <span className="ev-who">{b.kind === "esp32" ? "📟 ESP32" : "🖥️ simulated"}</span>
              <span className="ev-what">km {b.km} · <code>{b.nodeId}</code> · {b.polls} polls{b.rssi != null ? ` · ${b.rssi} dBm` : ""}</span>
              <span style={{ color: say[b.health][1], fontWeight: 700 }}>{say[b.health][0]}</span>
              <span className="ev-ago">{b.ageS} s ago</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="note">No board is reporting. Open <a href={`/board?world=${world}`}>Smart signboard</a> to switch on three simulated nodes, or flash the ESP32 sketch in <code>hardware/esp32-signboard</code>.</p>
      )}
    </div>
  );
}

/** Offline-first, seen from the control room: reports that phones saved with no network and sent later. */
function SyncCard({ world }: { world: string }) {
  const [s, setS] = useState<any>(null);
  const [lb, setLb] = useState<any>(null);
  useEffect(() => {
    let on = true;
    const load = () => {
      get(`/api/sync?world=${world}`).then((r) => on && setS(r)).catch(() => {});
      get(`/api/rewards/leaderboard`).then((r) => on && setLb(r)).catch(() => {});
    };
    load();
    const id = setInterval(load, 3000);
    return () => { on = false; clearInterval(id); };
  }, [world]);
  if (!s) return null;
  return (
    <div className="card" style={{ padding: 16 }} data-sync>
      <div className="panel-k">OFFLINE SYNC · REPORTS MADE WITH NO NETWORK</div>
      <div className="evidence">
        <div className="ev-row"><span className="ev-who">✅ synced</span><span className="ev-what"><b>{s.synced}</b> reports applied at the km where they were made{s.medianOfflineS != null ? ` · median ${s.medianOfflineS} s offline, longest ${s.maxOfflineS} s` : ""}</span></div>
        <div className="ev-row"><span className="ev-who">🗑️ dropped</span><span className="ev-what"><b>{s.dropped}</b> too old (over 10 min) or too far (over 5 km) to be safe</span></div>
        <div className="ev-row"><span className="ev-who">♻️ duplicates</span><span className="ev-what"><b>{s.duplicates}</b> resent by a phone and ignored (each report counts once)</span></div>
      </div>
      {lb?.rows?.length ? (
        <p className="note" style={{ marginTop: 8 }} data-leaderboard>🏆 Safe-driving leaderboard (FASTag, sandbox): {lb.rows.slice(0, 3).map((x: any) => `#${x.rank} ${x.who} ${x.km} km · ${x.withinPct}%`).join(" · ")}</p>
      ) : null}
    </div>
  );
}
