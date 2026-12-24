import { useEffect, useState } from "react";
import { liveSocket, post, type CabState } from "../api";
import { CabScreen } from "./CabScreen";

/**
 * A real cab, embedded: it joins the sandbox as a demo car and shows exactly what that driver's
 * phone shows, live. Silent here (the full cab speaks).
 */
export function LivePhone({ world }: { world: string }) {
  const [lang, setLang] = useState<"hi" | "en">("hi");
  const [cab, setCab] = useState<CabState | null>(null);
  useEffect(() => {
    let stop = () => {};
    let alive = true;
    post<{ vehicleId: string; state: CabState }>("/api/cab/join", { world, kind: "car", lang, mode: "demo" }).then((r) => {
      if (!alive) return;
      setCab(r.state);
      stop = liveSocket({ world, role: "cab", vehicleId: r.vehicleId }, (m) => m.type === "cab" && m.state && setCab(m.state), () => {});
    });
    return () => {
      alive = false;
      stop();
    };
  }, [world, lang]);

  return (
    <div className="phone" aria-label="Live driver's phone">
      <div className="phone-inner">
        <div className="cab" style={{ minHeight: 780 }}>
          <div className="cab-bar">
            <span>🚗 {cab ? `km ${cab.km.toFixed(1)} · ${cab.speedKmh} km/h` : "Setu Cab"}</span>
            <button onClick={() => setLang(lang === "hi" ? "en" : "hi")} style={{ border: "1px solid var(--line)", background: "#fff", borderRadius: 8, fontWeight: 700 }}>
              {lang === "hi" ? "EN" : "हिं"}
            </button>
          </div>
          {cab ? (
            <CabScreen msg={cab.message} cab={cab} lang={lang} lost={false} />
          ) : (
            <div className="cab-sig nodata" style={{ fontSize: 30, fontWeight: 700 }}>
              <span style={{ fontSize: 22 }}>Joining the road as a demo car…</span>
            </div>
          )}
          <div className="cab-foot">
            <span>Live driver's phone · demo car 🎭</span>
          </div>
        </div>
      </div>
    </div>
  );
}
