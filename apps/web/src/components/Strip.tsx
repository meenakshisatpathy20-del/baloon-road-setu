import type { BlockSignal, Dir, WorldState } from "../api";
import { dirName, STATE_LABEL } from "../api";

/** The block strip: one tile per 1 km block, one row per carriageway, vehicles as dots. */
export function Strip({ state, kmFrom, kmTo, dirs = ["up", "down"], onPick, highlight }: {
  state: WorldState;
  kmFrom: number;
  kmTo: number;
  dirs?: Dir[];
  onPick?: (s: BlockSignal) => void;
  highlight?: string;
}) {
  const n = kmTo - kmFrom;
  const cols = `90px repeat(${n}, 1fr)`;
  return (
    <div role="table" aria-label="Block signals" className="strip-scroll">
      {dirs.map((dir) => {
        const sigs = state.snapshot.signals.filter((s) => s.dir === dir && s.kmStart >= kmFrom && s.kmStart < kmTo).sort((a, b) => a.kmStart - b.kmStart);
        return (
          <div key={dir} className="strip-row" style={{ gridTemplateColumns: cols }} role="row">
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>
              {dir === "up" ? `→ ${dirName(state.corridor, "up")}` : `← ${dirName(state.corridor, "down")}`}
            </div>
            {sigs.map((s) => {
              const here = state.vehicles.filter((v) => v.dir === dir && v.km >= s.kmStart && v.km < s.kmEnd);
              return (
                <button
                  key={s.blockId}
                  role="cell"
                  className={`blk ${s.state}`}
                  style={highlight === s.blockId ? { outline: "3px solid var(--navy)", outlineOffset: 1 } : undefined}
                  title={`km ${s.kmStart}–${s.kmEnd} · ${STATE_LABEL[s.state].en}${s.visM ? ` · ${s.visM} m` : ""}\n${s.reason}`}
                  aria-label={`km ${s.kmStart} ${dir}: ${STATE_LABEL[s.state].en}`}
                  onClick={() => onPick?.(s)}
                >
                  {s.state === "slow" && s.maxKmh ? s.maxKmh.car : s.state === "hold" ? "H" : s.state === "danger" ? "!" : ""}
                  {here.slice(0, 3).map((v, i) => (
                    <span key={v.id} className={`veh ${v.id.startsWith("phone-") ? "me" : ""}`} style={{ left: `${12 + i * 28}%` }} />
                  ))}
                </button>
              );
            })}
          </div>
        );
      })}
      <div className="kmrow" style={{ gridTemplateColumns: cols }}>
        <span />
        {Array.from({ length: n }, (_, i) => (
          <span key={i}>{i % 2 === 0 ? kmFrom + i : ""}</span>
        ))}
      </div>
    </div>
  );
}

export function Legend() {
  const items: [string, string][] = [
    ["var(--go)", "Clear (fresh evidence)"],
    ["var(--slow)", "Slow: max speed"],
    ["var(--stop)", "Danger ahead"],
    ["var(--hold)", "Hold: under 50 m"],
    ["#c9d0da", "No fresh data"],
  ];
  return (
    <div className="chips" style={{ fontSize: 12 }}>
      {items.map(([c, l]) => (
        <span key={l}>
          <span className="dot" style={{ background: c }} />
          {l}
        </span>
      ))}
    </div>
  );
}
