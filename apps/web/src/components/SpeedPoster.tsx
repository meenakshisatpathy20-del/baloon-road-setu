import { advisedMaxKmh, CORRIDORS, defectCapKmh, type Surface, type VehicleKind } from "@roadsetu/brain";

/** One picture instead of a paragraph: the safe speed per vehicle and condition, computed by the same engine as the cab. */
const KINDS: [VehicleKind, string, string][] = [
  ["car", "🚗", "Car"],
  ["two_wheeler", "🏍️", "Bike"],
  ["truck", "🚚", "Truck"],
  ["bus", "🚌", "Bus"],
  ["school_van", "🚐", "School van"],
  ["tractor", "🚜", "Tractor"],
];
const ROWS: { icon: string; label: string; vis: number | null; surface: Surface; pothole?: boolean; tone: string }[] = [
  { icon: "☀️", label: "Clear", vis: null, surface: "dry", tone: "ok" },
  { icon: "🌧️", label: "Rain", vis: null, surface: "wet", tone: "wet" },
  { icon: "🌫️", label: "Fog 150 m", vis: 150, surface: "dry", tone: "fog" },
  { icon: "🌫️", label: "Fog 40 m", vis: 40, surface: "dry", tone: "hold" },
  { icon: "❄️", label: "Snow", vis: null, surface: "snow", tone: "snow" },
  { icon: "🧊", label: "Black ice", vis: null, surface: "ice", tone: "ice" },
  { icon: "🕳️", label: "Potholes", vis: null, surface: "dry", pothole: true, tone: "pot" },
];

function Sign({ v, i }: { v: number | null; i: number }) {
  return (
    <span className={`sp-sign${v == null ? " hold" : ""}`} style={{ animationDelay: `${i * 35}ms` }}>
      {v == null ? "HOLD" : v}
    </span>
  );
}

export function SpeedPoster() {
  const posted = CORRIDORS["yamuna-mathura"].postedKmh;
  let i = 0;
  return (
    <div className="speed-poster" role="table" aria-label="Safe speed by vehicle and condition, Yamuna Expressway">
      <div className="sp-row sp-head" role="row">
        <span />
        {KINDS.map(([k, icon, name]) => (
          <span key={k} className="sp-kind" role="columnheader"><span className="sp-veh" aria-hidden="true">{icon}</span>{name}</span>
        ))}
      </div>
      {ROWS.map((r) => (
        <div key={r.label} className={`sp-row tone-${r.tone}`} role="row">
          <span className="sp-cond" role="rowheader"><span aria-hidden="true">{r.icon}</span> {r.label}</span>
          {KINDS.map(([k]) => {
            const base = advisedMaxKmh(r.vis, k, posted[k], r.surface);
            const v = base == null ? null : r.pothole ? Math.min(base, defectCapKmh(["potholes"], k, Date.now())) : base;
            return <Sign key={k} v={v} i={i++} />;
          })}
        </div>
      ))}
      <p className="sp-foot">km/h on the Yamuna Expressway · HOLD = no speed number, convoy behind a patrol · worked out live by the RoadSetu engine</p>
    </div>
  );
}
