import { Alert } from "./pages/Alert";
import { useEffect, useState } from "react";
import { Landing } from "./pages/Landing";
import { Cab } from "./pages/Cab";
import { Reporter } from "./pages/Reporter";
import { Control } from "./pages/Control";
import { Feed } from "./pages/Feed";
import { Method } from "./pages/Method";
import { Scorecard } from "./pages/Scorecard";
import { Board } from "./pages/Board";
import { Fleet } from "./pages/Fleet";
import { Pitch } from "./pages/Pitch";

/** Tiny path router: every screen is one link, so a judge never installs anything. */
export function navigate(to: string) {
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  if (path.startsWith("/alert")) return <Alert />;
  if (path.startsWith("/cab")) return <Cab />;
  if (path.startsWith("/reporter")) return <Reporter />;
  if (path.startsWith("/control")) return <Control />;
  if (path.startsWith("/feed")) return <Feed />;
  if (path.startsWith("/method")) return <Method />;
  if (path.startsWith("/scorecard")) return <Scorecard />;
  if (path.startsWith("/board")) return <Board />;
  if (path.startsWith("/fleet")) return <Fleet />;
  if (path.startsWith("/pitch")) return <Pitch />;
  return <Landing />;
}
