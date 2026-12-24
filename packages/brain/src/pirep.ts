/**
 * Drivers as visibility sensors, as pilots give weather reports ("pilot reports") to air traffic
 * control. A phone cannot measure fog, but its driver can say in one word how far they can see.
 * Two drivers who agree count as one medium-trust visibility reading (as for stops); one driver
 * who cannot see is enough for a cautious, unconfirmed yellow; one driver saying it is clear is
 * never enough for green.
 */

/** Ask a driver at most once per this many km travelled... */
export const ASK_EVERY_KM = 5;
/** ...and at most once per this long. */
export const ASK_MIN_GAP_MS = 5 * 60_000;
/** The question stays open this long for an answer. */
export const ASK_OPEN_MS = 30_000;
/** One driver's visibility counts at most once per this long. */
export const VIS_REPORT_GAP_MS = 2 * 60_000;

const WORDS: [RegExp, number][] = [
  // Longer phrases first, so "do sau" is not read as "sau". Punjabi (ਗੁਰਮੁਖੀ) and Bengali (বাংলা) too.
  [/ਢਾਈ\s*ਸੌ|আড়াইশো|আড়াই\s*শো/, 250],
  [/ਡੇਢ\s*ਸੌ|দেড়শো|দেড়\s*শো/, 150],
  [/ਤਿੰਨ\s*ਸੌ|তিনশো|তিন\s*শো/, 300],
  [/ਦੋ\s*ਸੌ|দুশো|দুই\s*শো|দু\s*শো/, 200],
  [/ਸੌ|একশো|একশ|এক\s*শো/, 100],
  [/ਨੱਬੇ|নব্বই/, 90],
  [/ਅੱਸੀ|আশি/, 80],
  [/ਸੱਤਰ|সত্তর/, 70],
  [/ਸੱਠ|ষাট/, 60],
  [/ਪੰਜਾਹ|পঞ্চাশ/, 50],
  [/ਚਾਲੀ|চল্লিশ/, 40],
  [/ਤੀਹ|ত্রিশ|তিরিশ/, 30],
  [/ਵੀਹ|কুড়ি|বিশ/, 20],
  [/(dhai|ढाई)\s*(sau|सौ)|250/, 250],
  [/(dedh|डेढ़|डेढ)\s*(sau|सौ)|150/, 150],
  [/(teen|तीन)\s*(sau|सौ)|300|three hundred/, 300],
  [/(do|दो)\s*(sau|सौ)|200|two hundred/, 200],
  [/\bsau\b|सौ|100|hundred/, 100],
  [/nabbe|नब्बे|\b90\b|ninety/, 90],
  [/assi|अस्सी|\b80\b|eighty/, 80],
  [/sattar|सत्तर|\b70\b|seventy/, 70],
  [/saath|साठ|\b60\b|sixty/, 60],
  [/pachaas|pachas|पचास|\b50\b|fifty/, 50],
  [/chaalis|chalis|चालीस|\b40\b|forty/, 40],
  [/\btees\b|तीस|\b30\b|thirty/, 30],
  [/\bbees\b|बीस|\b20\b|twenty/, 20],
  [/\bdas\b|दस|\b10\b|\bten\b/, 10],
];

/** The visibility in metres in a driver's short answer ("sau", "दो सौ मीटर", "kuch nahi dikh raha"), or null. */
export function visibilityFromWords(text: string): number | null {
  // Speech recognition may write digits in the script of the language: ৫০, ੫੦, ५०.
  const t = text
    .toLowerCase()
    .replace(/[.,!?।]/g, " ")
    .replace(/[০-৯੦-੯०-९]/g, (c) => String(nativeDigit(c)));
  // A number the driver says wins over "kuch nahi dikh raha": "kuch nahi dikh raha, bas chalis meter" is 40 m.
  for (const [re, m] of WORDS) if (re.test(t)) return m;
  const n = t.match(/\b(\d{1,4})\s*(m|meter|metre|मीटर)?\b/);
  if (n) {
    const v = Number(n[1]);
    if (v >= 5 && v <= 2000) return v;
  }
  if (NOTHING.test(t)) return 20;
  // "Saaf dikh raha" is clear; "saaf nahi dikh raha" (not clearly) is not.
  if (CLEAR.test(t) && !/nahi|nahin|नहीं|not|n't|ਨਹੀਂ|না/.test(t)) return 300;
  return null;
}
/** ৫ → 5, ੫ → 5, ५ → 5. */
function nativeDigit(c: string): number {
  const n = c.codePointAt(0)!;
  for (const zero of [0x09e6, 0x0a66, 0x0966]) if (n >= zero && n <= zero + 9) return n - zero;
  return 0;
}
// "kuch nahi dikh raha", and the Hinglish order "kuch dikh nahi raha" / "aage dikh hi nahi raha".
const NOTHING = /(kuch|कुछ)\s*(bhi\s*)?(nahi|nahin|नहीं)|(dikh|दिख|nazar|नज़र)\S*\s*(hi\s*)?(nahi|nahin|नहीं)|nothing|zero|शून्य|ਕੁਝ\s*(ਵੀ\s*)?ਨਹੀਂ|কিছু(ই)?\s*দেখা\s*যাচ্ছে\s*না|কিছুই\s*না/;
const CLEAR = /(saaf|साफ़|साफ)|clear|bahut door|बहुत दूर|sab dikh|ਸਾਫ਼|ਸਾਫ|ਬਹੁਤ ਦੂਰ|পরিষ্কার|অনেক দূর/;

/** True when a driver's words are a visibility report (a number of metres, or "can/can't see"). */
export function isVisibilityReport(text: string): boolean {
  const t = text.toLowerCase();
  return visibilityFromWords(t) != null && /dikh|दिख|meter|metre|मीटर|\bm\b|visib|see|nazar|नज़र|ਦਿਸ|ਦਿੱਖ|ਮੀਟਰ|দেখা|দেখতে|মিটার|দৃশ্যমান/.test(t);
}

/**
 * Should the cab ask this driver how far they can see? Only in fog watch, only on a block with no
 * fresh visibility (grey), only while moving, and rarely: once per ASK_EVERY_KM and ASK_MIN_GAP_MS,
 * and never soon after the driver last answered.
 */
export function askVisibilityDue(o: {
  fogWatch: boolean;
  blockState: string | null;
  speedKmh: number;
  km: number;
  now: number;
  lastAsk: { km: number; at: number } | null;
  lastAnswerAt: number | null;
}): boolean {
  if (!o.fogWatch || o.speedKmh < 5) return false;
  if (o.blockState != null && o.blockState !== "nodata") return false;
  if (o.lastAnswerAt != null && o.now - o.lastAnswerAt < 2 * ASK_MIN_GAP_MS) return false;
  if (!o.lastAsk) return true;
  return o.now - o.lastAsk.at >= ASK_MIN_GAP_MS && Math.abs(o.km - o.lastAsk.km) >= ASK_EVERY_KM;
}

export type SmsReport = { kind: "visibility"; visM: number } | { kind: "stopped" };

/**
 * A report texted from a basic phone by a registered roadside post: "DHUND 50", "FOG 100",
 * "SAAF HAI" → visibility; "GAADI RUKI", "ACCIDENT", "TRUCK KHADA" → stopped. Words in
 * Hindi, Hinglish, English, Punjabi or Bengali, digits in any script. Anything else: null, and the
 * sender gets the help text back.
 */
export function parseSmsReport(text: string): SmsReport | null {
  const t = text.toLowerCase().trim();
  if (!t) return null;
  if (/accident|takkar|टक्कर|दुर्घटना|ruki|ruka|रुकी|रुका|khadi|khada|खड़ी|खड़ा|band gaadi|breakdown|stopped|ਰੁਕੀ|ਹਾਦਸਾ|থেমে|দুর্ঘটনা/.test(t)) return { kind: "stopped" };
  const v = visibilityFromWords(t);
  if (v != null) return { kind: "visibility", visM: v };
  if (/^(dhund|dhundh|धुंध|fog|ਧੁੰਦ|কুয়াশা)\b/.test(t)) {
    const n = Number((t.match(/\d+/) ?? [])[0]);
    if (n >= 5 && n <= 2000) return { kind: "visibility", visM: n };
  }
  return null;
}

/** The reply a post gets when its text was not understood. */
export const SMS_HELP = "RoadSetu: bhejein DHUND 50 (kitne meter dikh raha hai) ya GAADI RUKI. Send FOG 50 or STOPPED.";
