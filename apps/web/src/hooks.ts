import { useEffect, useState } from "react";
import { get, liveSocket, post, saveStaffCode, staffCode, type WorldState } from "./api";

/** Live state of one world over WebSocket, with the time of the last message (for "signal lost"). */
export function useWorld(world: string) {
  const [state, setState] = useState<WorldState | null>(null);
  const [lastBeat, setLastBeat] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setState(null);
    setError(null);
    get<WorldState>(`/api/state?world=${encodeURIComponent(world)}`)
      .then((s) => {
        setState(s);
        setLastBeat(Date.now());
      })
      .catch((e) => setError(e.message));
    return liveSocket({ world, role: "control" }, (m) => m.type === "state" && setState(m.state), setLastBeat);
  }, [world]);
  return { state, lastBeat, error };
}

/** Re-render every `ms` (for ages and heartbeats). */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function setWorldInUrl(world: string) {
  const u = new URL(location.href);
  u.searchParams.set("world", world);
  history.replaceState(null, "", u);
}

/**
 * Returns a world this browser can act on with its staff code. The public world and worlds
 * created elsewhere are read-only here, so a private sandbox is created (and put in the URL).
 */
export async function ensureSandbox(world: string, setWorld: (w: string) => void, corridor?: string): Promise<{ world: string; code: string }> {
  const known = staffCode(world);
  if (world !== "public" && known && !corridor) return { world, code: known };
  const r = await post<{ world: string; staffCode: string }>("/api/worlds", corridor ? { corridor } : {});
  saveStaffCode(r.world, r.staffCode);
  setWorldInUrl(r.world);
  setWorld(r.world);
  return { world: r.world, code: r.staffCode };
}
