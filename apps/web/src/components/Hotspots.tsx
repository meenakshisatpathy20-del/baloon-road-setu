import { useState } from "react";
import { lowCostFix, GANTRY_COST_INR } from "@roadsetu/brain";
import { dirName, type HotspotCell, type WorldState } from "../api";
import { Empty } from "./Loading";

/** Ordinal blue ramp (one hue, light → dark), checked for step gaps and contrast on white. */
const BINS: { from: number; label: string; color: string }[] = [
  { from: 0, label: "under 5%", color: "#84b9f3" },
  { from: 0.05, label: "5–15%", color: "#338ced" },
  { from: 0.15, label: "15–30%", color: "#2370cd" },
  { from: 0.3, label: "30–50%", color: "#1757ac" },
  { from: 0.5, label: "50% or more", color: "#0e3d7e" },
];
const MIN_SECS = 120;

function binOf(share: number) {
  let b = BINS[0];
  for (const x of BINS) if (share >= x.from) b = x;
  return b;
}

function pct(c: HotspotCell) {
  return Math.round((100 * c.overSecs) / Math.max(1, c.secs));
}

function vehMin(secs: number) {
  const m = secs / 60;
  return m < 10 ? m.toFixed(1) : String(Math.round(m));
}

const lakh = (n: number) => (n / 100_000).toLocaleString("en-IN", { maximumFractionDigits: 1 });

/** The decision card: over-limit share → cause → cheap engineering step → cost → enforcement. */
function FixCard({ c }: { c: HotspotCell }) {
  const f = lowCostFix(c.why, c.reason, c);
  return (
    <div className="fix-card">
      <div><span className="fix-k">Cause</span> {c.reason}</div>
      {f.night && <div><span className="fix-k">Night</span> 🌙 {Math.round(c.nightShare * 100)}% of the over-limit time was after dark</div>}
      <div><span className="fix-k">Fix</span> {f.measure} <span className="fix-std">{f.standard}</span></div>
      <div><span className="fix-k">Cost</span> ≈ ₹{lakh(f.costInr[0])}–{lakh(f.costInr[1])} lakh, one time <span className="fix-std">vs ₹{lakh(GANTRY_COST_INR[0])}–{lakh(GANTRY_COST_INR[1])} lakh for a VMS gantry</span></div>
      <div><span className="fix-k">Enforce</span> {f.enforce}{f.window && <> <span className="fix-std">· peak in the last hour: {f.window}</span></>}</div>
    </div>
  );
}

/**
 * Speed hotspots: for each 1 km block and direction, the share of the last hour's moving time
 * spent above the limit that applied there (posted, fog-season, fog advice or a village zone).
 * This is the view a road authority uses to decide where enforcement and engineering go.
 */
export function Hotspots({ state, onPick }: { state: WorldState; onPick?: (blockId: string) => void }) {
  const [hover, setHover] = useState<HotspotCell | null>(null);
  const [table, setTable] = useState(false);
  const c = state.corridor;
  const hs = state.hotspots;
  if (!hs) return <Empty icon="📊" title="Speed hotspots appear here">Once phones have driven this road for a few minutes, each kilometre shows its share of time over the limit.</Empty>;
  const n = Math.ceil((c.kmEnd - c.kmStart) / c.blockKm);
  const byKey = new Map(hs.cells.map((x) => [`${x.dir}:${x.index}`, x]));
  const dirs = ["up", "down"] as const;
  const sim = state.vehicles.some((v) => v.simulated);
  const step = n > 30 ? 10 : 2;
  const ticks: number[] = [];
  for (let i = 0; i <= n; i += step) if ((n - i) / n >= 0.12 || i === n) ticks.push(i);
  if (ticks[ticks.length - 1] !== n) ticks.push(n);
  const total = hs.cells.reduce((a, x) => a + x.secs, 0);

  return (
    <div className="hot" aria-label="Speed hotspots">
      <div className="hot-head">
        <div>
          <div className="k hot-k">SPEED HOTSPOTS · LAST {hs.windowMin} MIN</div>
          <p className="note" style={{ margin: "2px 0 0" }}>
            Share of moving time above the limit that applied there: posted, fog-season, fog advice, or a village, school or bend.
          </p>
        </div>
        <button className="btn small ghost" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? "Show map" : "Show as table"}
        </button>
      </div>

      {!table && (
        <div className="hot-grid" onMouseLeave={() => setHover(null)}>
          {(c.zones ?? []).length > 0 && (
            <div className="hot-row">
              <span className="hot-lab" />
              <div className="hot-zones">
                {c.zones!.map((z) => (
                  <span
                    key={z.name}
                    className="hot-zone"
                    style={{ left: `${(100 * (z.kmStart - c.kmStart)) / (c.kmEnd - c.kmStart)}%`, width: `${(100 * (z.kmEnd - z.kmStart)) / (c.kmEnd - c.kmStart)}%` }}
                    title={`${z.name}: ${z.kmh} km/h${z.heavyKmh ? `, heavy ${z.heavyKmh}` : ""} · ${z.source === "example" ? "example zone, not mapped yet" : "mapped in OpenStreetMap"}`}
                  >
                    {z.kind === "school" ? "🏫" : z.kind === "market" ? "🛒" : z.kind === "curve" ? "↪" : "🏘"}
                  </span>
                ))}
              </div>
            </div>
          )}
          {dirs.map((d) => (
            <div className="hot-row" key={d}>
              <span className="hot-lab">{d === "up" ? "→" : "←"} {dirName(c, d)}</span>
              <div className="hot-cells">
                {Array.from({ length: n }, (_, i) => {
                  const x = byKey.get(`${d}:${i}`);
                  const enough = x && x.secs >= MIN_SECS;
                  const cls = !x ? "hot-cell none" : !enough ? "hot-cell thin" : "hot-cell";
                  const bg = enough ? binOf(x!.overSecs / x!.secs).color : undefined;
                  return (
                    <button
                      key={i}
                      className={cls}
                      style={bg ? { background: bg } : undefined}
                      data-km={c.kmStart + i * c.blockKm}
                      aria-label={x ? `km ${x.kmStart}: ${pct(x)}% over the limit` : `km ${c.kmStart + i * c.blockKm}: no vehicles`}
                      onMouseEnter={() => setHover(x ?? null)}
                      onFocus={() => setHover(x ?? null)}
                      onClick={() => onPick?.(`${d}-${i}`)}
                    />
                  );
                })}
              </div>
            </div>
          ))}
          <div className="hot-row">
            <span className="hot-lab" />
            <div className="hot-axis">
              {ticks.map((i) => (
                <span key={i} className={ticks.indexOf(i) % 2 ? "odd" : undefined} style={{ left: `${(100 * i) / n}%` }}>
                  km {c.kmStart + i * c.blockKm}
                </span>
              ))}
            </div>
          </div>
          {(c.zones ?? []).length > 0 && (
            <div className="hot-row">
              <span className="hot-lab" />
              <div className="hot-zlist">
                {c.zones!.map((z) => (
                  <span key={z.name}>
                    {z.kind === "school" ? "🏫" : z.kind === "market" ? "🛒" : z.kind === "curve" ? "↪" : "🏘"} km {z.kmStart}–{z.kmEnd} {z.name} · {z.kmh}
                    {z.heavyKmh ? `/${z.heavyKmh}` : ""} km/h <em>{z.source === "example" ? "example" : "OSM"}</em>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="hot-tip" aria-live="polite">
            {hover ? (
              hover.secs < MIN_SECS ? (
                <>km {hover.kmStart}–{hover.kmEnd} {hover.dir === "up" ? "→" : "←"} · only {vehMin(hover.secs)} vehicle-min seen, too little to judge</>
              ) : (
                <>
                  <b>km {hover.kmStart}–{hover.kmEnd} {hover.dir === "up" ? "→" : "←"}</b> · <b>{pct(hover)}%</b> of {vehMin(hover.secs)} vehicle-min over the limit
                  {hover.overSecs > 0 && <> · worst +{hover.worstOverKmh} km/h · most broken: {hover.reason}</>}
                </>
              )
            ) : (
              <>Point at a kilometre to see why. Click it to open the block.</>
            )}
          </div>
          <div className="hot-legend">
            {BINS.map((b) => (
              <span key={b.label}>
                <i style={{ background: b.color }} /> {b.label}
              </span>
            ))}
            <span>
              <i className="thin" /> too little data
            </span>
          </div>
        </div>
      )}

      {table && (
        <div className="hot-table">
          <table>
            <thead>
              <tr>
                <th>Block</th>
                <th>Vehicle-min</th>
                <th>Over the limit</th>
                <th>Worst</th>
                <th>Limit most broken</th>
              </tr>
            </thead>
            <tbody>
              {[...hs.cells].sort((a, b) => b.overSecs - a.overSecs).map((x) => (
                <tr key={`${x.dir}-${x.index}`}>
                  <td>km {x.kmStart}–{x.kmEnd} {x.dir === "up" ? "→" : "←"}</td>
                  <td>{vehMin(x.secs)}</td>
                  <td>{x.secs >= MIN_SECS ? `${pct(x)}%` : "too little data"}</td>
                  <td>{x.overSecs ? `+${x.worstOverKmh} km/h` : "—"}</td>
                  <td>{x.reason ?? "—"}</td>
                </tr>
              ))}
              {!hs.cells.length && (
                <tr>
                  <td colSpan={5}>No moving vehicles yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="hot-act">
        <div className="k hot-k">ACT HERE FIRST</div>
        {hs.top.length ? (
          <ol>
            {hs.top.map((x) => (
              <li key={`${x.dir}-${x.index}`}>
                <button className="linkish" onClick={() => onPick?.(`${x.dir}-${x.index}`)}>
                  km {x.kmStart}–{x.kmEnd} {x.dir === "up" ? "→" : "←"} {dirName(c, x.dir)}
                </button>{" "}
                · <b>{pct(x)}%</b> of moving time over · worst +{x.worstOverKmh} km/h
                <FixCard c={x} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="note" style={{ margin: "4px 0 0" }}>
            {total < MIN_SECS ? "Waiting for moving vehicles." : "No kilometre has 10% or more of its moving time over the limit."}
          </p>
        )}
        <p className="note" style={{ margin: "6px 0 0" }}>
          Costs are rough one-site ranges for comparison, not a tender estimate. Zones marked (example) are not in OpenStreetMap yet; the rest are mapped.{" "}
          From the phones already on the road: no cameras needed to find where to put the next one. Positions are anonymous; only per-kilometre totals are kept, for one hour.
          {sim ? " 🎭 Includes the simulated fleet, 40% of which ignores advice, so this shows the method, not a measured result." : ""}
        </p>
      </div>
    </div>
  );
}
