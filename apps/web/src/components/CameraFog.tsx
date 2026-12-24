import { useEffect, useRef, useState } from "react";
import { estimateVisibility, L, physicsMaxKmh, SIGHT_FACTOR, syntheticFogFrame, type Lang, type VehicleKind, type VisibilityEstimate } from "@roadsetu/brain";

const W = 160, H = 120;

/**
 * The phone camera as a fog sensor. Computer vision on the phone (dark-channel haze + flat-road
 * distance, see packages/brain/src/visibility.ts): no upload, no network, no extra hardware.
 * Five frames over about three seconds; the median of the confident ones is sent as one
 * medium-trust report, which a second sender must confirm.
 */
export function CameraFog({ lang, kind, onResult, onClose, onRefused }: { lang: Lang; kind: string; onResult: (visM: number) => void; onClose: () => void; onRefused?: (flag: "night" | "glare") => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<string>(L(lang, { hi: "कैमरा खुल रहा है…", en: "Opening the camera…", pa: "ਕੈਮਰਾ ਖੁੱਲ੍ਹ ਰਿਹਾ ਹੈ…", bn: "ক্যামেরা খুলছে…" }));
  const [est, setEst] = useState<VisibilityEstimate | null>(null);
  const [noCam, setNoCam] = useState(false);
  const [photo, setPhoto] = useState(false);
  // Truck and bus cabs sit higher: the distance of each image row depends on it.
  const camH = kind === "truck" || kind === "bus" ? 2.2 : kind === "two_wheeler" ? 1.1 : 1.3;

  useEffect(() => {
    let s: MediaStream | null = null;
    (async () => {
      try {
        s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 640 } }, audio: false });
        setStream(s);
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play();
        }
        setStatus(L(lang, { hi: "फ़ोन सीधा रखें, लाइन क्षितिज पर", en: "Hold the phone level, the line on the horizon", pa: "ਫ਼ੋਨ ਸਿੱਧਾ ਰੱਖੋ, ਲਾਈਨ ਦਿਸਹੱਦੇ 'ਤੇ", bn: "ফোন সোজা রাখুন, রেখাটি দিগন্তে" }));
      } catch {
        setNoCam(true);
        setStatus(L(lang, { hi: "कैमरा नहीं मिला", en: "No camera available", pa: "ਕੈਮਰਾ ਨਹੀਂ ਮਿਲਿਆ", bn: "ক্যামেরা পাওয়া যায়নি" }));
      }
    })();
    return () => s?.getTracks().forEach((t) => t.stop());
  }, [lang]);

  function finish(list: VisibilityEstimate[]) {
    // Night or glare in most frames: say so plainly, never a number.
    const flagged = list.filter((e) => e.flag);
    if (flagged.length >= Math.min(3, list.length)) {
      setEst(flagged[0]);
      onRefused?.(flagged[0].flag!);
      setStatus(L(lang, { hi: "कैमरा अभी भरोसेमंद नहीं", en: "Camera not reliable right now", pa: "ਕੈਮਰਾ ਹੁਣ ਭਰੋਸੇਯੋਗ ਨਹੀਂ", bn: "ক্যামেরা এখন নির্ভরযোগ্য নয়" }));
      return;
    }
    const good = list.filter((e) => e.visM != null && e.confidence >= 0.5).map((e) => e.visM!).sort((a, b) => a - b);
    if (good.length < Math.min(3, list.length)) {
      setEst(list.find((e) => e.note) ?? list[0]);
      setStatus(L(lang, { hi: "साफ़ नहीं पढ़ पाया: बोलकर बताएँ", en: "Could not read it clearly: answer by voice", pa: "ਸਾਫ਼ ਨਹੀਂ ਪੜ੍ਹ ਸਕਿਆ: ਬੋਲ ਕੇ ਦੱਸੋ", bn: "পরিষ্কার পড়া গেল না: বলে জানান" }));
      return;
    }
    const visM = good[Math.floor(good.length / 2)];
    // Keep the median frame's own optics (β, confidence) for the readout.
    setEst(list.find((e) => e.visM === visM && e.confidence >= 0.5)!);
    setStatus(L(lang, { hi: `कैमरा: लगभग ${visM} m दिख रहा है`, en: `Camera: about ${visM} m visibility`, pa: `ਕੈਮਰਾ: ਲਗਭਗ ${visM} m ਦਿਸ ਰਿਹਾ ਹੈ`, bn: `ক্যামেরা: প্রায় ${visM} m দেখা যাচ্ছে` }));
  }

  async function measure() {
    const v = video.current, c = canvas.current;
    if (!v || !c) return;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    const list: VisibilityEstimate[] = [];
    setStatus(L(lang, { hi: "नाप रहा है…", en: "Measuring…", pa: "ਮਾਪ ਰਿਹਾ ਹੈ…", bn: "মাপা হচ্ছে…" }));
    for (let i = 0; i < 5; i++) {
      ctx.drawImage(v, 0, 0, W, H);
      list.push(estimateVisibility(ctx.getImageData(0, 0, W, H).data, W, H, { cameraHeightM: camH }));
      await new Promise((r) => setTimeout(r, 600));
    }
    finish(list);
  }

  /** For a laptop with no rear camera: a generated foggy road of known visibility, clearly labelled. */
  function sample(vis: number) {
    const c = canvas.current;
    if (!c) return;
    const frame = syntheticFogFrame(W, H, vis, { cameraHeightM: camH });
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(frame), W, H), 0, 0);
    const list = [0, 1, 2, 3, 4].map((k) => estimateVisibility(syntheticFogFrame(W, H, vis, { cameraHeightM: camH, seed: 7 + k }), W, H, { cameraHeightM: camH }));
    finish(list);
  }

  /**
   * A real photo, taken now or chosen from the gallery: drawn onto the same canvas and read by the same
   * estimator as the live camera. One frame, so one reading; it still never leaves the phone.
   */
  async function readPhoto(file: File) {
    const c = canvas.current;
    if (!c) return;
    const bmp = await createImageBitmap(file);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    // Fill the frame, keeping the middle: the horizon line is the image's middle row.
    const scale = Math.max(W / bmp.width, H / bmp.height);
    const dw = bmp.width * scale, dh = bmp.height * scale;
    ctx.drawImage(bmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
    setPhoto(true);
    finish([estimateVisibility(ctx.getImageData(0, 0, W, H).data, W, H, { cameraHeightM: camH })]);
  }

  /** A dark road with oncoming headlights: shows that the camera refuses glare instead of guessing. */
  function sampleNight() {
    const c = canvas.current;
    if (!c) return;
    const f = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) f.set([28, 30, 38, 255], i * 4);
    for (const [cx, cy] of [[70, 64], [88, 64]]) for (let y = cy - 4; y < cy + 4; y++) for (let x = cx - 6; x < cx + 6; x++) f.set([255, 255, 245, 255], (y * W + x) * 4);
    c.getContext("2d")!.putImageData(new ImageData(f, W, H), 0, 0);
    finish([0, 1, 2, 3, 4].map(() => estimateVisibility(f, W, H, { cameraHeightM: camH })));
  }

  return (
    <div className="cam-fog" role="dialog" aria-label={L(lang, { hi: "कैमरे से दृश्यता", en: "Visibility from the camera", pa: "ਕੈਮਰੇ ਨਾਲ ਦਿੱਖ", bn: "ক্যামেরা দিয়ে দৃশ্যমানতা" })}>
      <div className="cam-view">
        <video ref={video} playsInline muted style={{ display: stream && !photo ? "block" : "none" }} />
        <canvas ref={canvas} width={W} height={H} style={{ display: stream && !photo ? "none" : "block" }} />
        <span className="cam-horizon" aria-hidden="true" />
      </div>
      <b className="deva">{status}</b>
      {!est && (
        <span className="cam-guide deva">
          {L(lang, {
            hi: "फ़ोन सीधा रखें, सामने की सड़क की ओर · नतीजा मध्यम भरोसे का गिना जाएगा, जब तक कोई और पुष्टि न करे",
            en: "Hold the phone level, pointed at the road ahead · counts as medium trust until someone else confirms",
            pa: "ਫ਼ੋਨ ਸਿੱਧਾ ਰੱਖੋ, ਸਾਹਮਣੇ ਦੀ ਸੜਕ ਵੱਲ · ਨਤੀਜਾ ਦਰਮਿਆਨੇ ਭਰੋਸੇ ਦਾ, ਜਦੋਂ ਤੱਕ ਕੋਈ ਹੋਰ ਪੁਸ਼ਟੀ ਨਾ ਕਰੇ",
            bn: "ফোন সোজা রাখুন, সামনের রাস্তার দিকে · অন্য কেউ নিশ্চিত না করা পর্যন্ত মাঝারি ভরসা",
          })}
        </span>
      )}
      {est?.flag && (
        <div className="cam-warn deva" role="alert" data-flag={est.flag}>
          ⚠ {L(lang, {
            hi: est.flag === "glare" ? "रात/चकाचौंध: कैमरे की दृश्यता भरोसेमंद नहीं। बोलकर बताएँ; रात की गति का नियम लागू है।" : "बहुत अँधेरा: कैमरा दिन में ही धुंध नापता है। बोलकर बताएँ; रात की गति का नियम लागू है।",
            en: est.flag === "glare" ? "Night / glare detected: camera visibility unreliable. Answer by voice; the night speed rule applies." : "Too dark: the camera measures fog only in daylight. Answer by voice; the night speed rule applies.",
            pa: est.flag === "glare" ? "ਰਾਤ/ਚਮਕ: ਕੈਮਰੇ ਦੀ ਦਿੱਖ ਭਰੋਸੇਯੋਗ ਨਹੀਂ। ਬੋਲ ਕੇ ਦੱਸੋ; ਰਾਤ ਦਾ ਸਪੀਡ ਨਿਯਮ ਲਾਗੂ ਹੈ।" : "ਬਹੁਤ ਹਨੇਰਾ: ਕੈਮਰਾ ਦਿਨ ਵਿੱਚ ਹੀ ਧੁੰਦ ਮਾਪਦਾ ਹੈ। ਬੋਲ ਕੇ ਦੱਸੋ; ਰਾਤ ਦਾ ਸਪੀਡ ਨਿਯਮ ਲਾਗੂ ਹੈ।",
            bn: est.flag === "glare" ? "রাত/ঝলক: ক্যামেরার দৃশ্যমানতা নির্ভরযোগ্য নয়। বলে জানান; রাতের গতির নিয়ম প্রযোজ্য।" : "খুব অন্ধকার: ক্যামেরা শুধু দিনে কুয়াশা মাপে। বলে জানান; রাতের গতির নিয়ম প্রযোজ্য।",
          })}
        </div>
      )}
      {est?.flag && (
        <span className="optics" data-glare={est.optics.glareRejected || undefined}>
          {est.optics.glareRejected ? "Glare rejected" : "Night: refused"} · β {L(lang, { hi: "नहीं निकाला", en: "not computed", pa: "ਨਹੀਂ ਕੱਢਿਆ", bn: "গণনা হয়নি" })} · {L(lang, { hi: "भरोसा", en: "confidence", pa: "ਭਰੋਸਾ", bn: "আস্থা" })} 0%
        </span>
      )}
      {est?.visM != null && (
        <div className="cam-result" data-vis={est.visM}>
          <span><b>{est.visM} m</b> {L(lang, { hi: "दृश्यता (Koschmieder: 3/β)", en: "visibility (Koschmieder: 3/β)", pa: "ਦਿੱਖ (Koschmieder: 3/β)", bn: "দৃশ্যমানতা (Koschmieder: 3/β)" })}</span>
          <span className="optics" data-beta={est.optics.atmosphericExtinctionBeta ?? undefined}>
            β = {est.optics.atmosphericExtinctionBeta?.toFixed(4) ?? "–"} /m · {L(lang, { hi: "भरोसा", en: "confidence", pa: "ਭਰੋਸਾ", bn: "আস্থা" })} {Math.round(est.optics.confidenceScore * 100)}%
          </span>
          <span>→ <b>≤ {Math.floor(physicsMaxKmh(est.visM * SIGHT_FACTOR, kind as VehicleKind) / 5) * 5} km/h</b> {L(lang, { hi: "पर इतने में रुक सकते हैं", en: "stops within it", pa: "'ਤੇ ਇੰਨੇ ਵਿੱਚ ਰੁਕ ਸਕਦੇ ਹੋ", bn: "গতিতে এর মধ্যে থামা যায়" })}</span>
        </div>
      )}
      {est?.visM != null ? (
        <div className="chips">
          <button className="btn small" onClick={() => onResult(est.visM!)}>{L(lang, { hi: `भेजें: ${est.visM} m`, en: `Send: ${est.visM} m`, pa: `ਭੇਜੋ: ${est.visM} m`, bn: `পাঠান: ${est.visM} m` })}</button>
          <button className="btn small ghost" onClick={onClose}>{L(lang, { hi: "रद्द करें", en: "Cancel", pa: "ਰੱਦ ਕਰੋ", bn: "বাতিল" })}</button>
        </div>
      ) : (
        <div className="chips">
          {stream && <button className="btn small" onClick={measure}>📷 {L(lang, { hi: "नापें", en: "Measure", pa: "ਮਾਪੋ", bn: "মাপুন" })}</button>}
          {noCam && (
            <>
              <button className="btn small ghost" onClick={() => sample(60)}>{L(lang, { hi: "डेमो: 60 m धुंध की तस्वीर", en: "Demo: generated 60 m fog frame", pa: "ਡੈਮੋ: 60 m ਧੁੰਦ ਦੀ ਤਸਵੀਰ", bn: "ডেমো: 60 m কুয়াশার ছবি" })}</button>
              <button className="btn small ghost" onClick={() => sample(180)}>{L(lang, { hi: "डेमो: 180 m", en: "Demo: 180 m", pa: "ਡੈਮੋ: 180 m", bn: "ডেমো: 180 m" })}</button>
              <button className="btn small ghost" onClick={sampleNight}>{L(lang, { hi: "डेमो: रात, सामने की हेडलाइट", en: "Demo: night, oncoming headlights", pa: "ਡੈਮੋ: ਰਾਤ, ਸਾਹਮਣੇ ਦੀਆਂ ਹੈੱਡਲਾਈਟਾਂ", bn: "ডেমো: রাত, সামনের হেডলাইট" })}</button>
            </>
          )}
          <label className="btn small ghost upload">
            📷 {L(lang, { hi: "असली फ़ोटो लें / चुनें", en: "Upload / Capture Real Photo", pa: "ਅਸਲੀ ਫ਼ੋਟੋ ਲਓ / ਚੁਣੋ", bn: "আসল ছবি তুলুন / বাছুন" })}
            <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) readPhoto(f); e.target.value = ""; }} hidden />
          </label>
          <button className="btn small ghost" onClick={onClose}>{L(lang, { hi: "बंद करें", en: "Close", pa: "ਬੰਦ ਕਰੋ", bn: "বন্ধ করুন" })}</button>
        </div>
      )}
      <span className="note deva">
        {L(lang, {
          hi: "तस्वीर फ़ोन से बाहर नहीं जाती। यह एक अनुमान है: दूसरी गाड़ी की पुष्टि के बाद ही पीछे बताया जाता है।",
          en: "The image never leaves the phone. It is an estimate: vehicles behind are told only once a second sender agrees.",
          pa: "ਤਸਵੀਰ ਫ਼ੋਨ ਤੋਂ ਬਾਹਰ ਨਹੀਂ ਜਾਂਦੀ। ਇਹ ਇੱਕ ਅੰਦਾਜ਼ਾ ਹੈ: ਦੂਜੀ ਗੱਡੀ ਦੀ ਪੁਸ਼ਟੀ ਤੋਂ ਬਾਅਦ ਹੀ ਪਿੱਛੇ ਦੱਸਿਆ ਜਾਂਦਾ ਹੈ।",
          bn: "ছবি ফোনের বাইরে যায় না। এটি একটি অনুমান: আরেকটি গাড়ি নিশ্চিত করলে তবেই পিছনে জানানো হয়।",
        })}
      </span>
    </div>
  );
}
