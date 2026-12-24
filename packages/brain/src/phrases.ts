import { DEFECT_WORDS, type RoadDefect } from "./seasons.js";
import { distanceAheadM, schoolHours } from "./corridor.js";
import type { BlockSignal, SpeedZone, VehicleKind } from "./types.js";
import type { TailLightAlert } from "./vehicles.js";

/** Hindi, English, Punjabi (Gurmukhi) and Bengali: the languages of the north Indian fog belt. */
export type Lang = "hi" | "en" | "pa" | "bn";
export const LANGS: Lang[] = ["hi", "en", "pa", "bn"];
/** Speech and recognition locale for each language. */
export const LANG_LOCALE: Record<Lang, string> = { hi: "hi-IN", en: "en-IN", pa: "pa-IN", bn: "bn-IN" };
export type Tr = Record<Lang, string>;
/** One phrase in the driver's language. */
export const L = (lang: Lang, t: Tr): string => t[lang] ?? t.hi;

export interface CabMessage {
  state: BlockSignal["state"] | "tail";
  /** Large word on the cab screen. */
  title: string;
  /** One short line under it. */
  line: string;
  /** Big number: a distance ("600 m") or a speed limit ("40"). */
  big: string | null;
  /** Speed limit for the round sign, if any. */
  maxKmh: number | null;
  /** What is spoken. Fixed templates only: never generated text. */
  spoken: string;
}

const HINDI_NUM: Record<number, string> = {
  20: "bees",
  25: "pachchees",
  30: "tees",
  40: "chaalis",
  50: "pachaas",
  60: "saath",
  70: "sattar",
  80: "assi",
  90: "nabbe",
  100: "sau",
};

function hiNumber(n: number): string {
  return HINDI_NUM[n] ?? String(n);
}

function hiMetres(m: number): string {
  const r = roundDist(m);
  if (r >= 1000) return `${(r / 1000).toFixed(1).replace(".0", "")} kilometre`;
  const hundreds: Record<number, string> = { 100: "sau", 200: "do sau", 300: "teen sau", 400: "chaar sau", 500: "paanch sau", 600: "chhah sau", 700: "saat sau", 800: "aath sau", 900: "nau sau" };
  return `${hundreds[r] ?? r} metre`;
}

/** Distances are rounded to 100 m and never rounded up (a driver should never think it's farther). */
export function roundDist(m: number): number {
  const x = Math.round(m); // remove floating-point noise first (1799.9999 → 1800)
  if (x < 100) return 50;
  return Math.floor(x / 100) * 100;
}

const KIND_WORD: Record<VehicleKind, Tr> = {
  car: { hi: "gaadi", en: "car", pa: "ਗੱਡੀ", bn: "গাড়ি" },
  truck: { hi: "truck", en: "truck", pa: "ਟਰੱਕ", bn: "ট্রাক" },
  bus: { hi: "bus", en: "bus", pa: "ਬੱਸ", bn: "বাস" },
  two_wheeler: { hi: "do-pahiya", en: "two-wheeler", pa: "ਦੋ-ਪਹੀਆ", bn: "দু-চাকা" },
  tractor: { hi: "tractor", en: "tractor", pa: "ਟਰੈਕਟਰ", bn: "ট্রাক্টর" },
  school_van: { hi: "school van", en: "school van", pa: "ਸਕੂਲ ਵੈਨ", bn: "স্কুল ভ্যান" },
};
const KIND_HI_SCRIPT: Record<VehicleKind, string> = { car: "गाड़ी", truck: "ट्रक", bus: "बस", two_wheeler: "दो-पहिया", tractor: "ट्रैक्टर", school_van: "स्कूल वैन" };

/** The message for one vehicle in one block. `myKm` is where the vehicle is now. */
const SURFACE_LINE: Record<"wet" | "snow" | "ice", { hi: string; en: string; pa: string; bn: string }> = {
  wet: { hi: "सड़क गीली या फिसलन भरी", en: "Wet or slippery road", pa: "ਸੜਕ ਗਿੱਲੀ ਜਾਂ ਤਿਲਕਣ ਵਾਲੀ", bn: "রাস্তা ভেজা বা পিচ্ছিল" },
  snow: { hi: "सड़क पर बर्फ़", en: "Snow on the road", pa: "ਸੜਕ ਉੱਤੇ ਬਰਫ਼", bn: "রাস্তায় বরফ" },
  ice: { hi: "काली बर्फ़ हो सकती है · अचानक ब्रेक नहीं", en: "Black ice possible · no sudden braking", pa: "ਕਾਲੀ ਬਰਫ਼ ਹੋ ਸਕਦੀ ਹੈ · ਅਚਾਨਕ ਬ੍ਰੇਕ ਨਹੀਂ", bn: "কালো বরফ থাকতে পারে · হঠাৎ ব্রেক নয়" },
};
const DEFECT_SPOKEN_HI: Record<RoadDefect, string> = {
  potholes: "Aage sadak mein gaddhe hain. ",
  unpaved: "Aage kachchi sadak hai. ",
  unmarked_breaker: "Aage bina nishaan ka speed breaker hai. ",
  unlit: "Aage andheri sadak hai. ",
};
const SURFACE_SPOKEN_HI: Record<"wet" | "snow" | "ice", string> = {
  wet: "Sadak geeli hai, brake der se lagega. ",
  snow: "Sadak par barf hai. ",
  ice: "Sadak par kaali barf ho sakti hai, achanak brake mat lagaiye. ",
};

export function cabMessage(sig: BlockSignal, kind: VehicleKind, myKm: number, lang: Lang): CabMessage {
  const max = sig.maxKmh?.[kind] ?? null;
  switch (sig.state) {
    case "danger": {
      const d = sig.hazardKm == null ? null : Math.max(0, distanceAheadM(sig.dir, myKm, sig.hazardKm));
      const dist = d == null ? null : roundDist(d);
      const m = max ?? 20;
      return {
        state: "danger",
        title: L(lang, { hi: "खतरा आगे", en: "Danger ahead", pa: "ਅੱਗੇ ਖ਼ਤਰਾ", bn: "সামনে বিপদ" }),
        line: L(lang, { hi: `वाहन रुका है · ${m} तक धीमे`, en: `Vehicle stopped · slow to ${m}`, pa: `ਗੱਡੀ ਰੁਕੀ ਹੈ · ${m} ਤੱਕ ਹੌਲੀ`, bn: `গাড়ি থেমে আছে · ${m} পর্যন্ত ধীরে` }),
        big: dist == null ? null : `${dist} m`,
        maxKmh: max,
        spoken: L(lang, {
          hi: `Khatra aage. Vaahan ruka hai${d == null ? "" : `, ${hiMetres(d)}`}. Speed ${hiNumber(m)} tak kam karein.`,
          en: `Danger ahead. A vehicle has stopped${dist == null ? "" : `, ${dist} metres ahead`}. Slow down to ${m}.`,
          pa: `ਅੱਗੇ ਖ਼ਤਰਾ। ਗੱਡੀ ਰੁਕੀ ਹੈ${dist == null ? "" : `, ${dist} ਮੀਟਰ ਅੱਗੇ`}। ਸਪੀਡ ${m} ਤੱਕ ਘਟਾਓ।`,
          bn: `সামনে বিপদ। একটি গাড়ি থেমে আছে${dist == null ? "" : `, ${dist} মিটার সামনে`}। গতি ${m}-এ নামান।`,
        }),
      };
    }
    case "hold":
      return {
        state: "hold",
        title: L(lang, { hi: "बहुत कम दृश्यता", en: "Very low visibility", pa: "ਬਹੁਤ ਘੱਟ ਦਿੱਖ", bn: "দৃশ্যমানতা খুব কম" }),
        line: L(lang, { hi: "हैज़र्ड लाइट जलाएँ · कॉन्वॉय का पालन करें", en: "Hazard lights on · follow the convoy", pa: "ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ · ਕਾਨਵਾਏ ਦੇ ਪਿੱਛੇ ਚੱਲੋ", bn: "হ্যাজার্ড লাইট জ্বালান · কনভয়ের পিছনে চলুন" }),
        big: null,
        maxKmh: null,
        spoken: L(lang, {
          hi: "Dekhne ki doori pachaas metre se kam hai. Hazard light jalaayein, beech sadak par na rukein, convoy ke saath chalein.",
          en: "Visibility is under fifty metres. Hazard lights on. Do not stop in the carriageway. Follow the convoy.",
          pa: "ਦਿੱਖ ਪੰਜਾਹ ਮੀਟਰ ਤੋਂ ਘੱਟ ਹੈ। ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ, ਸੜਕ ਦੇ ਵਿਚਕਾਰ ਨਾ ਰੁਕੋ, ਕਾਨਵਾਏ ਦੇ ਨਾਲ ਚੱਲੋ।",
          bn: "দৃশ্যমানতা পঞ্চাশ মিটারের কম। হ্যাজার্ড লাইট জ্বালান, রাস্তার মাঝে থামবেন না, কনভয়ের সঙ্গে চলুন।",
        }),
      };
    case "slow":
      return {
        state: "slow",
        title: L(lang, { hi: "धीरे", en: "Slow", pa: "ਹੌਲੀ", bn: "ধীরে" }),
        line: sig.defects?.length && !sig.ahead && (sig.visM == null || sig.visM >= 200) && (!sig.surface || sig.surface === "dry")
          ? L(lang, DEFECT_WORDS[sig.defects[0]])
          : sig.ahead
          ? L(lang, { hi: `${sig.ahead.distKm} km आगे खराब हालात · पहले से धीमे`, en: `Worse ahead in ${sig.ahead.distKm} km · easing down`, pa: `${sig.ahead.distKm} km ਅੱਗੇ ਮਾੜੇ ਹਾਲਾਤ · ਪਹਿਲਾਂ ਹੀ ਹੌਲੀ`, bn: `${sig.ahead.distKm} km সামনে খারাপ অবস্থা · আগে থেকেই ধীরে` })
          : sig.surface && sig.surface !== "dry" && (sig.visM == null || sig.visM >= 200)
            ? L(lang, SURFACE_LINE[sig.surface])
            : sig.visM != null
              ? L(lang, { hi: `दृश्यता लगभग ${sig.visM} m`, en: `Visibility about ${sig.visM} m`, pa: `ਦਿੱਖ ਲਗਭਗ ${sig.visM} m`, bn: `দৃশ্যমানতা প্রায় ${sig.visM} m` })
              : L(lang, { hi: "आगे धीमा यातायात", en: "Traffic slowing ahead", pa: "ਅੱਗੇ ਟ੍ਰੈਫ਼ਿਕ ਹੌਲੀ", bn: "সামনে যানবাহন ধীর" }),
        big: null,
        maxKmh: max,
        spoken: L(lang, {
          hi: `${sig.ahead ? `${hiNumber(sig.ahead.distKm)} kilometre aage halaat kharab hain. ` : sig.surface && sig.surface !== "dry" ? SURFACE_SPOKEN_HI[sig.surface] : sig.defects?.length ? DEFECT_SPOKEN_HI[sig.defects[0]] : ""}Dheere chalein. ${max ? `${hiNumber(max)} se zyada nahin.` : ""}${kind === "two_wheeler" && (sig.surface === "ice" || sig.surface === "snow") ? " Pul par bike paidal le jaayein." : ""}`,
          en: `${sig.ahead ? `Worse conditions in ${sig.ahead.distKm} kilometres. ` : sig.surface && sig.surface !== "dry" ? SURFACE_LINE[sig.surface].en + ". " : sig.defects?.length ? DEFECT_WORDS[sig.defects[0]].en + ". " : ""}Slow down. ${max ? `Not more than ${max}.` : ""}${kind === "two_wheeler" && (sig.surface === "ice" || sig.surface === "snow") ? " Walk the bike across bridges." : ""}`,
          pa: `${sig.surface && sig.surface !== "dry" && !sig.ahead ? SURFACE_LINE[sig.surface].pa + "। " : ""}ਹੌਲੀ ਚੱਲੋ। ${max ? `${max} ਤੋਂ ਵੱਧ ਨਹੀਂ।` : ""}`,
          bn: `${sig.surface && sig.surface !== "dry" && !sig.ahead ? SURFACE_LINE[sig.surface].bn + "। " : ""}ধীরে চালান। ${max ? `${max}-এর বেশি নয়।` : ""}`,
        }),
      };
    case "nodata":
      return {
        state: "nodata",
        title: L(lang, { hi: "ताज़ा जानकारी नहीं", en: "No fresh data", pa: "ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਨਹੀਂ", bn: "নতুন তথ্য নেই" }),
        line: L(lang, { hi: "जो दिखे उसी हिसाब से चलें · धीरे चलें", en: "Drive by what you can see · go slow", pa: "ਜੋ ਦਿਸੇ ਉਸ ਹਿਸਾਬ ਨਾਲ ਚੱਲੋ · ਹੌਲੀ ਚੱਲੋ", bn: "যা দেখছেন সেই মতো চালান · ধীরে চালান" }),
        big: null,
        maxKmh: null,
        spoken: L(lang, { hi: "Taaza jaankari nahin hai. Dhyaan se chalein.", en: "No fresh information. Drive carefully.", pa: "ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਨਹੀਂ ਹੈ। ਧਿਆਨ ਨਾਲ ਚੱਲੋ।", bn: "নতুন তথ্য নেই। সাবধানে চালান।" }),
      };
    default:
      return {
        state: "clear",
        title: L(lang, { hi: "साफ़", en: "Clear", pa: "ਸਾਫ਼", bn: "পরিষ্কার" }),
        line: L(lang, { hi: "आगे सामान्य यातायात", en: "Normal traffic ahead", pa: "ਅੱਗੇ ਆਮ ਟ੍ਰੈਫ਼ਿਕ", bn: "সামনে স্বাভাবিক যানবাহন" }),
        big: null,
        maxKmh: max,
        spoken: "",
      };
  }
}

const ZONE_WORD: Record<SpeedZone["kind"], { title: Tr; spoken: Tr }> = {
  village: { title: { hi: "गाँव", en: "Village", pa: "ਪਿੰਡ", bn: "গ্রাম" }, spoken: { hi: "gaon", en: "Village", pa: "ਪਿੰਡ", bn: "গ্রাম" } },
  market: { title: { hi: "बाज़ार", en: "Market", pa: "ਬਾਜ਼ਾਰ", bn: "বাজার" }, spoken: { hi: "bazaar", en: "Market", pa: "ਬਾਜ਼ਾਰ", bn: "বাজার" } },
  school: { title: { hi: "स्कूल", en: "School", pa: "ਸਕੂਲ", bn: "স্কুল" }, spoken: { hi: "school", en: "School", pa: "ਸਕੂਲ", bn: "স্কুল" } },
  curve: { title: { hi: "तीखा मोड़", en: "Sharp bend", pa: "ਤਿੱਖਾ ਮੋੜ", bn: "তীক্ষ্ণ বাঁক" }, spoken: { hi: "tez mod", en: "Sharp bend", pa: "ਤਿੱਖਾ ਮੋੜ", bn: "তীক্ষ্ণ বাঁক" } },
};

/**
 * A village, school, market or bend set by the road authority. Spoken once, 500 m before it:
 * the moment a rural driver must come down from highway speed.
 */
export function zoneMessage(z: SpeedZone, kmh: number, distanceM: number, lang: Lang, now?: number): CabMessage {
  const w = ZONE_WORD[z.kind];
  const schoolTime = z.kind === "school" && now != null && schoolHours(now);
  const d = roundDist(distanceM);
  const where =
    distanceM > 0
      ? L(lang, { hi: `${d} m आगे`, en: `in ${d} m`, pa: `${d} m ਅੱਗੇ`, bn: `${d} m সামনে` })
      : L(lang, { hi: "आप इसमें हैं", en: "you are in it", pa: "ਤੁਸੀਂ ਇਸ ਵਿੱਚ ਹੋ", bn: "আপনি এর মধ্যে আছেন" });
  const people =
    z.kind === "curve"
      ? ""
      : L(lang, { hi: " Log aur jaanwar sadak par ho sakte hain.", en: " People and animals may be on the road.", pa: " ਲੋਕ ਅਤੇ ਜਾਨਵਰ ਸੜਕ 'ਤੇ ਹੋ ਸਕਦੇ ਹਨ।", bn: " রাস্তায় মানুষ ও পশু থাকতে পারে।" });
  return {
    state: "slow",
    title: L(lang, w.title),
    line: `${z.name} · ${where}` + (schoolTime ? L(lang, { hi: " · स्कूल का समय", en: " · school time", pa: " · ਸਕੂਲ ਦਾ ਸਮਾਂ", bn: " · স্কুলের সময়" }) : ""),
    big: null,
    maxKmh: kmh,
    spoken:
      (schoolTime ? L(lang, { hi: "Bachchon ke school ka samay hai. ", en: "School time: children at the gate. ", pa: "ਬੱਚਿਆਂ ਦੇ ਸਕੂਲ ਦਾ ਸਮਾਂ ਹੈ। ", bn: "স্কুলের সময়, গেটে বাচ্চারা। " }) : "") +
      L(lang, {
        hi: `Aage ${w.spoken.hi}, ${z.name}. Speed ${hiNumber(kmh)} tak rakhein.`,
        en: `${w.spoken.en} ahead, ${z.name}. Keep to ${kmh}.`,
        pa: `ਅੱਗੇ ${w.spoken.pa}, ${z.name}। ਸਪੀਡ ${kmh} ਤੱਕ ਰੱਖੋ।`,
        bn: `সামনে ${w.spoken.bn}, ${z.name}। গতি ${kmh}-এর মধ্যে রাখুন।`,
      }) + people,
  };
}

export function tailLightMessage(a: TailLightAlert, lang: Lang): CabMessage {
  const d = roundDist(a.distanceM);
  const k = KIND_WORD[a.otherKind];
  return {
    state: "tail",
    title: L(lang, { hi: "धीमा वाहन", en: "Slow vehicle", pa: "ਹੌਲੀ ਗੱਡੀ", bn: "ধীর গাড়ি" }),
    line: L(lang, { hi: `आगे ${KIND_HI_SCRIPT[a.otherKind]} · इसी तरफ़`, en: `${k.en} ahead · same side`, pa: `ਅੱਗੇ ${k.pa} · ਇਸੇ ਪਾਸੇ`, bn: `সামনে ${k.bn} · একই দিকে` }),
    big: `${d} m`,
    maxKmh: null,
    spoken: L(lang, { hi: `Dheema vaahan, ${hiMetres(a.distanceM)} aage.`, en: `Slow ${k.en}, ${d} metres ahead.`, pa: `ਹੌਲੀ ${k.pa}, ${d} ਮੀਟਰ ਅੱਗੇ।`, bn: `ধীর ${k.bn}, ${d} মিটার সামনে।` }),
  };
}

/** An unseen slow vehicle ahead, worked out from how the traffic in front of you is braking. */
export function inferredTailMessage(o: { speedKmh: number; moving: boolean }, distanceM: number, lang: Lang): CabMessage {
  const d = roundDist(distanceM);
  const v = o.speedKmh;
  if (!o.moving)
    return {
      state: "tail",
      title: L(lang, { hi: "आगे गाड़ियाँ रुकी हैं", en: "Traffic stopped ahead", pa: "ਅੱਗੇ ਗੱਡੀਆਂ ਰੁਕੀਆਂ", bn: "সামনে গাড়ি থেমে আছে" }),
      line: L(lang, { hi: "0 km/h · गाड़ियों की ब्रेकिंग से पता चला", en: "0 km/h · from how traffic ahead braked", pa: "0 km/h · ਬ੍ਰੇਕਾਂ ਤੋਂ ਪਤਾ ਲੱਗਾ", bn: "0 km/h · ব্রেক থেকে বোঝা গেছে" }),
      big: `${d} m`,
      maxKmh: null,
      spoken: L(lang, { hi: `Aage gaadiyaan ruki hain, ${hiMetres(distanceM)} aage. Dheere ho jaiye.`, en: `Traffic stopped ${d} metres ahead. Slow down.`, pa: `ਅੱਗੇ ਗੱਡੀਆਂ ਰੁਕੀਆਂ ਹਨ, ${d} ਮੀਟਰ। ਹੌਲੀ ਹੋ ਜਾਓ।`, bn: `সামনে ${d} মিটারে গাড়ি থেমে আছে। ধীরে চলুন।` }),
    };
  return {
    state: "tail",
    title: L(lang, { hi: "आगे अंधेरे में धीमा वाहन", en: "Unlit slow vehicle ahead", pa: "ਅੱਗੇ ਹਨੇਰੇ ਵਿੱਚ ਹੌਲੀ ਗੱਡੀ", bn: "সামনে আলোহীন ধীর গাড়ি" }),
    line: L(lang, { hi: `ट्रैक्टर या बैलगाड़ी, ~${v} km/h · आगे की गाड़ियों की ब्रेकिंग से पता चला`, en: `Tractor or cart, ~${v} km/h · inferred from braking ripple`, pa: `ਟਰੈਕਟਰ ਜਾਂ ਗੱਡਾ, ~${v} km/h · ਬ੍ਰੇਕਾਂ ਤੋਂ ਪਤਾ ਲੱਗਾ`, bn: `ট্র্যাক্টর বা গরুর গাড়ি, ~${v} km/h · ব্রেক থেকে বোঝা গেছে` }),
    big: `${d} m`,
    maxKmh: null,
    spoken: L(lang, { hi: `Aage andhere mein dheema vaahan, shaayad tractor, ${hiMetres(distanceM)} aage.`, en: `Unlit slow vehicle, probably a tractor, ${d} metres ahead.`, pa: `ਅੱਗੇ ਹਨੇਰੇ ਵਿੱਚ ਹੌਲੀ ਗੱਡੀ, ਸ਼ਾਇਦ ਟਰੈਕਟਰ, ${d} ਮੀਟਰ।`, bn: `সামনে আলোহীন ধীর গাড়ি, সম্ভবত ট্র্যাক্টর, ${d} মিটার।` }),
  };
}

/** Upcoming danger or hold beyond the driver's own block (like a railway distant signal). */
export interface AheadNote {
  state: "danger" | "hold";
  distanceM: number;
  text: string;
  spoken: string;
}

/** Look this far ahead for a distant warning. */
export const DISTANT_SIGNAL_M = 5000;

export function aheadNote(state: "danger" | "hold", distanceM: number, lang: Lang): AheadNote {
  const d = roundDist(distanceM);
  const km = d >= 1000 ? `${(d / 1000).toFixed(1).replace(".0", "")} km` : `${d} m`;
  if (state === "danger")
    return {
      state,
      distanceM: d,
      text: L(lang, { hi: `आगे ${km} पर खतरा · वाहन रुका है`, en: `Danger ${km} ahead · vehicle stopped`, pa: `ਅੱਗੇ ${km} 'ਤੇ ਖ਼ਤਰਾ · ਗੱਡੀ ਰੁਕੀ ਹੈ`, bn: `সামনে ${km}-এ বিপদ · গাড়ি থেমে আছে` }),
      spoken: L(lang, {
        hi: `Saavdhaan. ${hiMetres(distanceM)} aage vaahan ruka hai. Abhi se dheere ho jaayein.`,
        en: `Caution. A vehicle has stopped ${km} ahead. Start slowing down now.`,
        pa: `ਸਾਵਧਾਨ। ${km} ਅੱਗੇ ਗੱਡੀ ਰੁਕੀ ਹੈ। ਹੁਣੇ ਤੋਂ ਹੌਲੀ ਹੋ ਜਾਓ।`,
        bn: `সাবধান। ${km} সামনে একটি গাড়ি থেমে আছে। এখনই গতি কমান।`,
      }),
    };
  return {
    state,
    distanceM: d,
    text: L(lang, { hi: `आगे ${km} पर बहुत कम दृश्यता`, en: `Very low visibility ${km} ahead`, pa: `ਅੱਗੇ ${km} 'ਤੇ ਬਹੁਤ ਘੱਟ ਦਿੱਖ`, bn: `সামনে ${km}-এ দৃশ্যমানতা খুব কম` }),
    spoken: L(lang, {
      hi: `Saavdhaan. ${hiMetres(distanceM)} aage dekhne ki doori bahut kam hai.`,
      en: `Caution. Very low visibility ${km} ahead.`,
      pa: `ਸਾਵਧਾਨ। ${km} ਅੱਗੇ ਦਿੱਖ ਬਹੁਤ ਘੱਟ ਹੈ।`,
      bn: `সাবধান। ${km} সামনে দৃশ্যমানতা খুব কম।`,
    }),
  };
}

/**
 * After the vehicle has stopped in fog. In a pile-up the stopped queue is what the next vehicle
 * hits, and people die inside or standing behind their vehicles. Standard advice (MoRTH/NHAI fog
 * advisories, UK Highway Code rule 275, US FHWA): hazard lights on, get everyone out on the side
 * away from traffic, behind the crash barrier, never stand behind the vehicle or in the lane.
 */
export interface StopAdvice {
  title: string;
  steps: string[];
  /** What is spoken once, in one breath. */
  speak: string;
}

export function stopAdvice(kind: VehicleKind, lang: Lang): StopAdvice {
  const v = kind === "school_van" ? "kids" : kind === "bus" ? "bus" : kind === "two_wheeler" ? "two" : "car";
  const OUT: Record<typeof v, Tr> = {
    kids: { hi: "बच्चों को बाएँ दरवाज़े से उतारें, हाथ पकड़कर", en: "Get the children out by the left door, holding hands", pa: "ਬੱਚਿਆਂ ਨੂੰ ਖੱਬੇ ਦਰਵਾਜ਼ੇ ਤੋਂ ਉਤਾਰੋ, ਹੱਥ ਫੜ ਕੇ", bn: "বাচ্চাদের বাঁ দরজা দিয়ে নামান, হাত ধরে" },
    bus: { hi: "यात्रियों को बाएँ दरवाज़े से उतारें", en: "Get passengers out by the left door", pa: "ਸਵਾਰੀਆਂ ਨੂੰ ਖੱਬੇ ਦਰਵਾਜ਼ੇ ਤੋਂ ਉਤਾਰੋ", bn: "যাত্রীদের বাঁ দরজা দিয়ে নামান" },
    two: { hi: "बाइक किनारे लगाएँ, सड़क से हटें", en: "Move the bike to the edge, step off the road", pa: "ਬਾਈਕ ਕਿਨਾਰੇ ਲਾਓ, ਸੜਕ ਤੋਂ ਹਟੋ", bn: "বাইক ধারে রাখুন, রাস্তা থেকে সরে যান" },
    car: { hi: "सब लोग बाएँ दरवाज़े से उतरें", en: "Everyone out by the left door", pa: "ਸਾਰੇ ਖੱਬੇ ਦਰਵਾਜ਼ੇ ਤੋਂ ਉਤਰੋ", bn: "সবাই বাঁ দরজা দিয়ে নামুন" },
  };
  const out = L(lang, OUT[v]);
  const steps = [
    L(lang, { hi: "हैज़र्ड लाइट जलाएँ", en: "Hazard lights on", pa: "ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ", bn: "হ্যাজার্ড লাইট জ্বালান" }),
    out,
    L(lang, { hi: "रेलिंग के पीछे जाएँ, गाड़ी के पीछे खड़े न हों", en: "Go behind the crash barrier; never stand behind a vehicle", pa: "ਰੇਲਿੰਗ ਦੇ ਪਿੱਛੇ ਜਾਓ, ਗੱਡੀ ਦੇ ਪਿੱਛੇ ਨਾ ਖੜ੍ਹੋ", bn: "রেলিংয়ের পিছনে যান, গাড়ির পিছনে দাঁড়াবেন না" }),
    L(lang, { hi: "मदद: 112 · हाईवे: 1033", en: "Help: 112 · Highway: 1033", pa: "ਮਦਦ: 112 · ਹਾਈਵੇ: 1033", bn: "সাহায্য: 112 · হাইওয়ে: 1033" }),
  ];
  return {
    title: L(lang, { hi: "रुके हैं? पहले बाहर, सुरक्षित जगह", en: "Stopped? Get out to safety first", pa: "ਰੁਕੇ ਹੋ? ਪਹਿਲਾਂ ਬਾਹਰ, ਸੁਰੱਖਿਅਤ ਥਾਂ", bn: "থেমে আছেন? আগে বাইরে, নিরাপদ জায়গায়" }),
    steps,
    speak: L(lang, {
      hi: `रुके हैं तो ${steps[0]}। ${out}। रेलिंग के पीछे जाएँ। गाड़ी के पीछे खड़े न हों।`,
      en: `If you are stopped: ${steps[0]}. ${out}. Go behind the crash barrier. Do not stand behind the vehicle.`,
      pa: `ਰੁਕੇ ਹੋ ਤਾਂ ${steps[0]}। ${out}। ਰੇਲਿੰਗ ਦੇ ਪਿੱਛੇ ਜਾਓ। ਗੱਡੀ ਦੇ ਪਿੱਛੇ ਨਾ ਖੜ੍ਹੋ।`,
      bn: `থেমে থাকলে ${steps[0]}। ${out}। রেলিংয়ের পিছনে যান। গাড়ির পিছনে দাঁড়াবেন না।`,
    }),
  };
}

/** The over-speed nudge, spoken after a short caution tone. */
export function nudgePhrase(maxKmh: number, lang: Lang): string {
  return L(lang, { hi: `Speed zyada hai. Yahan ${hiNumber(maxKmh)} tak.`, en: `Too fast. ${maxKmh} here.`, pa: `ਸਪੀਡ ਜ਼ਿਆਦਾ ਹੈ। ਇੱਥੇ ${maxKmh} ਤੱਕ।`, bn: `গতি বেশি। এখানে ${maxKmh} পর্যন্ত।` });
}

/** Grey block in fog watch: no report here yet, so a precautionary number until someone reports. */
export function fogWatchGreyMessage(kmh: number, lang: Lang): CabMessage {
  return {
    state: "nodata",
    title: L(lang, { hi: "यहाँ अभी रिपोर्ट नहीं", en: "No report here yet", pa: "ਇੱਥੇ ਹਾਲੇ ਰਿਪੋਰਟ ਨਹੀਂ", bn: "এখানে এখনও রিপোর্ট নেই" }),
    line: L(lang, { hi: `धुंध की चेतावनी · रिपोर्ट आने तक ${kmh} से ज़्यादा नहीं`, en: `Fog watch · not above ${kmh} until someone reports`, pa: `ਧੁੰਦ ਦੀ ਚੇਤਾਵਨੀ · ਰਿਪੋਰਟ ਆਉਣ ਤੱਕ ${kmh} ਤੋਂ ਵੱਧ ਨਹੀਂ`, bn: `কুয়াশার সতর্কতা · রিপোর্ট না আসা পর্যন্ত ${kmh}-এর বেশি নয়` }),
    big: null,
    maxKmh: kmh,
    spoken: L(lang, {
      hi: `Yahan ki taaza report nahin. Dhundh ki chetavani hai. ${hiNumber(kmh)} se zyada nahin.`,
      en: `No report here yet. Fog watch is on. Not above ${kmh}.`,
      pa: `ਇੱਥੇ ਦੀ ਤਾਜ਼ਾ ਰਿਪੋਰਟ ਨਹੀਂ। ਧੁੰਦ ਦੀ ਚੇਤਾਵਨੀ ਹੈ। ${kmh} ਤੋਂ ਵੱਧ ਨਹੀਂ।`,
      bn: `এখানে এখনও রিপোর্ট নেই। কুয়াশার সতর্কতা চলছে। ${kmh}-এর বেশি নয়।`,
    }),
  };
}

/**
 * A school van's cab: every spoken speed starts with "children on board", so the driver hears whom the
 * number protects. The number itself already comes from the school-vehicle rules (never above 40).
 */
export function childrenOnBoard(m: CabMessage, lang: Lang): CabMessage {
  if (!m.spoken || m.maxKmh == null) return m;
  const pre = L(lang, { hi: "Bachche saath hain. ", en: "Children on board. ", pa: "ਬੱਚੇ ਨਾਲ ਹਨ। ", bn: "বাচ্চারা সঙ্গে আছে। " });
  return { ...m, spoken: pre + m.spoken };
}
