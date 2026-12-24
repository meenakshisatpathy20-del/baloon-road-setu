/**
 * Fog-onset forecaster: the chance that dense fog (under 200 m) starts within 3 hours at an airport
 * next to the road. A logistic regression trained on seven winters of airport weather (ml/train_fog.py);
 * the coefficients live in ml/fog-model.json and run here with no library and no network.
 *
 * It only proposes fog watch to a person, with its reasons. It never changes a signal.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Metar } from "./agents.js";

export interface FogModel {
  features: string[];
  mean: number[];
  std: number[];
  coef: number[];
  intercept: number;
  threshold: number;
  evaluation: Record<string, unknown>;
}

export const FOG_MODEL: FogModel = JSON.parse(readFileSync(fileURLToPath(new URL("../ml/fog-model.json", import.meta.url)), "utf8"));

/** Relative humidity from temperature and dew point (Magnus formula), %. */
export function relHumidity(tC: number, dC: number): number {
  const g = (x: number) => (17.625 * x) / (243.04 + x);
  return Math.min(100, 100 * Math.exp(g(dC) - g(tC)));
}

/** One reason behind a forecast: a weather reading and how far it pushed the odds of fog. */
export interface FogDriver {
  feature: string;
  /** The reading, in plain words: "Dew-point spread 0.8 °C". */
  label: string;
  /** Its share of the log-odds: positive pushes towards fog. */
  contribution: number;
}

/**
 * The forecast with its reasons (explainable AI). For a logistic regression this is exact, not an
 * approximation: the log-odds are the sum of coefficient × standardised value, so each feature's
 * term is its contribution. The two hour terms are added together as one "time of night" reason.
 */
export function fogOnsetExplain(now: Metar, istHour: number, earlier?: Metar | null): { p: number; drivers: FogDriver[] } | null {
  const f = features(now, istHour, earlier);
  if (!f) return null;
  const terms = new Map<string, number>();
  let z = FOG_MODEL.intercept;
  FOG_MODEL.features.forEach((name, i) => {
    const c = FOG_MODEL.coef[i] * ((f[name] - FOG_MODEL.mean[i]) / FOG_MODEL.std[i]);
    z += c;
    const key = name === "hsin" || name === "hcos" ? "hour" : name;
    terms.set(key, (terms.get(key) ?? 0) + c);
  });
  const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))}%`;
  const label: Record<string, string> = {
    spread: `Dew-point spread ${f.spread.toFixed(1)} °C`,
    rh: `Humidity ${Math.round(f.rh)}%`,
    wind: `Wind ${Math.round(f.wind * 1.852)} km/h`,
    logvis: `Visibility ${Math.round(10 ** f.logvis)} m`,
    dspread3: `Dew-point spread, last 3 h: ${f.dspread3 >= 0 ? "+" : "−"}${Math.abs(f.dspread3).toFixed(1)} °C`,
    dlogvis3: `Visibility, last 3 h: ${pct(10 ** f.dlogvis3 - 1)}`,
    hour: `Time ${String(istHour).padStart(2, "0")}:00 IST`,
  };
  const drivers = [...terms.entries()]
    .map(([feature, c]) => ({ feature, label: label[feature], contribution: Math.round(c * 100) / 100 }))
    .sort((a, b) => b.contribution - a.contribution);
  return { p: 1 / (1 + Math.exp(-z)), drivers };
}

function features(now: Metar, istHour: number, earlier?: Metar | null): Record<string, number> | null {
  if (now.tempC == null || now.dewC == null || now.visM == null) return null;
  const spread = now.tempC - now.dewC;
  const logvis = Math.log10(Math.max(10, Math.min(10_000, now.visM)));
  const prevSpread = earlier?.tempC != null && earlier?.dewC != null ? earlier.tempC - earlier.dewC : spread;
  const prevLogvis = earlier?.visM != null ? Math.log10(Math.max(10, Math.min(10_000, earlier.visM))) : logvis;
  return {
    spread,
    rh: relHumidity(now.tempC, now.dewC),
    wind: now.windKt ?? 3,
    logvis,
    dspread3: spread - prevSpread,
    dlogvis3: logvis - prevLogvis,
    hsin: Math.sin((2 * Math.PI * istHour) / 24),
    hcos: Math.cos((2 * Math.PI * istHour) / 24),
  };
}

/** Probability of dense-fog onset within 3 h, or null if the observation lacks what the model needs. */
export function fogOnsetProbability(now: Metar, istHour: number, earlier?: Metar | null): number | null {
  return fogOnsetExplain(now, istHour, earlier)?.p ?? null;
}
