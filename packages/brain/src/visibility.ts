/**
 * Visibility from one camera frame, on the phone, with no network.
 *
 * Fog makes distant things fade towards the colour of the fog itself. How fast they fade with
 * distance is the extinction coefficient β, and the meteorological visibility is 3.0 / β
 * (Koschmieder's law with the WMO 5% contrast threshold).
 *
 * 1. Haze per pixel: the dark-channel prior (He, Sun and Tang, 2009). In a clear outdoor scene almost
 *    every small patch has one very dark colour channel; fog lifts it towards the fog's own colour A.
 *    1 − I/A is then proportional to the transmission t = e^(−β·d).
 * 2. Distance per pixel: a phone held level in a cab sees a flat road. A row y below the horizon
 *    is at distance d = h·f / (y − horizon), where h is the camera height and f the focal length in pixels
 *    (the idea of Hautière et al., 2006, for in-vehicle cameras).
 * 3. Fit −ln t = β·d over the road rows and report 3.0 / β, with how well the fit holds.
 *
 * It is an estimate, so it is sent as one report that needs a second sender, like a driver's answer.
 */

export interface VisibilityEstimate {
  /** Estimated visibility in metres, or null when the frame cannot be read. */
  visM: number | null;
  /** 0–1: how well fading follows distance in this frame. Below 0.5 the estimate is not sent. */
  confidence: number;
  /** Plain reason when visM is null or confidence is low. */
  note: string | null;
  /** Why the frame was refused: the haze method needs daylight, and glare fakes haze. */
  flag?: "night" | "glare";
  /**
   * The optics behind the number, for the cab and the control room to show: the extinction coefficient
   * β (per metre) that Koschmieder's law turns into metres (visibility = 3.0 / β), whether the frame was
   * refused for glare, and the fit confidence. Present on every result.
   */
  optics: Optics;
}

export interface Optics {
  visibilityMeters: number | null;
  /** β in 1/m, from the fit of fading against distance; null when the frame was refused or unreadable. */
  atmosphericExtinctionBeta: number | null;
  /** Oncoming headlights or lamps: refused, because their bloom looks like fog. */
  glareRejected: boolean;
  /** 0–1, the same as confidence. */
  confidenceScore: number;
}

/** Add the optics to a result. β comes from the fit when there is one, else from 3.0 / visibility. */
function result(e: Omit<VisibilityEstimate, "optics">, beta: number | null = null): VisibilityEstimate {
  const b = beta ?? (e.visM != null ? MOR_K / e.visM : null);
  return { ...e, optics: { visibilityMeters: e.visM, atmosphericExtinctionBeta: b != null ? Math.round(b * 10000) / 10000 : null, glareRejected: e.flag === "glare", confidenceScore: e.confidence } };
}

/** Mean brightness below this is night or dusk: the haze model (daylight scattering) does not hold. */
export const NIGHT_MEAN = 0.15;
/** Headlights or street lamps: this share of near-white pixels in a frame that is otherwise dark. */
export const GLARE_SHARE = 0.01;

export interface VisibilityOptions {
  /** Camera height above the road, metres (phone on a dashboard: about 1.3 m; truck cab: about 2.2 m). */
  cameraHeightM?: number;
  /** Horizontal field of view of the camera, degrees. */
  hfovDeg?: number;
  /** Horizon row as a fraction of the height, from the top (phone held level: 0.5). */
  horizon?: number;
}

const PATCH = 3; // half-size of the dark-channel patch (7×7)
const MOR_K = 3.0; // WMO meteorological optical range: contrast threshold 5%
export const VIS_MAX_M = 1000;
export const VIS_MIN_M = 10;

/** Estimate visibility from RGBA pixels (as from a canvas), width w, height h. */
export function estimateVisibility(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, opts: VisibilityOptions = {}): VisibilityEstimate {
  const camH = opts.cameraHeightM ?? 1.3;
  const hfov = ((opts.hfovDeg ?? 65) * Math.PI) / 180;
  const horizon = Math.round((opts.horizon ?? 0.5) * h);
  if (w < 32 || h < 32 || rgba.length < w * h * 4) return result({ visM: null, confidence: 0, note: "Frame too small" });

  // Per-pixel minimum over colour channels, 0–1.
  const n = w * h;
  const minc = new Float32Array(n);
  let brightSum = 0;
  let saturated = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    minc[i] = Math.min(r, g, b) / 255;
    brightSum += (r + g + b) / 765;
    if (minc[i] > 0.96) saturated++;
  }
  const mean = brightSum / n;
  // Bright points in a dark frame are lamps: their bloom looks like fog to the haze model.
  if (mean < 0.35 && saturated / n >= GLARE_SHARE)
    return result({ visM: null, confidence: 0, flag: "glare", note: "Headlight or lamp glare: the camera cannot read fog now. Answer by voice; the night speed rule applies" });
  if (mean < NIGHT_MEAN)
    return result({ visM: null, confidence: 0, flag: "night", note: "Too dark: the camera reads fog only in daylight. Answer by voice; the night speed rule applies" });

  // Dark channel: patch minimum of the per-pixel minimum.
  // Every pixel in one image row of a flat road is at the same distance, so the patch runs along the row only.
  const dark = rowMin(minc, w, h, PATCH);

  // Atmospheric light: mean of the brightest 0.5% of dark-channel pixels above the horizon (the fog itself).
  const sky: number[] = [];
  for (let y = 0; y < Math.max(1, horizon); y++) for (let x = 0; x < w; x++) sky.push(dark[y * w + x]);
  sky.sort((a, b) => b - a);
  const top = sky.slice(0, Math.max(1, Math.round(sky.length * 0.005)));
  const A = Math.max(0.2, top.reduce((s, v) => s + v, 0) / top.length);

  // Transmission per pixel, then the median across the middle of each road row.
  const f = w / 2 / Math.tan(hfov / 2);
  const xs: number[] = [];
  const ys: number[] = [];
  const x0 = Math.round(w * 0.3), x1 = Math.round(w * 0.7);
  for (let y = horizon + 2; y < h; y++) {
    const d = (camH * f) / (y - horizon);
    if (d > 400 || d < 4) continue;
    const row: number[] = [];
    for (let x = x0; x < x1; x++) row.push(dark[y * w + x]);
    row.sort((a, b) => a - b);
    const med = row[Math.floor(row.length / 2)];
    // 1 − I/A = t·(1 − J/A): the road's own darkness J only scales t, which the intercept of the fit absorbs.
    const t = Math.min(1, Math.max(0.02, 1 - med / A));
    xs.push(d);
    ys.push(-Math.log(t));
  }
  if (xs.length < 8) return result({ visM: null, confidence: 0, note: "Point the phone at the road ahead, held level" });

  // Least squares: −ln t = β·d + c.
  const m = xs.length;
  const meanX = xs.reduce((s, v) => s + v, 0) / m;
  const meanY = ys.reduce((s, v) => s + v, 0) / m;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < m; i++) {
    sxy += (xs[i] - meanX) * (ys[i] - meanY);
    sxx += (xs[i] - meanX) ** 2;
  }
  const beta = sxy / sxx;
  const c = meanY - beta * meanX;
  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < m; i++) {
    ssRes += (ys[i] - beta * xs[i] - c) ** 2;
    ssTot += (ys[i] - meanY) ** 2;
  }
  const r2 = ssTot > 1e-9 ? Math.max(0, 1 - ssRes / ssTot) : 0;

  if (!(beta > 1e-4)) {
    // No fading with distance: either nothing is faded (clear) or everything already is, even the
    // nearest road a few metres ahead (dense fog). Anything in between is not a road the camera can read.
    if (meanY < 0.3) return result({ visM: VIS_MAX_M, confidence: 0.6, note: "No fog fading seen: clear, at least 1 km" });
    // Daylight fog is bright; a uniform mid-grey frame is more likely a wall, a seat or a covered lens.
    if (meanY > 2.5 && A >= 0.55) return result({ visM: 20, confidence: 0.6, note: "Even the road just ahead is faded: dense fog, under 20 m" });
    return result({ visM: null, confidence: 0, note: "Point the phone at the road ahead, held level" });
  }
  const vis = Math.min(VIS_MAX_M, Math.max(VIS_MIN_M, MOR_K / beta));
  // Fog shows as a strong, distance-ordered fade; a clear road gives a weak, noisy one.
  const confidence = vis >= VIS_MAX_M ? 0.6 : Math.round(r2 * 100) / 100;
  return result(
    {
      visM: Math.round(vis / 10) * 10,
      confidence,
      note: confidence < 0.5 ? "Fading does not follow distance: is the camera pointed at the road, held level?" : null,
    },
    beta,
  );
}

/** Minimum over a horizontal window of ±r pixels in each row. */
function rowMin(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 1;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.min(m, src[y * w + k]);
      out[y * w + x] = m;
    }
  return out;
}

/**
 * A synthetic road scene seen through fog of a known visibility, for tests and the demo:
 * textured asphalt and verges below the horizon, the fog's own colour above it.
 */
export function syntheticFogFrame(w: number, h: number, visM: number, opts: VisibilityOptions & { seed?: number } = {}): Uint8ClampedArray {
  const camH = opts.cameraHeightM ?? 1.3;
  const hfov = ((opts.hfovDeg ?? 65) * Math.PI) / 180;
  const horizon = Math.round((opts.horizon ?? 0.5) * h);
  const f = w / 2 / Math.tan(hfov / 2);
  const beta = MOR_K / visM;
  const A = [0.86, 0.87, 0.88];
  let s = opts.seed ?? 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let J: number[];
      let t: number;
      if (y <= horizon) {
        J = A;
        t = 0;
      } else {
        const d = (camH * f) / (y - horizon);
        t = Math.exp(-beta * d);
        const dx = Math.abs(x - w / 2) / (w / 2);
        const lane = dx < 0.03 && Math.floor(d / 3) % 2 === 0;
        const base = lane ? [0.8, 0.8, 0.75] : dx < 0.55 ? [0.14, 0.14, 0.15] : [0.18, 0.3, 0.12];
        const g = 0.9 + 0.2 * rnd();
        J = base.map((v) => Math.min(1, v * g));
      }
      for (let c = 0; c < 3; c++) out[(y * w + x) * 4 + c] = Math.round(255 * (J[c] * t + A[c] * (1 - t)));
      out[(y * w + x) * 4 + 3] = 255;
    }
  return out;
}
