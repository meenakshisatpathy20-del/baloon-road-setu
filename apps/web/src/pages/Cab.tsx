import { useEffect, useRef, useState } from "react";
import { get, KIND_LABEL, liveSocket, post, worldFromUrl, type CabMessage, type CabState, type VehicleKind, dirName } from "../api";
import type { Corridor } from "@roadsetu/brain";
import { deadReckon, haversineM, L, LANG_LOCALE, type Lang, isVisibilityReport, nudgeDue, nudgePhrase, triageRules, visibilityFromWords, zoneInWindow, zoneMessage, type SpeedSample } from "@roadsetu/brain";
import { useTick, useWorld } from "../hooks";
import { CameraFog } from "../components/CameraFog";
import { Logo } from "../components/Header";
import { CabScreen } from "../components/CabScreen";

const LOST_AFTER_MS = 20_000; // 4 missed heartbeats

const T_HI = {
    who: "आप क्या चला रहे हैं?",
    lang: "भाषा",
    start: "सफ़र शुरू करें",
    mount: "फ़ोन को होल्डर में लगाएँ। चलते समय स्क्रीन न छुएँ, बोलकर पूछें।",
    demo: "डेमो ड्राइव (सिम्युलेटेड): गाड़ी घटना से कुछ km पहले से चलेगी, असली समय से 4 गुना तेज़।",
    demoBtn: "डेमो ड्राइव",
    gpsBtn: "असली ड्राइव (GPS)",
    gps: "असली ड्राइव: आपके फ़ोन का GPS आपकी km और दिशा बताता है (OpenStreetMap की असली सड़क रेखा पर)। लोकेशन की अनुमति दें।",
    lost: "सिग्नल नहीं मिल रहा",
    lostLine: "जो दिखे उसी हिसाब से चलें · धुंध में धीरे चलें",
    ack: "ठीक है",
    ahead: "आगे क्या है?",
    stop: "गाड़ी रुकी है",
    help: "मदद",
    mic: "🎤 बोलें",
    listening: "🎤 सुन रहा है…",
    notHeard: "Sunai nahin diya. Neeche ka button dabaiye.",
    notHeardLine: "सुनाई नहीं दिया · नीचे का बटन दबाएँ",
    install: "📲 होम स्क्रीन पर जोड़ें",
    askVis: "कितनी दूर तक दिख रहा है?",
    askVisSay: "Kitni door tak dikh raha hai? Boliye: pachaas, sau, ya do sau.",
    askVisHint: "बोलें: “पचास”, “सौ”, “दो सौ” · या साथी बटन दबाएँ",
    visGiven: "बार दृश्यता बताई",
    data: "डेटा",
    old: "पुराना",
    advisory: "सलाह मात्र · सड़क के संकेत और पुलिस के निर्देश सबसे ऊपर",
    route: "निकलने से पहले: अभी रास्ता कैसा है",
    co: "सहयात्री के लिए बटन",
    camera: "कैमरे से धुंध नापें",
    end: "सफ़र खत्म",
    report: "सफ़र रिपोर्ट",
    useful: "क्या इस सफ़र में RoadSetu काम आया?",
    yes: "👍 हाँ",
    no: "👎 नहीं",
    whatWrong: "क्या गड़बड़ हुई?",
    issues: { too_many: "बहुत ज़्यादा चेतावनी", wrong_place: "गलत जगह बताया", could_not_hear: "सुनाई नहीं दिया", too_late: "देर से बताया" },
    thanks: "धन्यवाद! आपका जवाब पायलट की असली रिपोर्ट में गिना जाएगा।",
    warnings: "चेतावनियाँ मिलीं",
    within: "समय सलाह की गति के अंदर",
    nudges: "बार गति याद दिलाई",
    again: "नया सफ़र",
  };
const T_EN: typeof T_HI = {
    who: "What are you driving?",
    lang: "Language",
    start: "Start trip",
    mount: "Put the phone in a holder. Don't touch the screen while moving: ask by voice.",
    demo: "Demo drive (simulated): your vehicle starts a few km before the incident and moves at 4× real time.",
    demoBtn: "Demo drive",
    gpsBtn: "Real drive (GPS)",
    gps: "Real drive: your phone's GPS gives your km and carriageway, on the real road line (OpenStreetMap). Allow location access.",
    lost: "Lost the RoadSetu signal",
    lostLine: "Drive by what you can see · slow down in fog",
    ack: "Theek hai (OK)",
    ahead: "What's ahead?",
    stop: "Vehicle stopped",
    help: "Help",
    mic: "🎤 Speak",
    listening: "🎤 Listening…",
    notHeard: "I didn't catch that. Please tap a button below.",
    notHeardLine: "Didn't catch that · tap a button below",
    install: "📲 Add to home screen",
    askVis: "How far can you see?",
    askVisSay: "How far can you see? Say fifty, a hundred, or two hundred.",
    askVisHint: "Say “fifty”, “a hundred”, “two hundred” · or a co-passenger taps",
    visGiven: "visibility reports given",
    data: "Data",
    old: "old",
    advisory: "Advisory only · road signs and police instructions come first",
    route: "Before you leave: the road right now",
    co: "Buttons for a co-passenger",
    camera: "Measure fog with the camera",
    end: "End trip",
    report: "Trip report",
    useful: "Was RoadSetu useful on this trip?",
    yes: "👍 Yes",
    no: "👎 No",
    whatWrong: "What went wrong?",
    issues: { too_many: "Too many alerts", wrong_place: "Wrong place", could_not_hear: "Couldn't hear it", too_late: "Came too late" },
    thanks: "Thank you! Your answer counts in the pilot's real-use report.",
    warnings: "warnings received",
    within: "of the time within the advised max",
    nudges: "speed reminders",
    again: "New trip",
  };
const T_PA: typeof T_HI = {
    who: "ਤੁਸੀਂ ਕੀ ਚਲਾ ਰਹੇ ਹੋ?",
    lang: "ਭਾਸ਼ਾ",
    start: "ਸਫ਼ਰ ਸ਼ੁਰੂ ਕਰੋ",
    mount: "ਫ਼ੋਨ ਨੂੰ ਹੋਲਡਰ ਵਿੱਚ ਲਾਓ। ਚੱਲਦੇ ਸਮੇਂ ਸਕ੍ਰੀਨ ਨਾ ਛੂਹੋ, ਬੋਲ ਕੇ ਪੁੱਛੋ।",
    demo: "ਡੈਮੋ ਡਰਾਈਵ (ਸਿਮੂਲੇਟਿਡ): ਗੱਡੀ ਘਟਨਾ ਤੋਂ ਕੁਝ km ਪਹਿਲਾਂ ਤੋਂ ਚੱਲੇਗੀ, ਅਸਲ ਸਮੇਂ ਤੋਂ 4 ਗੁਣਾ ਤੇਜ਼।",
    demoBtn: "ਡੈਮੋ ਡਰਾਈਵ",
    gpsBtn: "ਅਸਲ ਡਰਾਈਵ (GPS)",
    gps: "ਅਸਲ ਡਰਾਈਵ: ਤੁਹਾਡੇ ਫ਼ੋਨ ਦਾ GPS ਤੁਹਾਡੀ km ਅਤੇ ਦਿਸ਼ਾ ਦੱਸਦਾ ਹੈ (OpenStreetMap ਦੀ ਅਸਲ ਸੜਕ ਰੇਖਾ 'ਤੇ)। ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਦਿਓ।",
    lost: "ਸਿਗਨਲ ਨਹੀਂ ਮਿਲ ਰਿਹਾ",
    lostLine: "ਜੋ ਦਿਸੇ ਉਸ ਹਿਸਾਬ ਨਾਲ ਚੱਲੋ · ਧੁੰਦ ਵਿੱਚ ਹੌਲੀ ਚੱਲੋ",
    ack: "ਠੀਕ ਹੈ",
    ahead: "ਅੱਗੇ ਕੀ ਹੈ?",
    stop: "ਗੱਡੀ ਰੁਕੀ ਹੈ",
    help: "ਮਦਦ",
    mic: "🎤 ਬੋਲੋ",
    listening: "🎤 ਸੁਣ ਰਿਹਾ ਹੈ…",
    notHeard: "ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਹੇਠਾਂ ਦਾ ਬਟਨ ਦਬਾਓ।",
    notHeardLine: "ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ · ਹੇਠਾਂ ਦਾ ਬਟਨ ਦਬਾਓ",
    install: "📲 ਹੋਮ ਸਕ੍ਰੀਨ 'ਤੇ ਜੋੜੋ",
    askVis: "ਕਿੰਨੀ ਦੂਰ ਤੱਕ ਦਿਸ ਰਿਹਾ ਹੈ?",
    askVisSay: "ਕਿੰਨੀ ਦੂਰ ਤੱਕ ਦਿਸ ਰਿਹਾ ਹੈ? ਬੋਲੋ: ਪੰਜਾਹ, ਸੌ, ਜਾਂ ਦੋ ਸੌ।",
    askVisHint: "ਬੋਲੋ: “ਪੰਜਾਹ”, “ਸੌ”, “ਦੋ ਸੌ” · ਜਾਂ ਸਾਥੀ ਬਟਨ ਦਬਾਏ",
    visGiven: "ਵਾਰ ਦਿੱਖ ਦੱਸੀ",
    data: "ਡਾਟਾ",
    old: "ਪੁਰਾਣਾ",
    advisory: "ਸਿਰਫ਼ ਸਲਾਹ · ਸੜਕ ਦੇ ਸੰਕੇਤ ਅਤੇ ਪੁਲਿਸ ਦੀਆਂ ਹਦਾਇਤਾਂ ਸਭ ਤੋਂ ਉੱਪਰ",
    route: "ਨਿਕਲਣ ਤੋਂ ਪਹਿਲਾਂ: ਹੁਣ ਰਸਤਾ ਕਿਵੇਂ ਹੈ",
    co: "ਸਾਥੀ ਯਾਤਰੀ ਲਈ ਬਟਨ",
    camera: "ਕੈਮਰੇ ਨਾਲ ਧੁੰਦ ਮਾਪੋ",
    end: "ਸਫ਼ਰ ਖ਼ਤਮ",
    report: "ਸਫ਼ਰ ਰਿਪੋਰਟ",
    useful: "ਕੀ ਇਸ ਸਫ਼ਰ ਵਿੱਚ RoadSetu ਕੰਮ ਆਇਆ?",
    yes: "👍 ਹਾਂ",
    no: "👎 ਨਹੀਂ",
    whatWrong: "ਕੀ ਗੜਬੜ ਹੋਈ?",
    issues: { too_many: "ਬਹੁਤ ਜ਼ਿਆਦਾ ਚੇਤਾਵਨੀਆਂ", wrong_place: "ਗਲਤ ਥਾਂ ਦੱਸਿਆ", could_not_hear: "ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ", too_late: "ਦੇਰ ਨਾਲ ਦੱਸਿਆ" },
    thanks: "ਧੰਨਵਾਦ! ਤੁਹਾਡਾ ਜਵਾਬ ਪਾਇਲਟ ਦੀ ਅਸਲ ਰਿਪੋਰਟ ਵਿੱਚ ਗਿਣਿਆ ਜਾਵੇਗਾ।",
    warnings: "ਚੇਤਾਵਨੀਆਂ ਮਿਲੀਆਂ",
    within: "ਸਮਾਂ ਸਲਾਹ ਦੀ ਸਪੀਡ ਦੇ ਅੰਦਰ",
    nudges: "ਵਾਰ ਸਪੀਡ ਯਾਦ ਕਰਾਈ",
    again: "ਨਵਾਂ ਸਫ਼ਰ",
  };
const T_BN: typeof T_HI = {
    who: "আপনি কী চালাচ্ছেন?",
    lang: "ভাষা",
    start: "যাত্রা শুরু করুন",
    mount: "ফোনটি হোল্ডারে রাখুন। চলার সময় স্ক্রিন ছোঁবেন না, বলে জিজ্ঞেস করুন।",
    demo: "ডেমো ড্রাইভ (সিমুলেটেড): গাড়ি ঘটনার কয়েক km আগে থেকে চলবে, আসল সময়ের চেয়ে ৪ গুণ দ্রুত।",
    demoBtn: "ডেমো ড্রাইভ",
    gpsBtn: "আসল ড্রাইভ (GPS)",
    gps: "আসল ড্রাইভ: আপনার ফোনের GPS আপনার km ও দিক জানায় (OpenStreetMap-এর আসল রাস্তার রেখায়)। লোকেশনের অনুমতি দিন।",
    lost: "সংকেত পাওয়া যাচ্ছে না",
    lostLine: "যা দেখছেন সেই মতো চালান · কুয়াশায় ধীরে চালান",
    ack: "ঠিক আছে",
    ahead: "সামনে কী আছে?",
    stop: "গাড়ি থেমে আছে",
    help: "সাহায্য",
    mic: "🎤 বলুন",
    listening: "🎤 শুনছি…",
    notHeard: "শুনতে পাইনি। নিচের বোতাম টিপুন।",
    notHeardLine: "শুনতে পাইনি · নিচের বোতাম টিপুন",
    install: "📲 হোম স্ক্রিনে যোগ করুন",
    askVis: "কত দূর পর্যন্ত দেখা যাচ্ছে?",
    askVisSay: "কত দূর পর্যন্ত দেখা যাচ্ছে? বলুন: পঞ্চাশ, একশো, বা দুশো।",
    askVisHint: "বলুন: “পঞ্চাশ”, “একশো”, “দুশো” · বা সহযাত্রী বোতাম টিপুন",
    visGiven: "বার দৃশ্যমানতা জানিয়েছেন",
    data: "তথ্য",
    old: "পুরনো",
    advisory: "শুধু পরামর্শ · রাস্তার সংকেত ও পুলিশের নির্দেশ সবার আগে",
    route: "বেরোনোর আগে: এখন রাস্তা কেমন",
    co: "সহযাত্রীর জন্য বোতাম",
    camera: "ক্যামেরা দিয়ে কুয়াশা মাপুন",
    end: "যাত্রা শেষ",
    report: "যাত্রার রিপোর্ট",
    useful: "এই যাত্রায় RoadSetu কি কাজে এসেছে?",
    yes: "👍 হ্যাঁ",
    no: "👎 না",
    whatWrong: "কী সমস্যা হয়েছিল?",
    issues: { too_many: "অনেক বেশি সতর্কতা", wrong_place: "ভুল জায়গা বলেছে", could_not_hear: "শুনতে পাইনি", too_late: "দেরিতে বলেছে" },
    thanks: "ধন্যবাদ! আপনার উত্তর পাইলটের আসল রিপোর্টে গোনা হবে।",
    warnings: "সতর্কতা পেয়েছেন",
    within: "সময় পরামর্শের গতির মধ্যে",
    nudges: "বার গতি মনে করানো হয়েছে",
    again: "নতুন যাত্রা",
  };
const T: Record<Lang, typeof T_HI> = {
  hi: T_HI,
  en: T_EN,
  pa: T_PA,
  bn: T_BN,
};


/** Fixed voice intents, matched from what the driver says (Hindi, Hinglish or English). Never free text. */
export function matchIntent(text: string): "ack" | "ahead" | "report_stop" | "confirm_crash" | "help" | "visibility" | "road_defect" | null {
  const t = text.toLowerCase();
  if (isVisibilityReport(t)) return "visibility";
  // Broken road: potholes, unpaved, unmarked breaker, slippery. Kept as a note for the Conditions agent.
  if (/gaddh|gadd?he|गड्ढ|pothole|toot[iy] sadak|टूटी सड़क|kachch?i sadak|कच्ची सड़क|breaker|ब्रेकर|fisal|फिसल|ਟੋਏ|ਟੁੱਟੀ ਸੜਕ|গর্ত|ভাঙা রাস্তা/.test(t)) return "road_defect";
  // Hindi, Hinglish, English, Punjabi (ਗੁਰਮੁਖੀ) and Bengali (বাংলা).
  if (/accident|एक्सीडेंट|दुर्घटना|haan|हाँ|हां|ਹਾਦਸਾ|ਟੱਕਰ|ਐਕਸੀਡੈਂਟ|ਹਾਂ|দুর্ঘটনা|অ্যাক্সিডেন্ট|ধাক্কা|হ্যাঁ/.test(t)) return "confirm_crash";
  if (/madad|मदद|help|bachao|बचाओ|ਮਦਦ|ਬਚਾਓ|সাহায্য|বাঁচাও/.test(t)) return "help";
  if (/ruk|रुक|stop|khada|खड़ा|band|ਰੁਕ|ਖੜ੍ਹੀ|ਖ਼ਰਾਬ|থেমে|দাঁড়িয়ে|খারাপ/.test(t)) return "report_stop";
  if (/aage|आगे|ahead|kya hai|क्या है|ਅੱਗੇ|ਕੀ ਹੈ|সামনে|কী আছে/.test(t)) return "ahead";
  if (/theek|ठीक|ok|okay|samajh|समझ|haan ji|ਠੀਕ|ਸਮਝ|ঠিক|বুঝেছি/.test(t)) return "ack";
  return null;
}

/** What this server offers: GPS road lines, and a language model for free speech (from /api/status). */
let server: { gps: boolean; model: { reachable: boolean } } = { gps: false, model: { reachable: false } };
fetch("/api/status")
  .then((r) => r.json())
  .then((a) => (server = a))
  .catch(() => {});

/** Speak a fixed sentence with the phone's own voice (it works offline). */
function speak(text: string, lang: Lang, interrupt = true) {
  if (!text) return;
  speakLocal(text, lang, interrupt);
}

function speakLocal(text: string, lang: Lang, interrupt = true) {
  if (!text || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANG_LOCALE[lang];
  const voice = speechSynthesis.getVoices().find((v) => v.lang === u.lang) ?? speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang));
  if (voice) u.voice = voice;
  u.rate = 0.95;
  if (interrupt) speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/**
 * Earcons: a distinct tone pattern before each spoken instruction, as cockpit alerts do, so the
 * driver knows how serious it is before the words arrive, without looking at the screen.
 */
let audioCtx: AudioContext | null = null;
function earcon(kind: "danger" | "caution" | "info") {
  try {
    audioCtx ??= new AudioContext();
    const pattern = kind === "danger" ? [880, 660, 880, 660] : kind === "caution" ? [660, 880] : [740];
    pattern.forEach((f, i) => {
      const o = audioCtx!.createOscillator();
      const g = audioCtx!.createGain();
      o.frequency.value = f;
      o.type = "sine";
      const t0 = audioCtx!.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      o.connect(g).connect(audioCtx!.destination);
      o.start(t0);
      o.stop(t0 + 0.15);
    });
  } catch {
    /* no audio: speech still works */
  }
}

/**
 * Haptics: a rider on a two-wheeler cannot look at a screen, and in a helmet may not hear the voice.
 * The phone in a pocket or on the handlebar says it by touch: three long pulses for danger or hold,
 * two short for slow down, one tap for information. The same patterns every time, like a railway bell code.
 */
const HAPTIC: Record<"danger" | "caution" | "info", number[]> = { danger: [400, 150, 400, 150, 400], caution: [120, 120, 120], info: [60] };
function buzz(kind: "danger" | "caution" | "info") {
  try {
    navigator.vibrate?.(HAPTIC[kind]);
  } catch {
    /* no vibration motor */
  }
}

/** Every alert also shows on screen as a pulse, for a muted laptop or a phone with no vibration motor. */
export type AlertPulse = { kind: "danger" | "caution" | "info"; text: string; at: number };
function pulse(kind: AlertPulse["kind"], text: string) {
  window.dispatchEvent(new CustomEvent<AlertPulse>("roadsetu:alert", { detail: { kind, text, at: Date.now() } }));
}

/** Quiet mode: routine updates (info) only flash on screen; warnings and hazards are still spoken. */
let quietMode = (() => { try { return localStorage.getItem("roadsetu:quiet") === "1"; } catch { return false; } })();
function announce(kind: "danger" | "caution" | "info", text: string, lang: Lang, interrupt = true) {
  if (quietMode && kind === "info") { pulse(kind, text); return; }
  earcon(kind);
  buzz(kind);
  pulse(kind, text);
  setTimeout(() => speak(text, lang, interrupt), kind === "danger" ? 700 : 400);
}

export function Cab() {
  const world = worldFromUrl();
  const [kind, setKind] = useState<VehicleKind>("car");
  const [lang, setLang] = useState<Lang>("hi");
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [cab, setCab] = useState<CabState | null>(null);
  const [lastBeat, setLastBeat] = useState(0);
  const [reply, setReply] = useState("");
  const [night, setNight] = useState(() => {
    const h = new Date().getHours();
    return h >= 18 || h < 6;
  });
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState("");
  const spokenKey = useRef("");
  const [showCo, setShowCo] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [quiet, setQuietState] = useState(quietMode);
  const setQuiet = (q: boolean) => { quietMode = q; setQuietState(q); try { localStorage.setItem("roadsetu:quiet", q ? "1" : "0"); } catch { /* private mode */ } };
  const [mode, setMode] = useState<"demo" | "gps">("demo");
  const [gpsNote, setGpsNote] = useState("");
  /** Off the road in GPS mode: the last signal is not about where you are, so it is not shown. */
  const [offRoad, setOffRoad] = useState(false);
  const gpsWatch = useRef<number | null>(null);
  const motion = useRef<{ t: number; speedKmh: number; accelG?: number }[]>([]);
  /** Live GPS speed (still known in a dead zone) and when the last cab state arrived. */
  const gpsSpeed = useRef<number | null>(null);
  const cabAt = useRef(0);
  const [ended, setEnded] = useState<null | { vid?: string; warnings: number; withinPct: number | null; minutes: number; nudges: number; vis: number; mode: "demo" | "gps"; kind: VehicleKind }>(null);
  /** After the trip: null = not asked yet, "no" = waiting for what went wrong, "sent" = done. */
  const [fb, setFb] = useState<null | "no" | "sent">(null);
  async function sendFeedback(useful: boolean, issue: string | null = null) {
    if (!ended) return;
    setFb("sent");
    try { await post("/api/feedback", { world, mode: ended.mode, kind: ended.kind, useful, issue, warnings: ended.warnings, withinPct: ended.withinPct, minutes: ended.minutes }); } catch { /* best effort */ }
  }
  const trip = useRef({ warnings: 0, tracked: 0, within: 0, started: 0, lastSec: 0, nudges: 0, vis: 0 });
  const { state: road } = useWorld(world);
  useTick(1000);
  const t = T[lang];

  async function start() {
    setErr("");
    earcon("info"); // unlocks audio on mobile browsers (needs a tap)
    speak(L(lang, { hi: "RoadSetu shuru. Surakshit safar.", en: "RoadSetu started. Safe journey.", pa: "ਰੋਡਸੇਤੂ ਸ਼ੁਰੂ। ਸੁਰੱਖਿਅਤ ਸਫ਼ਰ।", bn: "রোডসেতু শুরু হল। নিরাপদে যাত্রা করুন।" }), lang);
    try {
      const r = await post<{ vehicleId: string; state: CabState }>("/api/cab/join", { world, kind, lang, mode, hurry: new URLSearchParams(location.search).has("hurry") });
      setVehicleId(r.vehicleId);
      if (mode === "gps") startGps(r.vehicleId);
      setEnded(null);
      trip.current = { warnings: 0, tracked: 0, within: 0, started: Date.now(), lastSec: 0, nudges: 0, vis: 0 };
      setCab(r.state);
      setLastBeat(Date.now());
      await keepAwake();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  /**
   * Real drive: the phone's GPS (and its accelerometer, for the auto-flare) go to the server,
   * which finds the km and carriageway on the real road line (OpenStreetMap).
   */
  function startGps(id: string) {
    if (!("geolocation" in navigator)) {
      setGpsNote(L(lang, { hi: "इस फ़ोन में GPS नहीं मिला।", en: "No GPS on this device.", pa: "ਇਸ ਫ਼ੋਨ ਵਿੱਚ GPS ਨਹੀਂ ਮਿਲਿਆ।", bn: "এই ফোনে GPS পাওয়া যায়নি।" }));
      return;
    }
    let speedNow = 0;
    const onMotion = (ev: DeviceMotionEvent) => {
      const a = ev.acceleration;
      if (!a || a.x == null) return;
      const g = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) / 9.81;
      const last = motion.current[motion.current.length - 1];
      if (!last || g > (last.accelG ?? 0) || Date.now() - last.t > 250) motion.current.push({ t: Date.now(), speedKmh: speedNow, accelG: Math.round(g * 100) / 100 });
      if (motion.current.length > 40) motion.current.splice(0, motion.current.length - 40);
    };
    try {
      (DeviceMotionEvent as any).requestPermission?.().catch(() => {});
    } catch {
      /* not iOS */
    }
    window.addEventListener("devicemotion", onMotion);
    let lastSent = 0;
    let lastFix: { t: number; lat: number; lon: number } | null = null;
    gpsWatch.current = navigator.geolocation.watchPosition(
      async (p) => {
        // Some phones give no speed: work it out from the last fix (ignoring jitter under 5 m).
        if (p.coords.speed != null) speedNow = Math.max(0, p.coords.speed * 3.6);
        else if (lastFix) {
          const dt = (p.timestamp - lastFix.t) / 1000;
          const d = haversineM([lastFix.lon, lastFix.lat], [p.coords.longitude, p.coords.latitude]);
          if (dt >= 1) speedNow = d < 5 ? 0 : Math.min(200, (d / dt) * 3.6);
        }
        lastFix = { t: p.timestamp, lat: p.coords.latitude, lon: p.coords.longitude };
        gpsSpeed.current = speedNow;
        motion.current.push({ t: Date.now(), speedKmh: Math.round(speedNow) });
        if (Date.now() - lastSent < 1500) return;
        lastSent = Date.now();
        try {
          const r = await post<{ onRoad: boolean; inPilot?: boolean; state?: CabState; offsetM?: number | null }>("/api/cab/gps", {
            world,
            vehicleId: id,
            kind,
            lat: p.coords.latitude,
            lon: p.coords.longitude,
            speedKmh: Math.round(speedNow),
            heading: p.coords.heading ?? undefined,
            samples: motion.current.slice(-20),
          });
          const roadName = road?.corridor.shortName ?? road?.corridor.name ?? "";
          const span = road ? `km ${road.corridor.kmStart}–${road.corridor.kmEnd}` : "";
          setOffRoad(!r.onRoad);
          if (!r.onRoad) setGpsNote(L(lang, { hi: `आप ${roadName} पर नहीं हैं। सड़क पर आते ही संकेत शुरू होंगे।`, en: `You are not on ${roadName}. Signals start once you are on it.`, pa: `ਤੁਸੀਂ ${roadName} 'ਤੇ ਨਹੀਂ ਹੋ। ਸੜਕ 'ਤੇ ਆਉਂਦੇ ਹੀ ਸੰਕੇਤ ਸ਼ੁਰੂ ਹੋਣਗੇ।`, bn: `আপনি ${roadName}-এ নেই। রাস্তায় উঠলেই সংকেত শুরু হবে।` }));
          else if (!r.inPilot) setGpsNote(L(lang, { hi: `पायलट हिस्सा ${span} है। अभी आपके लिए डेटा नहीं।`, en: `The pilot stretch is ${span}. No data for your km yet.`, pa: `ਪਾਇਲਟ ਹਿੱਸਾ ${span} ਹੈ। ਹਾਲੇ ਤੁਹਾਡੇ ਲਈ ਡਾਟਾ ਨਹੀਂ।`, bn: `পাইলট অংশ ${span}। এখনও আপনার জন্য তথ্য নেই।` }));
          else setGpsNote("");
          if (r.state) {
            cabAt.current = Date.now();
            setCab(r.state);
            setLastBeat(Date.now());
          }
        } catch (e) {
          setGpsNote((e as Error).message);
        }
      },
      (e) => setGpsNote(L(lang, { hi: `GPS चालू करें (${e.message})`, en: `Turn on location (${e.message})`, pa: `GPS ਚਾਲੂ ਕਰੋ (${e.message})`, bn: `GPS চালু করুন (${e.message})` })),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
  }

  useEffect(
    () => () => {
      if (gpsWatch.current != null) navigator.geolocation.clearWatch(gpsWatch.current);
    },
    [],
  );

  useEffect(() => {
    if (!vehicleId) return;
    return liveSocket({ world, role: "cab", vehicleId }, (m) => { if (m.type === "cab" && m.state) { cabAt.current = Date.now(); setCab(m.state); } }, setLastBeat);
  }, [vehicleId, world]);

  // The phone says at once when it loses the network (airplane mode, no signal); missed heartbeats catch the rest.
  const [netOn, setNetOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setNetOn(true), off = () => setNetOn(false);
    addEventListener("online", on); addEventListener("offline", off);
    return () => { removeEventListener("online", on); removeEventListener("offline", off); };
  }, []);
  const lost = vehicleId != null && (!netOn || Date.now() - lastBeat > LOST_AFTER_MS);
  const offline = lost && cab ? offlineView(cab, road?.corridor ?? savedCorridor(world), gpsSpeed.current, cabAt.current, lang) : null;
  const msg: CabMessage | null = offRoad
    ? { state: "nodata", title: L(lang, { hi: "इस सड़क पर नहीं", en: "Not on this road", pa: "ਇਸ ਸੜਕ 'ਤੇ ਨਹੀਂ", bn: "এই রাস্তায় নেই" }), line: gpsNote, big: null, maxKmh: null, spoken: "" }
    : lost
      ? offline?.msg ?? { state: "nodata", title: t.lost, line: t.lostLine, big: null, maxKmh: null, spoken: "" }
      : cab?.message ?? null;

  // Keep the road's fixed zones for dead zones and reloads without network.
  useEffect(() => {
    if (road?.corridor) try { localStorage.setItem(`roadsetu:corridor:${world}`, JSON.stringify(road.corridor)); } catch { /* storage full or blocked */ }
  }, [road?.corridor, world]);

  // Losing the signal is said once, plainly: silence must never sound like "all clear".
  const lostSpoken = useRef(false);
  useEffect(() => {
    if (!lost) { lostSpoken.current = false; return; }
    if (lostSpoken.current || !vehicleId) return;
    lostSpoken.current = true;
    announce("caution", L(lang, { hi: "RoadSetu ka signal nahin mil raha. Live chetavani band hai. Dhyaan se chalein.", en: "RoadSetu signal lost. Live warnings are off. Drive carefully.", pa: "ਰੋਡਸੇਤੂ ਦਾ ਸਿਗਨਲ ਨਹੀਂ ਮਿਲ ਰਿਹਾ। ਲਾਈਵ ਚੇਤਾਵਨੀ ਬੰਦ ਹੈ। ਧਿਆਨ ਨਾਲ ਚੱਲੋ।", bn: "রোডসেতুর সংকেত পাওয়া যাচ্ছে না। লাইভ সতর্কতা বন্ধ। সাবধানে চালান।" }), lang, false);
  });

  // Speak each new instruction once (fixed templates from the server; never generated text).
  useEffect(() => {
    if (!msg) return;
    const key = `${msg.state}|${msg.title}|${msg.big}|${msg.maxKmh}`;
    if (key === spokenKey.current) return;
    spokenKey.current = key;
    if (msg.state !== "clear" && msg.state !== "nodata") trip.current.warnings++;
    if (msg.spoken) announce(msg.state === "danger" || msg.state === "hold" ? "danger" : msg.state === "slow" || msg.state === "tail" ? "caution" : "info", msg.spoken, lang);
  });

  // Distant signal: spoken again at each new kilometre as the driver closes in.
  const ahead = lost ? null : cab?.ahead ?? null;
  const aheadKey = useRef("");
  useEffect(() => {
    const key = ahead ? `${ahead.state}|${Math.ceil(ahead.distanceM / 1000)}` : "";
    if (key === aheadKey.current) return;
    aheadKey.current = key;
    if (ahead) {
      trip.current.warnings++;
      announce("caution", ahead.spoken, lang, false);
    }
  });

  // Entering a zone: one soft tone and tap, no words (the words came 500 m before). Avoids nagging.
  const inZone = useRef("");
  useEffect(() => {
    const z = lost ? null : cab?.zone ?? null;
    const key = z && z.distanceM <= 0 ? z.name : "";
    if (key === inZone.current) return;
    inZone.current = key;
    if (key) { earcon("info"); buzz("info"); pulse("info", `${z!.name}: ${z!.kmh} km/h`); }
  });

  // Control-room notices (approved by a person) are spoken once.
  const noticeKey = useRef("");
  useEffect(() => {
    const n = lost ? "" : cab?.notice ?? "";
    if (n === noticeKey.current) return;
    noticeKey.current = n;
    if (n) announce("info", n.replace(/^[^:]+: /, ""), lang, false);
  });

  // Stopped in fog: the next danger is the vehicle behind. Spoken once per stop, with the danger tone.
  const stopSpoken = useRef(false);
  useEffect(() => {
    const s = lost ? null : cab?.stopped ?? null;
    if (!s) { stopSpoken.current = false; return; }
    if (stopSpoken.current) return;
    stopSpoken.current = true;
    announce("danger", s.speak, lang);
  });

  // Over-speed nudge: above the advised max for 4 s → one short sentence, at most every 30 s.
  const speedHist = useRef<SpeedSample[]>([]);
  const lastNudge = useRef<number | null>(null);
  const [nudging, setNudging] = useState(false);
  useEffect(() => {
    if (!cab || lost || ended || cab.stopped) { speedHist.current = []; return; }
    const max = msg && (msg.state === "slow" || msg.state === "danger" || msg.state === "clear") && msg.maxKmh ? msg.maxKmh : cab.limit?.kmh;
    if (!max) return;
    const now = Date.now();
    const h = speedHist.current;
    if (h.length && now - h[h.length - 1].t < 900) return; // one sample a second is enough
    h.push({ t: now, kmh: cab.speedKmh, maxKmh: max });
    while (h.length && h[0].t < now - 10_000) h.shift();
    const due = nudgeDue(h, lastNudge.current, now);
    if (!due) return;
    lastNudge.current = now;
    trip.current.nudges++;
    setNudging(true);
    setTimeout(() => setNudging(false), 4000);
    const kids = kind === "school_van" ? L(lang, { hi: "Bachche saath hain. ", en: "Children on board. ", pa: "ਬੱਚੇ ਨਾਲ ਹਨ। ", bn: "বাচ্চারা সঙ্গে আছে। " }) : "";
    announce("caution", kids + nudgePhrase(due.maxKmh, lang), lang, false);
  });

  // Pilot-report style: on a grey block in fog the server asks this driver, rarely, how far they
  // can see. The question is spoken, the phone listens for one word, and big buttons serve a co-passenger.
  const [asking, setAsking] = useState(false);
  const askOpen = !!cab?.askVisibility && !lost && !ended && !cab?.stopped && !offRoad;
  // The server's ask is a one-off flag: once asked, the buttons stay up for 20 s or until answered,
  // and close at once if the situation changes (stopped, offline, off the road, trip ended).
  const blockedAsk = lost || !!ended || !!cab?.stopped || offRoad;
  const askTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    if (blockedAsk) { setAsking(false); askTimers.current.forEach(clearTimeout); }
  }, [blockedAsk]);
  useEffect(() => {
    if (!askOpen || asking) return;
    setAsking(true);
    announce("info", t.askVisSay, lang, false);
    askTimers.current.forEach(clearTimeout);
    askTimers.current = [setTimeout(() => listen(true), 4200), setTimeout(() => setAsking(false), 20_000)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askOpen]);
  useEffect(() => () => askTimers.current.forEach(clearTimeout), []);

  // Trip report: each second, is the driver at or under the advised max (5 km/h tolerance)?
  useEffect(() => {
    if (!cab || lost || ended) return;
    const max = msg && (msg.state === "slow" || msg.state === "danger") && msg.maxKmh ? msg.maxKmh : cab.limit?.kmh;
    if (!max || cab.speedKmh < 3) return;
    const sec = Math.floor(Date.now() / 1000);
    if (sec === trip.current.lastSec) return; // count each second once, however often we re-render
    trip.current.lastSec = sec;
    trip.current.tracked++;
    if (cab.speedKmh <= max + 5) trip.current.within++;
  });

  function endTrip() {
    const t0 = trip.current;
    setFb(null);
    setEnded({ vid: vehicleId ?? undefined, mode, kind, warnings: t0.warnings, nudges: t0.nudges, vis: t0.vis, withinPct: t0.tracked ? Math.round((100 * t0.within) / t0.tracked) : null, minutes: Math.max(1, Math.round((Date.now() - t0.started) / 60000)) });
    setVehicleId(null);
    window.speechSynthesis?.cancel();
    
    if (gpsWatch.current != null) navigator.geolocation.clearWatch(gpsWatch.current);
    gpsWatch.current = null;
    setGpsNote("");
    setOffRoad(false);
  }

  async function intent(name: string, extra: Record<string, unknown> = {}) {
    if (!vehicleId) return;
    // Store-and-forward: a report made with no network is saved on the phone at this km, and sent on reconnect.
    const saveOffline = () => {
      const item = sealQueued({ id: `${vehicleId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, intent: name, extra, km: cab?.km ?? 0, at: Date.now() });
      setQueue((q) => { const n = [...q, item].slice(-50); saveQueue(world, n); return n; });
      const msg = L(lang, { hi: "नेटवर्क नहीं है। आपकी रिपोर्ट फ़ोन में सेव है, नेटवर्क आते ही भेज देंगे।", en: "No network. Your report is saved on this phone and will be sent as soon as the network is back.", pa: "ਨੈੱਟਵਰਕ ਨਹੀਂ ਹੈ। ਤੁਹਾਡੀ ਰਿਪੋਰਟ ਫ਼ੋਨ ਵਿੱਚ ਸੇਵ ਹੈ, ਨੈੱਟਵਰਕ ਆਉਂਦੇ ਹੀ ਭੇਜ ਦਿਆਂਗੇ।", bn: "নেটওয়ার্ক নেই। আপনার রিপোর্ট ফোনে সেভ আছে, নেটওয়ার্ক এলেই পাঠানো হবে।" });
      setReply(`💾 ${msg}`);
      speak(msg, lang);
      try { navigator.vibrate?.([80, 60, 80]); } catch { /* no vibration motor */ }
    };
    const queueable = QUEUEABLE.has(name);
    if (queueable && (lost || !navigator.onLine)) return saveOffline();
    try {
      const r = await post<{ reply: string }>("/api/voice", { world, vehicleId, intent: name, lang, ...extra });
      if (name === "visibility") trip.current.vis++;
      setReply(r.reply);
      speak(r.reply, lang);
    } catch (e) {
      if (queueable && e instanceof TypeError) return saveOffline(); // fetch failed: no network
      setReply((e as Error).message);
    }
  }

  // The offline queue, and the resync when the network is back: oldest first, each once, timed.
  const [queue, setQueue] = useState<Queued[]>(() => loadQueue(world));
  const [synced, setSynced] = useState<{ sent: number; dropped: number; ms: number; at: number } | null>(null);
  const flushing = useRef(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (lost || !vehicleId || queue.length === 0 || flushing.current || !navigator.onLine) return;
    flushing.current = true;
    setSending(true);
    (async () => {
      const t0 = performance.now();
      let sent = 0, dropped = 0;
      const left: Queued[] = [];
      for (const q of queue) {
        if (!checkQueued(q)) { dropped++; continue; } // damaged in storage: never send a changed report
        try {
          await post("/api/voice", { world, vehicleId, intent: q.intent, lang, ...q.extra, queued: true, queueId: q.id, km: q.km, agoS: Math.round((Date.now() - q.at) / 1000) });
          sent++;
        } catch (e) {
          if (e instanceof TypeError) left.push(q); // still offline: keep it
          else dropped++; // the server refused it (too old, too far): drop it, it would mislead
        }
      }
      saveQueue(world, left);
      setQueue(left);
      if (sent + dropped > 0) {
        setSynced({ sent, dropped, ms: Math.round(performance.now() - t0), at: Date.now() });
        if (sent > 0) {
          const m = L(lang, { hi: `नेटवर्क वापस आया। आपकी ${sent} रिपोर्ट भेज दी गई।`, en: `Network is back. Your ${sent} saved ${sent === 1 ? "report was" : "reports were"} sent.`, pa: `ਨੈੱਟਵਰਕ ਵਾਪਸ ਆਇਆ। ਤੁਹਾਡੀਆਂ ${sent} ਰਿਪੋਰਟਾਂ ਭੇਜ ਦਿੱਤੀਆਂ।`, bn: `নেটওয়ার্ক ফিরে এসেছে। আপনার ${sent}টি রিপোর্ট পাঠানো হয়েছে।` });
          setReply(`✅ ${m}`);
          speak(m, lang);
        }
      }
      setSending(false);
      flushing.current = false;
    })();
  }, [lost, queue, vehicleId, world]);

  /** A visibility answer, spoken or tapped: one medium-trust reading at this phone's position. */
  function answerVisibility(visM: number, camera = false) {
    setAsking(false);
    askTimers.current.forEach(clearTimeout);
    setCam(false);
    intent("visibility", camera ? { visM, camera: true } : { visM });
  }
  const [cam, setCam] = useState(false);

  /** The screen must stay on while driving; the browser drops the lock whenever the page is hidden. */
  const wake = useRef<any>(null);
  async function keepAwake() {
    try {
      if (!wake.current || wake.current.released) wake.current = await (navigator as any).wakeLock?.request("screen");
    } catch {
      /* wake lock not available (old browser, battery saver): audio still works */
    }
  }
  useEffect(() => {
    if (!vehicleId) { wake.current?.release?.(); wake.current = null; return; }
    // Back from a phone call or another app: keep the screen on again and repeat the current instruction once.
    const back = () => { if (document.visibilityState === "visible") { keepAwake(); spokenKey.current = ""; aheadKey.current = ""; } };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [vehicleId]);

  /** Low battery and not charging: switch to the black audio-only screen, which uses far less power. */
  useEffect(() => {
    if (!vehicleId) return;
    let bat: any = null;
    const check = () => { if (bat && !bat.charging && bat.level <= 0.2) setAudioOnly(true); };
    (navigator as any).getBattery?.().then((b: any) => { bat = b; check(); b.addEventListener("levelchange", check); b.addEventListener("chargingchange", check); }).catch(() => {});
    return () => { bat?.removeEventListener?.("levelchange", check); bat?.removeEventListener?.("chargingchange", check); };
  }, [vehicleId]);

  /** Install as an app (Android Chrome offers this once the page qualifies). */
  const [installEvt, setInstallEvt] = useState<any>(null);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);

  function listen(answerMode = false) {
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) {
      setReply(L(lang, { hi: "इस ब्राउज़र में बोलकर पूछना उपलब्ध नहीं। बटन दबाएँ।", en: "Voice input is not available in this browser. Use the buttons.", pa: "ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਬੋਲ ਕੇ ਪੁੱਛਣਾ ਉਪਲਬਧ ਨਹੀਂ। ਬਟਨ ਦਬਾਓ।", bn: "এই ব্রাউজারে বলে জিজ্ঞেস করা যায় না। বোতাম টিপুন।" }));
      return;
    }
    const rec = new SR();
    rec.lang = LANG_LOCALE[lang];
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    setListening(true);
    let heard = false;
    // Road noise often beats the microphone: say so once, out loud, and point to the big buttons.
    const notHeard = () => {
      announce("info", t.notHeard, lang, false);
      setReply(t.notHeardLine);
    };
    rec.onresult = (e: any) => {
      heard = true;
      const texts: string[] = Array.from(e.results[0]).map((a: any) => a.transcript);
      // One sentence can carry two reports: "truck kharab khada hai, kuch dikh nahi raha" is a stopped
      // vehicle and a visibility. The triage rules (packages/brain) split it; both go in, one reply is spoken.
      const tri = answerMode ? null : triageRules(texts[0]);
      if (tri?.intent === "STOPPED_VEHICLE_AND_FOG") {
        intent("report_stop");
        if (tri.visibilityEst != null && vehicleId) post("/api/voice", { world, vehicleId, intent: "visibility", visM: tri.visibilityEst, lang }).catch(() => {});
        return;
      }
      const vis = texts.map((x) => (answerMode || isVisibilityReport(x) ? visibilityFromWords(x) : null)).find((x) => x != null);
      if (vis != null) return answerVisibility(vis);
      if (answerMode) return notHeard();
      const hit = texts.map(matchIntent).find(Boolean);
      if (hit) intent(hit, hit === "road_defect" ? { text: texts[0] } : {});
      else if (server.model.reachable)
        post<{ intent: string | null; visM: number | null }>("/api/voice/understand", { world, text: texts[0] })
          .then((r) => (r.intent === "visibility" && r.visM ? answerVisibility(r.visM) : r.intent ? intent(r.intent) : setReply(L(lang, { hi: `समझ नहीं आया: “${texts[0]}”. कहें: “आगे क्या है?”`, en: `Didn't catch that: “${texts[0]}”. Say “what's ahead?”`, pa: `ਸਮਝ ਨਹੀਂ ਆਇਆ: “${texts[0]}”। ਕਹੋ: “ਅੱਗੇ ਕੀ ਹੈ?”`, bn: `বুঝতে পারিনি: “${texts[0]}”। বলুন: “সামনে কী আছে?”` }))))
          .catch(() => setReply(texts[0]));
      else setReply(L(lang, { hi: `समझ नहीं आया: “${texts[0]}”. कहें: “आगे क्या है?”`, en: `Didn't catch that: “${texts[0]}”. Say “what's ahead?”`, pa: `ਸਮਝ ਨਹੀਂ ਆਇਆ: “${texts[0]}”। ਕਹੋ: “ਅੱਗੇ ਕੀ ਹੈ?”`, bn: `বুঝতে পারিনি: “${texts[0]}”। বলুন: “সামনে কী আছে?”` }));
    };
    rec.onend = () => {
      setListening(false);
      if (!heard && answerMode) notHeard();
    };
    rec.onerror = () => setListening(false);
    rec.start();
  }

  if (!vehicleId)
    return (
      <div className="cab" style={{ padding: 20, gap: 18, maxWidth: 560, margin: "0 auto" }}>
        <div className="tri" style={{ margin: "-20px -20px 0" }} />
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <Logo size={44} />
          <div>
            <b style={{ fontSize: 22, color: "var(--navy)" }}>Setu Cab</b>
            <div className="note deva">जहाँ नज़र रुके, वहाँ सेतु देखे।</div>
          </div>
        </div>
        <div>
          <p style={{ fontWeight: 700, margin: "0 0 8px" }}>{t.lang}</p>
          <div className="choice">
            {([["hi", "हिंदी"], ["en", "English"], ["pa", "ਪੰਜਾਬੀ"], ["bn", "বাংলা"]] as [Lang, string][]).map(([l, name]) => (
              <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)} aria-pressed={lang === l} lang={l}>
                {name}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p style={{ fontWeight: 700, margin: "0 0 8px" }}>{t.who}</p>
          <div className="choice">
            {(Object.keys(KIND_LABEL) as VehicleKind[]).map((k) => (
              <button
                key={k}
                className={kind === k ? "on" : ""}
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                disabled={k === "tractor" && road?.corridor.layout === "divided"}
                title={k === "tractor" && road?.corridor.layout === "divided" ? "Tractors are not allowed on expressways" : undefined}
              >
                <span style={{ fontSize: 30 }}>{KIND_LABEL[k].icon}</span>
                {KIND_LABEL[k][lang]}
              </button>
            ))}
          </div>
        </div>
        {road?.corridor.layout === "divided" && (
          <p className="note" style={{ marginTop: -8 }}>
            🚜 {L(lang, { hi: "एक्सप्रेसवे पर ट्रैक्टर की अनुमति नहीं।", en: "Tractors are not allowed on expressways.", pa: "ਐਕਸਪ੍ਰੈਸਵੇ 'ਤੇ ਟਰੈਕਟਰ ਦੀ ਇਜਾਜ਼ਤ ਨਹੀਂ।", bn: "এক্সপ্রেসওয়েতে ট্রাক্টরের অনুমতি নেই।" })}{" "}
            <a href="/?road=rural">{L(lang, { hi: "गाँव की सड़क आज़माएँ →", en: "Try the rural road →", pa: "ਪਿੰਡ ਦੀ ਸੜਕ ਅਜ਼ਮਾਓ →", bn: "গ্রামের রাস্তা চেষ্টা করুন →" })}</a>
          </p>
        )}
        <p className="note" style={{ margin: 0 }}>{road?.corridor.name}</p>
        {ended && (
          <div className="card" style={{ padding: 14 }}>
            <b style={{ color: "var(--navy)" }}>{t.report}</b>
            <div style={{ display: "flex", gap: 18, marginTop: 8, flexWrap: "wrap" }}>
              <span><b style={{ fontSize: 26 }}>{ended.warnings}</b> {t.warnings}</span>
              {ended.withinPct != null && <span><b style={{ fontSize: 26 }}>{ended.withinPct}%</b> {t.within}</span>}
              <span><b style={{ fontSize: 26 }}>{ended.nudges}</b> {t.nudges}</span>
              {ended.vis > 0 && <span><b style={{ fontSize: 26 }}>{ended.vis}</b> {t.visGiven}</span>}
              <span><b style={{ fontSize: 26 }}>{ended.minutes}</b> min</span>
            </div>
            {ended.vid && <FastagReward world={world} vehicleId={ended.vid} />}
            <div className="trip-fb" aria-live="polite">
              {fb === null && (
                <>
                  <p>{t.useful}</p>
                  <div className="chips">
                    <button className="btn small" onClick={() => sendFeedback(true)}>{t.yes}</button>
                    <button className="btn small ghost" onClick={() => setFb("no")}>{t.no}</button>
                  </div>
                </>
              )}
              {fb === "no" && (
                <>
                  <p>{t.whatWrong}</p>
                  <div className="chips">
                    {(Object.keys(t.issues) as ("too_many" | "wrong_place" | "could_not_hear" | "too_late")[]).map((k) => (
                      <button key={k} className="btn small ghost" onClick={() => sendFeedback(false, k)}>{t.issues[k]}</button>
                    ))}
                  </div>
                </>
              )}
              {fb === "sent" && <p>✓ {t.thanks}</p>}
            </div>
          </div>
        )}
        {road && <RouteCheck road={road} lang={lang} t={t} />}
        <TestAlerts lang={lang} />
        <PulsePill />
        <p className="note">{t.mount}</p>
        {server.gps && (
          <div className="chips" role="radiogroup" aria-label="Drive mode">
            <button className={`btn small ${mode === "demo" ? "" : "ghost"}`} aria-pressed={mode === "demo"} onClick={() => setMode("demo")}>🎭 {t.demoBtn}</button>
            <button className={`btn small ${mode === "gps" ? "" : "ghost"}`} aria-pressed={mode === "gps"} onClick={() => setMode("gps")}>📍 {t.gpsBtn}</button>
          </div>
        )}
        {mode === "demo" ? (
          <p className="note" style={{ background: "#f3edff", color: "var(--hold)", padding: 10, borderRadius: 10 }}>🎭 {t.demo}</p>
        ) : (
          <p className="note" style={{ background: "var(--ice)", color: "var(--navy)", padding: 10, borderRadius: 10 }}>📍 {t.gps}</p>
        )}
        <button className="btn" style={{ fontSize: 20, padding: 18 }} onClick={start}>
          {ended ? t.again : t.start} →
        </button>
        {installEvt && (
          <button className="btn ghost small" onClick={async () => { installEvt.prompt(); await installEvt.userChoice.catch(() => null); setInstallEvt(null); }}>
            {t.install}
          </button>
        )}
        {err && <p style={{ color: "var(--stop)" }}>{err}</p>}
        <p className="note">{t.advisory}</p>
      </div>
    );

  // Moving: speak, don't touch (MV Act: hands-free only). Extra buttons are for a co-passenger.
  const moving = (cab?.speedKmh ?? 0) > 10;
  const age = cab?.dataAgeMs != null ? Math.round(cab.dataAgeMs / 60000) : null;
  const state = msg?.state ?? "nodata";
  return (
    <div className={`cab driving ${night ? "night" : ""}`}>
      <PulsePill />
      {audioOnly && (
        <button className="audio-only" onClick={() => setAudioOnly(false)} aria-label="Show the screen">
          <span className={`edge ${state}`} />
          <span>🔋 {L(lang, { hi: "सिर्फ़ आवाज़ · काली स्क्रीन, कम बैटरी · RoadSetu बोलकर बताएगा", en: "Audio only · black screen saves battery · RoadSetu will speak", pa: "ਸਿਰਫ਼ ਆਵਾਜ਼ · ਰੋਡਸੇਤੂ ਬੋਲ ਕੇ ਦੱਸੇਗਾ", bn: "শুধু শব্দ · রোডসেতু বলে জানাবে" })}</span>
          <small>{L(lang, { hi: "स्क्रीन देखने के लिए छुएँ", en: "Tap to show the screen", pa: "ਸਕ੍ਰੀਨ ਦੇਖਣ ਲਈ ਛੂਹੋ", bn: "স্ক্রিন দেখতে ছুঁয়ে দিন" })}</small>
        </button>
      )}
      <div className="cab-bar">
        <span>
          RoadSetu · {KIND_LABEL[cab?.kind ?? kind].icon} {cab && !offRoad ? `km ${cab.km.toFixed(1)} → ${dirName(road?.corridor, cab.dir)}` : ""}
        </span>
        <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button onClick={() => setQuiet(!quiet)} aria-pressed={quiet} data-quiet={quiet || undefined} aria-label={quiet ? "Quiet mode on: only warnings are spoken" : "Quiet mode off"} title={L(lang, { hi: "शांत: सिर्फ़ चेतावनी बोलेगा", en: "Quiet: speak warnings only", pa: "ਸ਼ਾਂਤ: ਸਿਰਫ਼ ਚੇਤਾਵਨੀ", bn: "শান্ত: শুধু সতর্কতা" })} style={{ background: "none", border: 0, fontSize: 18 }}>
            {quiet ? "🔕" : "🔔"}
          </button>
          <button onClick={() => setAudioOnly(true)} aria-label="Audio only, black screen to save battery" style={{ background: "none", border: 0, fontSize: 18 }}>
            🔋
          </button>
          <button onClick={endTrip} style={{ background: "none", border: "1px solid currentColor", borderRadius: 8, padding: "2px 8px", color: "inherit", fontSize: 12, fontWeight: 700 }}>
            {t.end}
          </button>
          <button onClick={() => setNight(!night)} aria-label="Toggle night mode" style={{ background: "none", border: 0, fontSize: 18 }}>
            {night ? "☀️" : "🌙"}
          </button>
        </span>
      </div>
      {(cab?.kind ?? kind) === "school_van" && (
        <div className="kids-banner deva" data-kids>
          🚐 {L(lang, { hi: "बच्चे साथ हैं · 40 से ऊपर कभी नहीं", en: "Children on board · never above 40", pa: "ਬੱਚੇ ਨਾਲ ਹਨ · 40 ਤੋਂ ਉੱਪਰ ਕਦੇ ਨਹੀਂ", bn: "বাচ্চারা সঙ্গে · 40-এর বেশি কখনও নয়" })}
        </div>
      )}
      {gpsNote && !offRoad && (
        <div className="ahead-banner nodata" role="status" style={{ animation: "none", background: "#5b6575" }}>
          📍 <span className="deva">{gpsNote}</span>
        </div>
      )}
      <CabScreen msg={msg} cab={cab} lang={lang} lost={lost} nudging={nudging} offlineNote={offline?.note ?? null} signals={offRoad ? [] : road?.snapshot.signals ?? []} />
      {asking && (
        <div className="ask-vis" role="dialog" aria-label={t.askVis} data-asking="visibility">
          <b className="deva">👁 {t.askVis}</b>
          <div className="ask-vis-opts">
            {[
              [30, "< 50 m"],
              [75, "50–100 m"],
              [150, "100–200 m"],
              [250, "200 m +"],
            ].map(([v, label]) => (
              <button key={label} onClick={() => answerVisibility(v as number)}>{label}</button>
            ))}
          </div>
          <button className="cam-btn deva" onClick={() => setCam(true)}>📷 {t.camera}</button>
          <span className="note deva">{t.askVisHint}</span>
        </div>
      )}
      {cam && <CameraFog lang={lang} kind={kind} onResult={(v) => answerVisibility(v, true)} onClose={() => setCam(false)} onRefused={(flag) => vehicleId && post("/api/voice", { world, vehicleId, intent: "camera_refused", flag, lang }).catch(() => {})} />}
      {reply && (
        <div className="note deva" role="status" style={{ margin: "0 12px 8px", padding: 10, borderRadius: 10, background: night ? "#12203a" : "var(--ice)", color: night ? "#dbe6f7" : "var(--navy)", fontSize: 15 }}>
          🔊 {reply}
        </div>
      )}
      <div className="cab-voice">
        <button className="mic" onClick={() => listen()} aria-pressed={listening}>{listening ? t.listening : t.mic}</button>
        <button onClick={() => intent("ack")}>{t.ack}</button>
        {moving && !showCo ? (
          <button onClick={() => setShowCo(true)} style={{ flexBasis: "100%", fontWeight: 600, fontSize: 13 }}>
            {t.co} ▾
          </button>
        ) : (
          <>
            <button onClick={() => intent("ahead")}>{t.ahead}</button>
            <button onClick={() => intent("report_stop")} disabled={sending} aria-busy={sending}>{sending ? "⏳ …" : t.stop}</button>
            <button onClick={() => intent("help")}>{t.help}</button>
            <button onClick={() => setCam(true)}>📷 {t.camera}</button>
          </>
        )}
      </div>
      <div className="cab-foot">
        <span>
          {lost ? "📵 offline · saved map" : "● online"}
          {sending ? " · ⏳ sending saved reports…" : ""}
          {queue.length > 0 ? ` · 💾 ${queue.length} ${queue.length === 1 ? "report" : "reports"} saved on phone, pending` : ""}
          {synced && Date.now() - synced.at < 15_000 ? ` · ✅ synced ${synced.sent} in ${synced.ms < 1000 ? `${synced.ms} ms` : `${(synced.ms / 1000).toFixed(1)} s`}${synced.dropped ? `, ${synced.dropped} dropped (too old)` : ""}` : ""}
          {age != null && !lost ? ` · ${t.data} ${age < 1 ? "<1" : age} min ${t.old}` : ""}
          {cab?.simulatedFleet ? " · 🎭 simulated fleet" : ""}
        </span>
        <span className="deva">{t.advisory}</span>
      </div>
    </div>
  );
}

/** Pre-trip check: what each carriageway looks like right now, in one line each. */
function RouteCheck({ road, lang, t }: { road: import("../api").WorldState; lang: Lang; t: (typeof T)["hi"] }) {
  const line = (dir: "up" | "down") => {
    const sig = road.snapshot.signals.filter((s) => s.dir === dir);
    const red = sig.filter((s) => s.state === "danger");
    const hold = sig.filter((s) => s.state === "hold");
    const slow = sig.filter((s) => s.state === "slow");
    const span = (xs: typeof sig) => `km ${Math.min(...xs.map((x) => x.kmStart))}–${Math.max(...xs.map((x) => x.kmEnd))}`;
    const parts: string[] = [];
    if (red.length) parts.push(L(lang, { hi: `🔴 खतरा ${span(red)}`, en: `🔴 danger ${span(red)}`, pa: `🔴 ਖ਼ਤਰਾ ${span(red)}`, bn: `🔴 বিপদ ${span(red)}` }));
    if (hold.length) parts.push(L(lang, { hi: `🟣 बहुत कम दृश्यता ${span(hold)}`, en: `🟣 very low visibility ${span(hold)}`, pa: `🟣 ਬਹੁਤ ਘੱਟ ਦਿੱਖ ${span(hold)}`, bn: `🟣 দৃশ্যমানতা খুব কম ${span(hold)}` }));
    if (slow.length) parts.push(L(lang, { hi: `🟡 ${slow.length} km धीमे`, en: `🟡 ${slow.length} km slow`, pa: `🟡 ${slow.length} km ਹੌਲੀ`, bn: `🟡 ${slow.length} km ধীর` }));
    if (!parts.length) parts.push(sig.some((s) => s.state === "clear") ? (L(lang, { hi: "🟢 सामान्य", en: "🟢 normal", pa: "🟢 ਆਮ", bn: "🟢 স্বাভাবিক" })) : L(lang, { hi: "⚪ ताज़ा जानकारी नहीं", en: "⚪ no fresh data", pa: "⚪ ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਨਹੀਂ", bn: "⚪ নতুন তথ্য নেই" }));
    return parts.join(" · ");
  };
  return (
    <div className="card" style={{ padding: 14 }}>
      <b className="deva" style={{ color: "var(--navy)" }}>{t.route}</b>
      <div className="note deva" style={{ marginTop: 6, fontSize: 14, color: "var(--ink)" }}>
        <div>→ {dirName(road.corridor, "up")}: {line("up")}</div>
        <div>← {dirName(road.corridor, "down")}: {line("down")}</div>
      </div>
    </div>
  );
}

function savedCorridor(world: string): Corridor | null {
  try {
    const raw = localStorage.getItem(`roadsetu:corridor:${world}`);
    return raw ? (JSON.parse(raw) as Corridor) : null;
  } catch {
    return null;
  }
}

/**
 * In a dead zone: the live signals are gone, but the road is not. From the last known km and the
 * speed (live from GPS, or the last one known), keep the fixed village, school and bend limits,
 * and keep a danger that was reported before the signal dropped, with its age. Never a stale green.
 */
function offlineView(cab: CabState, corridor: Corridor | null, gpsKmh: number | null, at: number, lang: Lang): { msg: CabMessage | null; note: string } {
  const minutes = Math.max(1, Math.round((Date.now() - at) / 60000));
  const elapsedS = (Date.now() - at) / 1000;
  const r = deadReckon({ km: cab.km, dir: cab.dir, lastKmh: cab.speedKmh, gpsKmh, elapsedS });
  const travelledM = r ? Math.abs(r.km - cab.km) * 1000 : 0;
  const notes: string[] = [L(lang, {
    hi: `ऑफ़लाइन मोड: सहेजा नक्शा और ज़ोन सीमाएँ, आवाज़ चालू · आख़िरी सिंक ${minutes} मिनट पहले`,
    en: `Offline mode: saved road map and zone limits, voice still on · last sync ${minutes} min ago`,
    pa: `ਆਫ਼ਲਾਈਨ ਮੋਡ: ਸੰਭਾਲਿਆ ਨਕਸ਼ਾ ਅਤੇ ਜ਼ੋਨ ਸੀਮਾਵਾਂ, ਆਵਾਜ਼ ਚਾਲੂ · ਆਖ਼ਰੀ ਸਿੰਕ ${minutes} ਮਿੰਟ ਪਹਿਲਾਂ`,
    bn: `অফলাইন মোড: সংরক্ষিত মানচিত্র ও জোন সীমা, শব্দ চালু · শেষ সিঙ্ক ${minutes} মিনিট আগে`,
  })];
  if (r) {
    const pos = `km ${r.km.toFixed(1)} ± ${r.errM >= 1000 ? `${(r.errM / 1000).toFixed(1)} km` : `${Math.round(r.errM / 50) * 50} m`}`;
    notes.push(r.unsure ? (L(lang, { hi: `जगह पक्की नहीं (${pos}) · बोर्ड देखकर चलें`, en: `Position uncertain (${pos}) · go by the road signs`, pa: `ਥਾਂ ਪੱਕੀ ਨਹੀਂ (${pos}) · ਬੋਰਡ ਦੇਖ ਕੇ ਚੱਲੋ`, bn: `অবস্থান নিশ্চিত নয় (${pos}) · বোর্ড দেখে চালান` })) : L(lang, { hi: `अनुमान: ${pos}`, en: `Estimated ${pos}`, pa: `ਅੰਦਾਜ਼ਾ: ${pos}`, bn: `আনুমানিক: ${pos}` }));
  }
  if (cab.ahead && cab.ahead.distanceM - travelledM > 0)
    notes.push(L(lang, { hi: `पिछली ख़बर: लगभग ${Math.round((cab.ahead.distanceM - travelledM) / 100) / 10} km आगे खतरा`, en: `Last known: danger about ${Math.round((cab.ahead.distanceM - travelledM) / 100) / 10} km ahead`, pa: `ਪਿਛਲੀ ਖ਼ਬਰ: ਲਗਭਗ ${Math.round((cab.ahead.distanceM - travelledM) / 100) / 10} km ਅੱਗੇ ਖ਼ਤਰਾ`, bn: `শেষ খবর: প্রায় ${Math.round((cab.ahead.distanceM - travelledM) / 100) / 10} km সামনে বিপদ` }));
  const note = notes.join(" · ");
  const was = cab.message;
  // A red or hold from before the dropout stays until we know better.
  if (was.state === "danger" || was.state === "hold") return { msg: { ...was, line: `${was.line} · ${L(lang, { hi: "पिछली ख़बर", en: "last known", pa: "ਪਿਛਲੀ ਖ਼ਬਰ", bn: "শেষ খবর" })}`, spoken: "" }, note };
  if (!r || !corridor) return { msg: null, note };
  // Any zone inside the error window counts, so the warning comes early, never late.
  const z = zoneInWindow(corridor, r, cab.dir, cab.kind, Date.now());
  if (!z) return { msg: null, note };
  const m = zoneMessage(z.zone, z.kmh, z.distanceM, lang, Date.now());
  const line = r.unsure ? `${z.zone.name} · ${L(lang, { hi: "आसपास हो सकता है", en: "may be near", pa: "ਨੇੜੇ ਹੋ ਸਕਦਾ ਹੈ", bn: "কাছাকাছি হতে পারে" })}` : m.line;
  return { msg: { ...m, line: `${line} · ${L(lang, { hi: "सहेजा नक्शा", en: "saved map", pa: "ਸੰਭਾਲਿਆ ਨਕਸ਼ਾ", bn: "সংরক্ষিত মানচিত্র" })}` }, note };
}

const PATTERN_LABEL: Record<AlertPulse["kind"], Record<Lang, string>> = {
  danger: { hi: "तीन लंबे झटके · खतरा / रुकें", en: "three long pulses · danger / hold", pa: "ਤਿੰਨ ਲੰਬੇ ਝਟਕੇ · ਖ਼ਤਰਾ / ਰੁਕੋ", bn: "তিনটি লম্বা কম্পন · বিপদ / থামুন" },
  caution: { hi: "दो छोटे झटके · धीरे करें", en: "two short pulses · slow down", pa: "ਦੋ ਛੋਟੇ ਝਟਕੇ · ਹੌਲੀ ਕਰੋ", bn: "দুটি ছোট কম্পন · ধীরে চালান" },
  info: { hi: "एक हल्का झटका · जानकारी", en: "one tap · information", pa: "ਇੱਕ ਹਲਕਾ ਝਟਕਾ · ਜਾਣਕਾਰੀ", bn: "একটি হালকা কম্পন · তথ্য" },
};

/**
 * What the phone just said and how it buzzed, drawn for a few seconds: a judge on a muted laptop,
 * or a rider whose phone has no vibration motor, still sees each alert fire.
 */
function PulsePill() {
  const [p, setP] = useState<AlertPulse | null>(null);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      setP((e as CustomEvent<AlertPulse>).detail);
      clearTimeout(id);
      id = setTimeout(() => setP(null), 4500);
    };
    window.addEventListener("roadsetu:alert", on);
    return () => { window.removeEventListener("roadsetu:alert", on); clearTimeout(id); };
  }, []);
  if (!p) return null;
  const marks = HAPTIC[p.kind].filter((_, i) => i % 2 === 0);
  return (
    <div className={`pulse-pill ${p.kind}`} role="status" aria-live="polite" data-pulse={p.kind} key={p.at}>
      <span className="wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <span className="buzz" aria-label={`vibration ${p.kind}`}>{marks.map((ms, i) => <b key={i} style={{ width: Math.max(6, ms / 12) }} />)}</span>
      <span className="pt deva">{p.text}</span>
    </div>
  );
}

/** Feel (or see) the three alert patterns before driving: the two-wheeler rider learns them once. */
function TestAlerts({ lang }: { lang: Lang }) {
  const run = () => {
    const seq: [AlertPulse["kind"], number][] = [["danger", 0], ["caution", 2600], ["info", 4800]];
    seq.forEach(([k, at]) => setTimeout(() => { earcon(k); buzz(k); pulse(k, PATTERN_LABEL[k][lang]); }, at));
  };
  return (
    <div className="card test-alerts" style={{ padding: 12 }}>
      <b className="deva" style={{ color: "var(--navy)" }}>📳 {L(lang, { hi: "चेतावनी के पैटर्न जाँचें", en: "Test the alert patterns", pa: "ਚੇਤਾਵਨੀ ਦੇ ਪੈਟਰਨ ਜਾਂਚੋ", bn: "সতর্কতার ধরন পরীক্ষা করুন" })}</b>
      <p className="note deva" style={{ margin: "4px 0 8px" }}>
        {L(lang, { hi: "दोपहिया: फ़ोन जेब में, आवाज़ हेलमेट में न सुनें तो कंपन से जानें।", en: "Two-wheeler: phone in the pocket; if the helmet blocks the voice, the buzz tells you.", pa: "ਦੋ-ਪਹੀਆ: ਫ਼ੋਨ ਜੇਬ ਵਿੱਚ; ਹੈਲਮੇਟ ਵਿੱਚ ਆਵਾਜ਼ ਨਾ ਸੁਣੇ ਤਾਂ ਕੰਬਣੀ ਦੱਸੇਗੀ।", bn: "দু-চাকা: ফোন পকেটে; হেলমেটে শব্দ না শুনলে কম্পন জানাবে।" })}
      </p>
      <ul className="pattern-list deva">
        {(["danger", "caution", "info"] as const).map((k) => <li key={k}><span className={`pat ${k}`}>{HAPTIC[k].filter((_, i) => i % 2 === 0).map((ms, i) => <b key={i} style={{ width: Math.max(6, ms / 12) }} />)}</span> {PATTERN_LABEL[k][lang]}</li>)}
      </ul>
      <button className="btn small ghost" onClick={run}>▶ {L(lang, { hi: "चलाकर देखें", en: "Play all three", pa: "ਚਲਾ ਕੇ ਦੇਖੋ", bn: "চালিয়ে দেখুন" })}</button>
    </div>
  );
}

/** Safe-driving cashback to the vehicle's FASTag, from the server's own record of this trip (sandbox: no money moves). */
function FastagReward({ world, vehicleId }: { world: string; vehicleId: string }) {
  const [r, setR] = useState<any>(null);
  const [vrn, setVrn] = useState("UP12AT4471");
  const [out, setOut] = useState<any>(null);
  const [board, setBoard] = useState<any>(null);
  useEffect(() => {
    get(`/api/rewards/trip?world=${world}&vehicleId=${vehicleId}`).then(setR).catch(() => {});
  }, [vehicleId]);
  if (!r) return null;
  const claim = async () => {
    const res = await fetch("/api/rewards/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ world, vehicleId, vrn }) });
    const o = await res.json();
    setOut(o);
    if (o.ok) get(`/api/rewards/leaderboard?vrn=${encodeURIComponent(o.vrn)}`).then(setBoard).catch(() => {});
  };
  return (
    <div className="fastag" data-fastag={r.eligible ? "eligible" : "no"}>
      <b>🏷️ FASTag safe-driving reward</b>
      <div className="note" style={{ margin: "4px 0" }}>
        Server record: {r.km} km, {r.withinPct ?? "—"}% of the time within the advised speed.{" "}
        {r.eligible ? <b style={{ color: "#15803d" }}>Earned ₹{r.rupees}</b> : <span>{r.why}.</span>} Rule: ₹{r.rule.perKm}/km, up to ₹{r.rule.cap}, if ≥ {r.rule.minPct}% within over ≥ {r.rule.minKm} km.
      </div>
      {r.eligible && !out?.ok && (
        <div className="chips">
          <input value={vrn} onChange={(e) => setVrn(e.target.value)} aria-label="Vehicle number" style={{ padding: 8, borderRadius: 8, border: "1px solid var(--line)", width: 140 }} />
          <button className="btn small" onClick={claim} data-act="claim">Credit to FASTag</button>
        </div>
      )}
      {out && (out.ok
        ? <div className="note" style={{ margin: "4px 0 0" }} data-claimed>✓ ₹{out.credited} credited to FASTag of <b>{out.vrn}</b> · txn <code>{out.txn}</code> · balance ₹{out.balance} <i>(sandbox)</i></div>
        : <div className="note" style={{ color: "#b42318", margin: "4px 0 0" }}>{out.error}</div>)}
      {board && (
        <div className="note" style={{ margin: "6px 0 0" }} data-leaderboard>
          🏆 <b>Safe-driving leaderboard:</b> you are <b>#{board.yourRank}</b> of {board.total}.{" "}
          {board.rows.slice(0, 3).map((x: any) => `#${x.rank} ${x.who} · ${x.km} km · ${x.withinPct}%`).join("  ·  ")} <i>(fleets can run this as a weekly challenge)</i>
        </div>
      )}
    </div>
  );
}

/** Reports a driver can make offline; questions ("what is ahead?") need the server and are not queued. */
const QUEUEABLE = new Set(["report_stop", "visibility", "road_defect", "confirm_crash"]);
type Queued = { id: string; intent: string; extra: Record<string, unknown>; km: number; at: number; sum: string };
/** A short checksum over the report, checked before sending: a changed or half-written entry is never sent. */
function sumOf(q: Omit<Queued, "sum">): string {
  const t = JSON.stringify([q.id, q.intent, q.extra, q.km, q.at]);
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}
function sealQueued(q: Omit<Queued, "sum">): Queued { return { ...q, sum: sumOf(q) }; }
function checkQueued(q: Queued): boolean { return q && typeof q.id === "string" && q.sum === sumOf(q); }
function loadQueue(world: string): Queued[] {
  try { const v = JSON.parse(localStorage.getItem(`roadsetu:queue:${world}`) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveQueue(world: string, q: Queued[]) {
  try { localStorage.setItem(`roadsetu:queue:${world}`, JSON.stringify(q)); } catch { /* storage full or blocked */ }
}
