import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { WorldState } from "../api";

const COLORS: Record<string, number> = {
  clear: 0x15803d,
  slow: 0xf2b705,
  danger: 0xd92d20,
  hold: 0x6d28d9,
  nodata: 0x98a2b3,
};
const KM = 14; // scene units per km

/**
 * A live 3D view of one carriageway in winter: snow fields, snow-laden pines, gantries with a
 * snow cap every block, falling snow, and fog whose density follows the worst trusted visibility.
 * Every gantry lamp is the real block signal from the server; every vehicle is a real position
 * (simulated vehicles are labelled in the legend). Nothing here is decoration-only data.
 */
export function WinterScene({ state, kmFrom, kmTo, dir = "up" }: { state: WorldState | null; kmFrom: number; kmTo: number; dir?: "up" | "down" }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ update: (s: WorldState) => void } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const sky = new THREE.Color(0xe4edf7);
    scene.background = sky;
    scene.fog = new THREE.Fog(0xe4edf7, 40, 260);

    const camera = new THREE.PerspectiveCamera(42, el.clientWidth / el.clientHeight, 0.5, 600);
    const length = (kmTo - kmFrom) * KM;
    const zOf = (km: number) => -(dir === "up" ? km - kmFrom : kmTo - km) * KM;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d8ea, 1.25));
    const sun = new THREE.DirectionalLight(0xfff6e8, 1.1);
    sun.position.set(-40, 60, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 200 });
    scene.add(sun);

    // Snow field and soft hills.
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.95 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, length + 400, 40, 40), snowMat);
    const gp = ground.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i);
      if (Math.abs(x) > 22) gp.setZ(i, Math.sin(x * 0.05) * Math.cos(gp.getY(i) * 0.03) * 3 + (Math.abs(x) - 22) * 0.06);
    }
    ground.geometry.computeVertexNormals();
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -length / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    for (let i = 0; i < 14; i++) {
      const hill = new THREE.Mesh(new THREE.IcosahedronGeometry(30 + Math.random() * 30, 1), snowMat);
      hill.scale.y = 0.35 + Math.random() * 0.2;
      const side = i % 2 ? 1 : -1;
      hill.position.set(side * (90 + Math.random() * 80), -4, -Math.random() * (length + 120));
      scene.add(hill);
    }

    // Road: asphalt with a light dusting at the edges, white edge lines, dashed centre line.
    const road = new THREE.Mesh(new THREE.PlaneGeometry(14, length + 200), new THREE.MeshStandardMaterial({ color: 0x4a5160, roughness: 0.9 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.02, -length / 2);
    road.receiveShadow = true;
    scene.add(road);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const x of [-6.6, 6.6]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.25, length + 200), lineMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(x, 0.04, -length / 2);
      scene.add(l);
    }
    const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 3), lineMat, Math.ceil((length + 200) / 8));
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < dash.count; i++) {
      m4.makeRotationX(-Math.PI / 2).setPosition(0, 0.05, 60 - i * 8);
      dash.setMatrixAt(i, m4);
    }
    scene.add(dash);
    // Snow banks along the shoulders.
    for (const x of [-8.6, 8.6]) {
      const bank = new THREE.Mesh(new THREE.CapsuleGeometry(0.9, length + 200, 4, 8), snowMat);
      bank.rotation.x = Math.PI / 2;
      bank.scale.set(1.6, 1, 0.5);
      bank.position.set(x, 0.1, -length / 2);
      scene.add(bank);
    }

    // Snow-laden pines (instanced: trunks, two foliage tiers, two snow caps).
    const treeCount = 140;
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2, 6), new THREE.MeshStandardMaterial({ color: 0x7a5a3c }), treeCount);
    const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 4.2, 7), new THREE.MeshStandardMaterial({ color: 0x2c6a4c, roughness: 0.8 }), treeCount);
    const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 3.4, 7), new THREE.MeshStandardMaterial({ color: 0x347a57, roughness: 0.8 }), treeCount);
    const cap = new THREE.InstancedMesh(new THREE.ConeGeometry(0.95, 1.6, 7), snowMat, treeCount);
    const cap2 = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.6, 2.35, 0.5, 7), snowMat, treeCount);
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (let i = 0; i < treeCount; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (13 + Math.random() * 45);
      const z = 40 - Math.random() * (length + 160);
      const k = 0.7 + Math.random() * 0.8;
      s.set(k, k, k);
      const put = (mesh: THREE.InstancedMesh, y: number) => mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y * k, z), q, s));
      put(trunk, 1);
      put(tier1, 3.6);
      put(tier2, 5.6);
      put(cap, 6.7);
      put(cap2, 3.8);
    }
    for (const t of [trunk, tier1, tier2, cap, cap2]) {
      t.castShadow = true;
      scene.add(t);
    }

    // Gantries: one per block, with a lamp panel and a snow cap. Lamps are updated from state.
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b97a8, metalness: 0.5, roughness: 0.4 });
    const lamps = new Map<number, { mat: THREE.MeshBasicMaterial; glow: THREE.PointLight; panel: THREE.Mesh; halo: THREE.Sprite }>();
    // A soft halo texture: lamps stay visible through fog, as real signal lights do.
    const haloTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const x = c.getContext("2d")!;
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.35, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = g;
      x.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    const firstBlock = Math.ceil(kmFrom);
    for (let km = firstBlock; km < kmTo; km++) {
      const z = zOf(km);
      const g = new THREE.Group();
      for (const x of [-7.6, 7.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 7.5, 0.35), steel);
        post.position.set(x, 3.75, 0);
        post.castShadow = true;
        g.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.45, 0.45), steel);
      beam.position.set(0, 7.4, 0);
      g.add(beam);
      const snowcap = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.3, 0.75), snowMat);
      snowcap.position.set(0, 7.75, 0);
      g.add(snowcap);
      const board = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.2, 0.25), new THREE.MeshStandardMaterial({ color: 0x0b2a5c }));
      board.position.set(-2.5, 6, 0.2);
      g.add(board);
      const mat = new THREE.MeshBasicMaterial({ color: 0x5b6472, fog: false });
      const panel = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24), mat);
      panel.position.set(-2.5, 6, 0.36);
      g.add(panel);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      halo.scale.set(6, 6, 1);
      halo.position.set(-2.5, 6, 0.6);
      g.add(halo);
      const boardCap = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.25, 0.5), snowMat);
      boardCap.position.set(-2.5, 7.2, 0.2);
      g.add(boardCap);
      const glow = new THREE.PointLight(COLORS.nodata, 0, 26, 2);
      glow.position.set(-2.5, 5.5, 2);
      g.add(glow);
      g.position.z = z - (dir === "up" ? 0 : KM);
      scene.add(g);
      lamps.set(km, { mat, glow, panel, halo });
    }

    // Vehicles (pooled meshes).
    const pool: THREE.Group[] = [];
    const bodyMats = {
      car: new THREE.MeshStandardMaterial({ color: 0xe9eef5, metalness: 0.3, roughness: 0.5 }),
      truck: new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.6 }),
      bus: new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 }),
      two_wheeler: new THREE.MeshStandardMaterial({ color: 0x334155 }),
      tractor: new THREE.MeshStandardMaterial({ color: 0x15803d }),
      phone: new THREE.MeshStandardMaterial({ color: 0xff9933, emissive: 0xff9933, emissiveIntensity: 0.35 }),
    };
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2200, emissiveIntensity: 1.5 });
    const hazardMat = new THREE.MeshStandardMaterial({ color: 0x553300, emissive: 0xff9900, emissiveIntensity: 2 });
    const makeVehicle = () => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), bodyMats.car);
      body.castShadow = true;
      body.name = "body";
      g.add(body);
      const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 1), snowMat);
      roofSnow.name = "roof";
      g.add(roofSnow);
      for (const x of [-0.4, 0.4]) {
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.05), tailMat);
        tl.name = "tail";
        tl.position.set(x, 0, 0);
        g.add(tl);
      }
      scene.add(g);
      return g;
    };

    // Falling snow (points), drifting with a slow wind.
    const flakeCount = reduce ? 0 : 2600;
    const flakeGeo = new THREE.BufferGeometry();
    const fp = new Float32Array(flakeCount * 3);
    for (let i = 0; i < flakeCount; i++) {
      fp[i * 3] = (Math.random() - 0.5) * 120;
      fp[i * 3 + 1] = Math.random() * 40;
      fp[i * 3 + 2] = 20 - Math.random() * 170;
    }
    flakeGeo.setAttribute("position", new THREE.BufferAttribute(fp, 3));
    const flakeTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const x = c.getContext("2d")!;
      const grd = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = grd;
      x.fillRect(0, 0, 32, 32);
      return new THREE.CanvasTexture(c);
    })();
    const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ size: 0.45, map: flakeTex, transparent: true, depthWrite: false, color: 0xffffff }));
    scene.add(flakes);

    // State → scene.
    let targetFar = 260;
    let hazardOn = false;
    let blinkers: THREE.Mesh[] = [];
    api.current = {
      update(st: WorldState) {
        for (const sig of st.snapshot.signals) {
          if (sig.dir !== dir) continue;
          const lamp = lamps.get(Math.round(sig.kmStart));
          if (!lamp) continue;
          const c = COLORS[sig.state] ?? COLORS.nodata;
          lamp.mat.color.setHex(sig.state === "nodata" ? 0x5b6472 : c);
          (lamp.halo.material as THREE.SpriteMaterial).color.setHex(c);
          (lamp.halo.material as THREE.SpriteMaterial).opacity = sig.state === "nodata" ? 0 : 0.85;
          lamp.glow.color.setHex(c);
          lamp.glow.intensity = sig.state === "nodata" ? 0 : sig.state === "danger" ? 60 : 30;
          lamp.panel.userData.state = sig.state;
        }
        // Fog follows the worst visibility in view. Scene distances are compressed, so this is a cue, not a measurement.
        const vis = st.snapshot.signals.filter((x) => x.dir === dir && x.visM != null && x.kmEnd > kmFrom && x.kmStart < kmTo).map((x) => x.visM!);
        const worst = vis.length ? Math.min(...vis) : 400;
        targetFar = worst < 60 ? 70 : worst < 110 ? 105 : worst < 220 ? 150 : 260;

        const vs = st.vehicles.filter((v) => v.dir === dir && v.km >= kmFrom - 0.2 && v.km <= kmTo);
        while (pool.length < vs.length) pool.push(makeVehicle());
        blinkers = [];
        hazardOn = false;
        pool.forEach((g, i) => {
          const v = vs[i];
          g.visible = !!v;
          if (!v) return;
          const dims: Record<string, [number, number, number]> = {
            car: [1.9, 1.4, 4.2],
            truck: [2.5, 3.2, 9],
            bus: [2.5, 3, 10],
            two_wheeler: [0.7, 1.4, 2],
            tractor: [2, 2.2, 3.6],
          };
          const [w, h, l] = dims[v.kind] ?? dims.car;
          const body = g.getObjectByName("body") as THREE.Mesh;
          body.scale.set(w, h, l);
          body.position.y = h / 2 + 0.2;
          body.material = v.id.startsWith("phone-") ? bodyMats.phone : bodyMats[v.kind as keyof typeof bodyMats] ?? bodyMats.car;
          const roof = g.getObjectByName("roof")!;
          roof.scale.set(w * 0.96, 1, l * 0.9);
          roof.position.y = h + 0.26;
          const stoppedHere = v.speedKmh < 3;
          g.children.filter((c) => c.name === "tail").forEach((t, k) => {
            t.position.set((k ? 1 : -1) * w * 0.35, 0.8, l / 2 + 0.03);
            (t as THREE.Mesh).material = stoppedHere ? hazardMat : tailMat;
            if (stoppedHere) blinkers.push(t as THREE.Mesh);
          });
          if (stoppedHere) hazardOn = true;
          // Travel direction is "into" the screen: lane on the left for this carriageway.
          const lane = v.kind === "truck" || v.kind === "bus" || v.kind === "tractor" ? -3.3 : 3.1;
          g.userData.tz = zOf(v.km);
          g.userData.x = lane;
          if (g.userData.z === undefined) g.userData.z = g.userData.tz;
        });
      },
    };

    let raf = 0;
    let t0 = performance.now();
    const clock = new THREE.Clock();
    const frame = () => {
      const dt = Math.min(0.05, clock.getDelta());
      const t = (performance.now() - t0) / 1000;
      const fog = scene.fog as THREE.Fog;
      fog.far += (targetFar - fog.far) * 0.03;
      fog.near = fog.far * 0.12;
      // Camera: slow glide above the road with a gentle sway.
      const sway = reduce ? 0 : Math.sin(t * 0.15);
      camera.position.set(-5 + sway * 3, 13 + sway, 26);
      camera.lookAt(0, 2, -70);
      if (flakeCount) {
        const p = flakeGeo.attributes.position as THREE.BufferAttribute;
        const wind = Math.sin(t * 0.2) * 1.5;
        for (let i = 0; i < flakeCount; i++) {
          let y = p.getY(i) - dt * (3 + (i % 7) * 0.5);
          let x = p.getX(i) + dt * (wind + Math.sin(t + i) * 0.6);
          if (y < 0) {
            y = 40;
            x = (Math.random() - 0.5) * 120;
          }
          p.setXYZ(i, x, y, p.getZ(i));
        }
        p.needsUpdate = true;
      }
      for (const g of pool) {
        if (g.userData.tz === undefined) continue;
        g.userData.z += (g.userData.tz - g.userData.z) * 0.08;
        g.position.set(g.userData.x, 0, g.userData.z);
      }
      if (hazardOn) {
        const on = Math.floor(t * 2.5) % 2 === 0;
        hazardMat.emissiveIntensity = on ? 3 : 0.1;
        blinkers.forEach((b) => (b.visible = true));
      }
      for (const { halo, panel } of lamps.values()) {
        const st = panel.userData.state;
        const m = halo.material as THREE.SpriteMaterial;
        if (st === "danger") {
          m.opacity = 0.55 + Math.abs(Math.sin(t * 3)) * 0.45;
          halo.scale.setScalar(6 + Math.abs(Math.sin(t * 3)) * 2);
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else {
        clock.getDelta();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const ro = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      api.current = null;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [kmFrom, kmTo, dir]);

  useEffect(() => {
    if (state) api.current?.update(state);
  }, [state]);

  if (failed)
    return (
      <div style={{ padding: 24 }} className="note">
        3D view is not available on this device. The control room strip shows the same live signals.
      </div>
    );
  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}
