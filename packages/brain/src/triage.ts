/**
 * Natural-language triage for what a driver says or a roadside post texts, in Hindi, Hinglish,
 * English, Punjabi or Bengali: one structured intent, the visibility in metres if any, and how sure.
 *
 * These are the rules: pure, no network, well under a millisecond. The server may ask the language
 * model to settle a message the rules find ambiguous, but the model's label is used only when these
 * same cue words back it (apps/server/src/agents.ts, triage()). A wrong "vehicle stopped" warns every
 * driver behind, so nothing here guesses.
 */
import { visibilityFromWords } from "./pirep.js";

export const TRIAGE_INTENTS = ["STOPPED_VEHICLE_AND_FOG", "STOPPED_VEHICLE", "CRASH", "FOG", "CLEAR", "HELP", "UNKNOWN"] as const;
export type TriageIntent = (typeof TRIAGE_INTENTS)[number];

export interface Triage {
  intent: TriageIntent;
  /** Visibility in metres the words give, or null. */
  visibilityEst: number | null;
  /** 0–1. 0.99 for a fixed SMS code, about 0.9 for clear cue words, lower when cues conflict. */
  confidence: number;
  /** "code": a fixed SMS code; "rules": cue words; "model": the language model, backed by cue words. */
  by: "code" | "rules" | "model";
}

/** Cue words, by family. Exported so the server can check a model's label against the message. */
export const TRIAGE_CUES = {
  stopped: /ruk[ia]?\b|ruki|ruka|khad[aie]|khari|kharab|band\s*(gaadi|pad)|breakdown|broke|stopped|stuck|fas[aei]|phans|puncture|रुक|खड़ी|खड़ा|खराब|बंद\s*पड़|फंस|ਰੁਕੀ|ਖੜ੍ਹੀ|ਖ਼ਰਾਬ|থেমে|খারাপ|দাঁড়িয়ে/i,
  crash: /accident|crash|takkar|takra|collision|hadsa|durghatna|ulat|palat|टक्कर|हादसा|दुर्घटना|एक्सीडेंट|पलट|ਹਾਦਸਾ|ਟੱਕਰ|দুর্ঘটনা|ধাক্কা/i,
  fog: /dhund|dhundh|fog|mist|haze|visib|dikh|nazar|धुंध|दिख|नज़र|ਧੁੰਦ|ਦਿਸ|কুয়াশা|দেখা/i,
  help: /madad|help|bachao|emergency|ambulance|ghayal|chot|injur|sos|मदद|बचाओ|घायल|चोट|ਮਦਦ|সাহায্য/i,
} as const;

/** A fixed SMS code: "DHUND 50", "FOG 100", "GAADI RUKI", "STOPPED". */
const CODE_FOG = /^\s*(dhund|dhundh|fog|धुंध|ਧੁੰਦ|কুয়াশা)\s*[:\-]?\s*([0-9০-৯੦-੯०-९]{1,4})\s*(m|meter|metre)?\s*$/i;
const CODE_STOP = /^\s*(gaadi\s*ruki|gadi\s*ruki|stopped|गाड़ी\s*रुकी)\s*$/i;

export function triageRules(text: string): Triage {
  const t = text.slice(0, 300).trim();
  if (!t) return { intent: "UNKNOWN", visibilityEst: null, confidence: 0, by: "rules" };
  if (CODE_STOP.test(t)) return { intent: "STOPPED_VEHICLE", visibilityEst: null, confidence: 0.99, by: "code" };
  if (CODE_FOG.test(t)) {
    const v = visibilityFromWords(t);
    if (v != null) return { intent: "FOG", visibilityEst: v, confidence: 0.99, by: "code" };
  }
  const stopped = TRIAGE_CUES.stopped.test(t);
  const crash = TRIAGE_CUES.crash.test(t);
  const help = TRIAGE_CUES.help.test(t);
  const fogWord = TRIAGE_CUES.fog.test(t);
  const v = visibilityFromWords(t);
  // A visibility counts when the words are about seeing (or a bare number in a fog message).
  const vis = v != null && (fogWord || /\b(m|meter|metre)\b|मीटर|saaf|साफ|clear|ਸਾਫ|পরিষ্কার/i.test(t)) ? v : null;
  const lowVis = vis != null && vis < 200;

  if ((stopped || crash) && (lowVis || (fogWord && vis == null && /nahi|nahin|नहीं|kam|low|not/.test(t))))
    return { intent: "STOPPED_VEHICLE_AND_FOG", visibilityEst: vis, confidence: vis != null ? 0.92 : 0.8, by: "rules" };
  if (crash) return { intent: "CRASH", visibilityEst: vis, confidence: help ? 0.85 : 0.9, by: "rules" };
  if (stopped) return { intent: "STOPPED_VEHICLE", visibilityEst: vis, confidence: 0.88, by: "rules" };
  if (vis != null) return vis >= 300 ? { intent: "CLEAR", visibilityEst: vis, confidence: 0.85, by: "rules" } : { intent: "FOG", visibilityEst: vis, confidence: 0.9, by: "rules" };
  if (help) return { intent: "HELP", visibilityEst: null, confidence: 0.85, by: "rules" };
  // A fog word without a distance: fog is there, how thick is not known. Low confidence, asks for a number.
  if (fogWord && /dhund|fog|धुंध|ਧੁੰਦ|কুয়াশা/i.test(t)) return { intent: "FOG", visibilityEst: null, confidence: 0.6, by: "rules" };
  return { intent: "UNKNOWN", visibilityEst: null, confidence: 0, by: "rules" };
}

/** Which readings a triage result stands for: a stopped vehicle, a visibility, both, or none. */
export function triageReadings(t: Triage): { stopped: boolean; visM: number | null } {
  const stopped = t.intent === "STOPPED_VEHICLE_AND_FOG" || t.intent === "STOPPED_VEHICLE" || t.intent === "CRASH";
  const visM = t.intent === "STOPPED_VEHICLE_AND_FOG" || t.intent === "FOG" || t.intent === "CLEAR" ? t.visibilityEst : null;
  return { stopped, visM };
}
