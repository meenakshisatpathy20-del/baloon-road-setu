/**
 * Depth and motion for the desktop pages: cards rise into view as you scroll, and tilt a little in 3D under
 * the pointer. Never on the cab (a driver's screen stays still), and never when the phone asks for less motion.
 */
const REVEAL = ".card, .idea-card, .ai-card, .road-kind, .sc-tile, .screen-card";
const TILT = ".idea-card, .ai-card, .road-kind, .sc-tile, .path-card, .screen-card";

export function startMotion() {
  if (typeof window === "undefined") return;
  const still = () => location.pathname.startsWith("/cab") || matchMedia("(prefers-reduced-motion: reduce)").matches;

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
    },
    { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
  );
  const seen = new WeakSet<Element>();
  const scan = () => {
    if (still()) return;
    let i = 0;
    document.querySelectorAll(REVEAL).forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight) return; // already on screen: no flash
      el.classList.add("reveal");
      (el as HTMLElement).style.setProperty("--d", `${(i++ % 4) * 70}ms`);
      io.observe(el);
    });
  };
  new MutationObserver(() => requestAnimationFrame(scan)).observe(document.body, { childList: true, subtree: true });
  scan();

  let raf = 0;
  document.addEventListener("pointermove", (ev) => {
    if (still() || ev.pointerType !== "mouse") return;
    const el = (ev.target as Element | null)?.closest?.(TILT) as HTMLElement | null;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      document.querySelectorAll<HTMLElement>(".tilting").forEach((x) => x !== el && (x.classList.remove("tilting"), x.style.removeProperty("--rx"), x.style.removeProperty("--ry")));
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
      el.classList.add("tilting");
      el.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
      el.style.setProperty("--ry", `${(x * 8).toFixed(2)}deg`);
      el.style.setProperty("--mx", `${((x + 0.5) * 100).toFixed(0)}%`);
      el.style.setProperty("--my", `${((y + 0.5) * 100).toFixed(0)}%`);
    });
  });
}
