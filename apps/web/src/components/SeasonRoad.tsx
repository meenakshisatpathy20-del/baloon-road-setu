import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { advisedMaxKmh, CORRIDORS, type Surface } from "@roadsetu/brain";

/**
 * One road, every season, in 3D: the sky, the weather and the road surface change, and the sign at the
 * roadside shows the engine's own safe speed for a car there. It is the picture for the pitch; the driver's
 * cab stays plain. It sleeps when off screen and draws one still frame when the phone asks for less motion.
 */
type Season = { id: string; icon: string; label: string; hi: string; vis: number | null; surface: Surface; sky: number; fog: number; fogNear: number; fogFar: number; road: number; shine: number; particles: "none" | "rain" | "snow" | "dust"; night?: boolean; ground: number };
const SEASONS: Season[] = [
  { id: "clear", icon: "☀️", label: "Clear", hi: "साफ़ मौसम", vis: null, surface: "dry", sky: 0x9fd3ff, fog: 0xcfe6ff, fogNear: 60, fogFar: 220, road: 0x3b4252, shine: 0.1, particles: "none", ground: 0x7cb342 },
  { id: "rain", icon: "🌧️", label: "Monsoon rain", hi: "बारिश, सड़क गीली", vis: null, surface: "wet", sky: 0x5d6d7e, fog: 0x7f8c99, fogNear: 30, fogFar: 140, road: 0x1f2633, shine: 0.85, particles: "rain", ground: 0x4e7d3a },
  { id: "fog", icon: "🌫️", label: "Dense fog · 150 m", hi: "घनी धुंध", vis: 150, surface: "dry", sky: 0xd9dde3, fog: 0xd9dde3, fogNear: 4, fogFar: 42, road: 0x4a5160, shine: 0.15, particles: "none", ground: 0x8a9a7b },
  { id: "snow", icon: "❄️", label: "Snow", hi: "बर्फ़बारी", vis: null, surface: "snow", sky: 0xc9d6e3, fog: 0xe3ebf3, fogNear: 20, fogFar: 120, road: 0xdfe7ef, shine: 0.25, particles: "snow", ground: 0xf4f8fb },
  { id: "ice", icon: "🧊", label: "Black ice", hi: "सड़क पर जमी बर्फ़", vis: null, surface: "ice", sky: 0x6c8fb3, fog: 0xa9c2dc, fogNear: 40, fogFar: 180, road: 0x2a3a52, shine: 1, particles: "none", ground: 0xe6eef6 },
  { id: "dust", icon: "🏜️", label: "Dust storm · 120 m", hi: "आँधी, धूल", vis: 120, surface: "dry", sky: 0xc79a5b, fog: 0xc8a06a, fogNear: 4, fogFar: 40, road: 0x5a4a3a, shine: 0.1, particles: "dust", ground: 0xd2b48c },
  { id: "night", icon: "🌙", label: "Night, unlit", hi: "रात, बिना रोशनी", vis: 60, surface: "dry", sky: 0x0b1530, fog: 0x0b1530, fogNear: 10, fogFar: 70, road: 0x1a1f2b, shine: 0.3, particles: "none", night: true, ground: 0x15240f },
];

function speedFor(s: Season): number {
  const posted = CORRIDORS["yamuna-mathura"].postedKmh.car;
  return advisedMaxKmh(s.vis, "car", posted, s.surface) ?? 0;
}

function signTexture(kmh: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.fill();
  g.lineWidth = 30; g.strokeStyle = "#d62828";
  g.beginPath(); g.arc(128, 128, 104, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#111"; g.font = "800 108px Noto Sans, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(String(kmh), 128, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function SeasonRoad() {
  const host = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(2);
  const [auto, setAuto] = useState(true);
  const setSeason = useRef<(s: Season) => void>(() => {});

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = innerWidth < 700;
    const renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    camera.position.set(0, 3.2, 8);
    camera.lookAt(0, 1.5, -30);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1.1);
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(20, 30, 10);
    scene.add(hemi, sun);

    // Ground and road.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0x7cb342 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.8, metalness: 0.1 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 400), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.01, -150);
    scene.add(road);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const dashes: THREE.Mesh[] = [];
    for (let i = 0; i < 40; i++) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 2.5), dashMat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(0, 0.02, -i * 6);
      scene.add(d);
      dashes.push(d);
    }
    // Trees on both sides.
    const trees: THREE.Group[] = [];
    const leaf = new THREE.MeshLambertMaterial({ color: 0x2e7d32 });
    const trunk = new THREE.MeshLambertMaterial({ color: 0x6d4c41 });
    for (let i = 0; i < 26; i++) {
      const t = new THREE.Group();
      const c = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.6, 7), leaf);
      c.position.y = 2.6;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 1, 6), trunk);
      s.position.y = 0.5;
      t.add(c, s);
      t.position.set((i % 2 ? 1 : -1) * (8 + Math.random() * 6), 0, -i * 9);
      scene.add(t);
      trees.push(t);
    }
    // The car ahead (tail-lights glow at night and in fog).
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 3.6), new THREE.MeshStandardMaterial({ color: 0xff9933, roughness: 0.4 }));
    body.position.y = 0.6;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.8), new THREE.MeshStandardMaterial({ color: 0x1f3b73, roughness: 0.2 }));
    cabin.position.set(0, 1.2, 0.2);
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.05), tailMat);
    tl.position.set(-0.6, 0.75, 1.82);
    const tr = tl.clone();
    tr.position.x = 0.6;
    car.add(body, cabin, tl, tr);
    car.position.set(-2, 0, -14);
    scene.add(car);
    const tailGlow = new THREE.PointLight(0xff3333, 0, 12);
    tailGlow.position.set(-2, 1, -12);
    scene.add(tailGlow);
    const headlights = new THREE.SpotLight(0xfff4d6, 0, 70, 0.45, 0.6);
    headlights.position.set(0, 2, 6);
    headlights.target.position.set(0, 0, -40);
    scene.add(headlights, headlights.target);

    // The speed sign.
    const sign = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8), new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.6, roughness: 0.4 }));
    pole.position.y = 1.6;
    const faceMat = new THREE.MeshBasicMaterial({ map: signTexture(0), transparent: true });
    const face = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), faceMat);
    face.position.y = 3.6;
    sign.add(pole, face);
    sign.position.set(5.6, 0, -10);
    sign.rotation.y = -0.35;
    scene.add(sign);

    // Weather particles.
    const N = small ? 700 : 1600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 25;
      pos[i * 3 + 2] = -Math.random() * 80 + 8;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.8, depthWrite: false });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    scene.fog = new THREE.Fog(0xd9dde3, 4, 42);
    let cur: Season = SEASONS[2];
    let signPop = 1;
    const colorTo = (c: THREE.Color, hex: number, k: number) => c.lerp(new THREE.Color(hex), k);

    setSeason.current = (s: Season) => {
      cur = s;
      faceMat.map?.dispose();
      faceMat.map = signTexture(speedFor(s));
      faceMat.needsUpdate = true;
      signPop = 0;
      points.visible = s.particles !== "none";
      pMat.color.set(s.particles === "dust" ? 0xd9b27c : 0xffffff);
      pMat.size = s.particles === "rain" ? 0.08 : s.particles === "snow" ? 0.22 : 0.16;
      pMat.opacity = s.particles === "rain" ? 0.55 : 0.85;
      leaf.color.set(s.id === "snow" || s.id === "ice" ? 0xdfe9f1 : s.id === "dust" ? 0x9c8a4a : 0x2e7d32);
    };
    setSeason.current(cur);

    let w = 0, h = 0;
    const resize = () => {
      w = el.clientWidth;
      h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    let mx = 0, my = 0;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mx = (e.clientX - r.left) / r.width - 0.5;
      my = (e.clientY - r.top) / r.height - 0.5;
    };
    el.addEventListener("pointermove", onMove);

    let raf = 0, last = performance.now();
    const fog = scene.fog as THREE.Fog;
    const bg = new THREE.Color(0xd9dde3);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = Math.min(1, dt * 2.5);
      // Ease every colour and distance toward the season.
      colorTo(bg, cur.sky, k);
      scene.background = bg;
      colorTo(fog.color, cur.fog, k);
      fog.near += (cur.fogNear - fog.near) * k;
      fog.far += (cur.fogFar - fog.far) * k;
      colorTo(roadMat.color, cur.road, k);
      roadMat.roughness += (1 - cur.shine - roadMat.roughness) * k;
      roadMat.metalness += (cur.shine * 0.6 - roadMat.metalness) * k;
      colorTo((ground.material as THREE.MeshLambertMaterial).color, cur.ground, k);
      hemi.intensity += ((cur.night ? 0.15 : 1.1) - hemi.intensity) * k;
      sun.intensity += ((cur.night ? 0 : 1.2) - sun.intensity) * k;
      headlights.intensity += ((cur.night ? 60 : 0) - headlights.intensity) * k;
      tailGlow.intensity += ((cur.night || cur.vis ? 6 : 0) - tailGlow.intensity) * k;

      // Motion: the road flows toward us at a pace that follows the safe speed.
      const v = (speedFor(cur) / 100) * 18 * dt;
      for (const d of dashes) { d.position.z += v; if (d.position.z > 8) d.position.z -= 240; }
      for (const t of trees) { t.position.z += v; if (t.position.z > 10) t.position.z -= 234; }
      car.position.z = -14 + Math.sin(now / 1400) * 1.2;
      tailGlow.position.z = car.position.z + 2;
      sign.position.z += v * 0.15;
      if (sign.position.z > -6) sign.position.z = -16;
      signPop = Math.min(1, signPop + dt * 2.4);
      const pop = 1 + Math.sin(signPop * Math.PI) * 0.35;
      face.scale.setScalar(pop);
      face.rotation.y = (1 - signPop) * Math.PI * 2;

      if (points.visible) {
        const a = pGeo.attributes.position as THREE.BufferAttribute;
        const fall = cur.particles === "rain" ? 28 : cur.particles === "snow" ? 2.2 : 1;
        const drift = cur.particles === "dust" ? 9 : cur.particles === "snow" ? 0.6 : 0;
        for (let i = 0; i < N; i++) {
          let y = a.getY(i) - fall * dt;
          let x = a.getX(i) + drift * dt + (cur.particles === "snow" ? Math.sin(now / 900 + i) * 0.01 : 0);
          if (y < 0) y += 25;
          if (x > 30) x -= 60;
          a.setXY(i, x, y);
        }
        a.needsUpdate = true;
      }
      camera.position.x += (mx * 1.6 - camera.position.x) * 0.05;
      camera.position.y += (3.2 - my * 1.2 - camera.position.y) * 0.05;
      camera.lookAt(0, 1.5, -30);
      renderer.render(scene, camera);
    };
    if (still) {
      // One finished frame, no animation.
      fog.near = cur.fogNear; fog.far = cur.fogFar; signPop = 1;
      requestAnimationFrame((t) => { frame(t); cancelAnimationFrame(raf); });
    } else raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      el.removeEventListener("pointermove", onMove);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    setSeason.current(SEASONS[idx]);
  }, [idx]);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % SEASONS.length), 4200);
    return () => clearInterval(t);
  }, [auto]);

  const s = SEASONS[idx];
  return (
    <div className="season-road">
      <div ref={host} className="sr-canvas" aria-label={`3D road: ${s.label}. Safe speed for a car ${speedFor(s)} km/h.`} role="img" />
      <div className="sr-hud">
        <span className="sr-season" key={s.id}>{s.icon} {s.label}<small className="deva">{s.hi}</small></span>
        <span className="sr-speed" key={`k${s.id}`}><b>{speedFor(s)}</b> km/h<small>safe for a car · posted 100</small></span>
      </div>
      <div className="sr-pills" role="group" aria-label="Choose a season">
        {SEASONS.map((x, i) => (
          <button key={x.id} className={i === idx ? "on" : ""} onClick={() => { setAuto(false); setIdx(i); }} aria-pressed={i === idx}>
            {x.icon}<span>{x.label.split(" ·")[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
