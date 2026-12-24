import type { Surface } from "./speed.js";

/**
 * One engine for every season. The physics (stopping within what you can see, on the grip the road
 * has) never changes; a season only changes the inputs: how far drivers can see, how much grip the
 * tyres have, and what the driver is told. Data behind the profiles (MoRTH Road Accidents in India 2023,
 * IMD definitions): fog and mist 14,617 deaths in 2023; rain 13,734; May the deadliest month; 42% of
 * crashes after dark; ~70% of deaths in clear weather.
 */
export type SeasonId = "clear" | "winter_fog" | "cold_wave" | "black_ice" | "snow" | "monsoon" | "summer_heat" | "dust_storm" | "night";

export interface SeasonProfile {
  id: SeasonId;
  label: string;
  hi: string;
  icon: string;
  months: string;
  /** What the engine changes. */
  effect: string;
  /** What the driver hears, besides the speed. */
  tipEn: string;
  tipHi: string;
}

export const SEASONS: Record<SeasonId, SeasonProfile> = {
  clear: { id: "clear", label: "Clear", hi: "साफ़ मौसम", icon: "☀️", months: "all year", effect: "Posted limit and zone limits; 70% of road deaths happen in clear weather", tipEn: "Clear road. Keep to the limit in villages.", tipHi: "सड़क साफ़ है। गाँव में सीमा का ध्यान रखें।" },
  winter_fog: { id: "winter_fog", label: "Winter fog", hi: "सर्दियों की धुंध", icon: "🌫️", months: "Dec–Feb", effect: "Visibility sets the speed (IMD bands: 500 / 200 / 50 m); under 50 m no number: hold", tipEn: "Fog. Dipped lights, no hazard lights while moving, keep a long gap.", tipHi: "धुंध है। हेडलाइट नीची रखें, चलते समय हैज़र्ड लाइट नहीं, लंबी दूरी रखें।" },
  cold_wave: { id: "cold_wave", label: "Cold wave", hi: "शीत लहर", icon: "🥶", months: "Dec–Jan", effect: "IMD cold wave (minimum 4 °C or below): fog more likely at dawn, more stalled vehicles", tipEn: "Cold wave. Watch for stalled vehicles at dawn.", tipHi: "शीत लहर है। सुबह खड़ी गाड़ियों का ध्यान रखें।" },
  black_ice: { id: "black_ice", label: "Black ice", hi: "काली बर्फ़", icon: "🧊", months: "Dec–Feb, hills", effect: "Grip about 0.1: braking takes 5–10× longer; shaded stretches at night and dawn", tipEn: "Black ice possible. No sudden braking, low gear on slopes.", tipHi: "सड़क पर बर्फ़ जमी हो सकती है। अचानक ब्रेक नहीं, ढलान पर कम गियर।" },
  snow: { id: "snow", label: "Snow", hi: "बर्फ़बारी", icon: "❄️", months: "Dec–Mar, hills", effect: "Grip about 0.2 and falling visibility; 4x4 or chains as police advise", tipEn: "Snow. Slow, gentle steering, follow police advice on chains.", tipHi: "बर्फ़बारी है। धीरे चलें, हल्के से मोड़ें, पुलिस की सलाह मानें।" },
  monsoon: { id: "monsoon", label: "Rain / monsoon", hi: "बारिश", icon: "🌧️", months: "Jun–Sep", effect: "Wet road: braking 1.5–2× longer; drivers slow only 2–17% on their own (FHWA)", tipEn: "Wet road. Braking takes longer: slow down, avoid standing water.", tipHi: "सड़क गीली है। ब्रेक देर से लगेगा: धीरे चलें, पानी भरे गड्ढों से बचें।" },
  summer_heat: { id: "summer_heat", label: "Summer heat", hi: "गर्मी", icon: "🔥", months: "Apr–Jun", effect: "May is India's deadliest month: tyre checks and fatigue breaks on long straight roads", tipEn: "Heat. Check tyre pressure, take a break every two hours.", tipHi: "बहुत गर्मी है। टायर की हवा जाँचें, हर दो घंटे में आराम करें।" },
  dust_storm: { id: "dust_storm", label: "Dust storm", hi: "आँधी", icon: "🌪️", months: "Apr–Jun", effect: "Visibility can fall to near zero in seconds: same table as fog", tipEn: "Dust storm. Slow down, pull fully off the road if you cannot see.", tipHi: "आँधी है। धीरे चलें, दिखना बंद हो तो सड़क से पूरी तरह हट जाएँ।" },
  night: { id: "night", label: "Night", hi: "रात", icon: "🌙", months: "all year, 18:00–06:00", effect: "42% of crashes after dark: unlit villages capped to stop inside dipped headlights", tipEn: "Night. Unlit tractors and trolleys ahead: stay inside your headlights.", tipHi: "रात है। बिना लाइट के ट्रैक्टर-ट्रॉली हो सकते हैं: रोशनी के अंदर रुक सकें, इतना धीरे चलें।" },
};

/** Weather at one point of the road (Open-Meteo hourly, or a demo scenario). */
export interface Weather {
  /** Where the numbers are for (km along the corridor). */
  km: number;
  tempC: number;
  dewPointC: number;
  humidityPct: number;
  /** Rain in the last hour, mm. */
  precipMm: number;
  /** Fresh snow in the last hour, cm. */
  snowCm: number;
  /** Model visibility, metres (models under-predict dense radiation fog: a road report wins). */
  visM: number | null;
  windGustKmh: number;
  isDay: boolean;
  /** 1-12. */
  month: number;
  /** Height above sea level, metres: ice and snow need hills or a hard frost. */
  elevationM: number;
  source: "open-meteo" | "airport" | "demo";
}

export interface ConditionCall {
  season: SeasonId;
  surface: Surface;
  /** Visibility to plan with, metres, or null when the air is clear. */
  visM: number | null;
  /** 0-1: how sure the rules are. */
  confidence: number;
  reasons: string[];
}

const isMonsoonMonth = (m: number) => m >= 6 && m <= 9;
const isSummerMonth = (m: number) => m >= 4 && m <= 6;

/**
 * The rules' reading of one weather point: the baseline the Conditions agent starts from and may
 * only make more cautious. Thresholds are IMD's where IMD has one (fog bands, cold wave 4 °C,
 * heavy-rain), otherwise stated engineering judgement.
 */
export function rulesConditions(w: Weather): ConditionCall {
  const reasons: string[] = [];
  let surface: Surface = "dry";
  let season: SeasonId = "clear";
  let visM: number | null = null;
  let confidence = 0.8;
  const spread = w.tempC - w.dewPointC;

  if (w.snowCm > 0.1) {
    surface = "snow";
    season = "snow";
    reasons.push(`Snowing (${w.snowCm} cm in the last hour)`);
  } else if (w.tempC <= 2 && (w.precipMm > 0 || (w.humidityPct >= 90 && w.elevationM >= 1000))) {
    surface = "ice";
    season = "black_ice";
    reasons.push(`${w.tempC} °C with ${w.precipMm > 0 ? "rain or melt" : "near-saturated air"}: black ice likely in shade`);
    confidence = 0.6;
  } else if (w.precipMm >= 0.5) {
    surface = "wet";
    season = "monsoon";
    reasons.push(`${isMonsoonMonth(w.month) ? "Monsoon rain" : "Rain"} ${w.precipMm} mm in the last hour: wet road`);
  }

  if (w.visM != null && w.visM < 1000) {
    visM = Math.round(w.visM);
    const dust = isSummerMonth(w.month) && w.windGustKmh >= 45 && w.humidityPct < 50;
    if (season === "clear") season = dust ? "dust_storm" : "winter_fog";
    reasons.push(`${dust ? "Dust" : "Fog"}: model visibility about ${visM} m`);
    // Models miss and smear radiation fog: a report on the road decides.
    confidence = Math.min(confidence, 0.55);
  } else if (spread <= 1.5 && w.windGustKmh < 15 && !w.isDay && (w.month >= 11 || w.month <= 2)) {
    reasons.push(`Dew point within ${spread.toFixed(1)} °C and calm night: fog likely to form`);
    if (season === "clear") season = "winter_fog";
    confidence = Math.min(confidence, 0.5);
  }

  if (season === "clear" && w.tempC <= 4) {
    season = "cold_wave";
    reasons.push(`${w.tempC} °C: IMD cold-wave range`);
  }
  if (season === "clear" && w.tempC >= 40) {
    season = "summer_heat";
    reasons.push(`${w.tempC} °C: heat (tyre and fatigue risk)`);
  }
  if (season === "clear" && !w.isDay) {
    season = "night";
    reasons.push("After dark");
  }
  if (!reasons.length) reasons.push("No weather hazard");
  return { season, surface, visM, confidence, reasons };
}

/**
 * Road condition, not weather: what the road itself is like. Each lowers the speed by a firm cap (a
 * RoadSetu policy choice for the road authority to review); none can raise it.
 *  - potholes: broken surface. Two-wheelers swerve round them into traffic.
 *  - unpaved: gravel or earth; grip as on a wet road.
 *  - unmarked_breaker: a speed breaker with no paint or sign (common on rural roads at night).
 *  - unlit: no street lights or edge lines; after dark only.
 */
export type RoadDefect = "potholes" | "unpaved" | "unmarked_breaker" | "unlit";
export const DEFECTS: RoadDefect[] = ["potholes", "unpaved", "unmarked_breaker", "unlit"];
export const DEFECT_CAP: Record<RoadDefect, { light: number; heavy: number; twoWheeler: number; nightOnly?: boolean }> = {
  potholes: { light: 40, heavy: 30, twoWheeler: 30 },
  unpaved: { light: 40, heavy: 30, twoWheeler: 30 },
  unmarked_breaker: { light: 30, heavy: 25, twoWheeler: 25 },
  unlit: { light: 50, heavy: 40, twoWheeler: 40, nightOnly: true },
};
export const DEFECT_WORDS: Record<RoadDefect, { en: string; hi: string; pa: string; bn: string }> = {
  potholes: { en: "Potholes ahead", hi: "आगे गड्ढे", pa: "ਅੱਗੇ ਟੋਏ", bn: "সামনে গর্ত" },
  unpaved: { en: "Unpaved road", hi: "कच्ची सड़क", pa: "ਕੱਚੀ ਸੜਕ", bn: "কাঁচা রাস্তা" },
  unmarked_breaker: { en: "Unmarked speed breaker", hi: "बिना निशान का स्पीड ब्रेकर", pa: "ਬਿਨਾਂ ਨਿਸ਼ਾਨ ਸਪੀਡ ਬ੍ਰੇਕਰ", bn: "চিহ্নহীন স্পিড ব্রেকার" },
  unlit: { en: "Unlit road", hi: "अंधेरी सड़क", pa: "ਹਨੇਰੀ ਸੜਕ", bn: "অন্ধকার রাস্তা" },
};

/**
 * A condition the engine applies to a stretch of road. Made by the rules, or by the Conditions agent
 * after the guard checked it is at least as cautious as the rules.
 */
export interface BlockCondition {
  fromKm: number;
  toKm: number;
  surface: Surface;
  /** Visibility cap, metres: lowers the visibility the engine plans with, never raises it. */
  visCapM: number | null;
  season: SeasonId;
  /** Road-condition defects on the stretch (potholes, unpaved…). */
  defects?: RoadDefect[];
  reason: string;
  /** rules: weather rules; agent: the Setu Crew after the guard; sensors: phones' bump detection. */
  by: "rules" | "agent" | "sensors";
  confidence: number;
  until: number;
}
