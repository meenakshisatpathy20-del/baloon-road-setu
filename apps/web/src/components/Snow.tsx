import { useEffect, useRef } from "react";

/**
 * Light falling snow drawn on a 2D canvas: flakes of three depths, a slow wind that changes,
 * and six-armed crystals for the near layer. Off when the user prefers reduced motion,
 * and never used on the driving screen.
 */
export function Snow({ density = 110, className = "snow-canvas" }: { density?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let w = 0;
    let h = 0;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const flakes = Array.from({ length: density }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      z: Math.random(), // depth: 0 far, 1 near
      phase: Math.random() * Math.PI * 2,
      spin: Math.random() * Math.PI,
    }));
    let raf = 0;
    let t = 0;
    const crystal = (x: number, y: number, r: number, rot: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(r * 0.28, -r * 0.8);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(-r * 0.28, -r * 0.8);
        ctx.rotate(Math.PI / 3);
      }
      ctx.stroke();
      ctx.restore();
    };
    const frame = () => {
      t += 0.016;
      const wind = Math.sin(t * 0.25) * 0.6 + 0.3;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        const speed = 0.25 + f.z * 0.9;
        f.y += speed;
        f.x += wind * (0.3 + f.z) + Math.sin(t + f.phase) * 0.25;
        f.spin += 0.004 + f.z * 0.01;
        if (f.y > h + 10) {
          f.y = -10;
          f.x = Math.random() * w;
        }
        if (f.x > w + 10) f.x = -10;
        if (f.x < -10) f.x = w + 10;
        const alpha = 0.35 + f.z * 0.55;
        if (f.z > 0.82) {
          ctx.strokeStyle = `rgba(160, 190, 228, ${alpha})`;
          ctx.lineWidth = 1.1;
          crystal(f.x, f.y, 3 + f.z * 4, f.spin);
        } else {
          ctx.fillStyle = `rgba(150, 180, 220, ${alpha})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, 0.8 + f.z * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [density]);
  return <canvas ref={ref} className={className} aria-hidden="true" style={{ width: "100%", height: "100%" }} />;
}
