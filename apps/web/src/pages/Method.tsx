import { Header } from "../components/Header";
import { Snow } from "../components/Snow";
import { SnowHills } from "../components/WinterArt";
import { GAPS } from "../gaps";

const AI_ROWS: [string, string][] = [
  ["Phone camera as a fog sensor (computer vision)", "The cab can read visibility from the road ahead through the phone's rear camera. A dark-channel haze estimate per image row, the flat-road distance of each row from the camera height, and Koschmieder's law (visibility = 3/β) give metres, with R² as confidence. It runs in the browser: the image never leaves the phone, only the number does. Tested on synthetic fog frames from 30 m to 400 m."],
  ["Fog-onset forecaster (machine learning)", "Logistic regression trained on seven winters of Delhi, Lucknow and Agra airport weather (Iowa Environmental Mesonet METARs). It predicts dense fog (under 200 m) within 3 hours from dew-point spread, humidity, wind, visibility and their 3-hour trends. On two winters it never saw: AUC 0.96, 85% of onsets caught, 62% fewer alarms than the old spread-and-wind rule. It only proposes a fog watch; an officer approves."],
  ["Setu Crew: four AI agents for every season", "On Azure OpenAI (GPT-4.1-mini). The Conditions agent calls tools (weather along the road, road notes, reports, the fog forecaster, the rules' baseline) and places wet, snow, ice, fog, dust and road damage (potholes, unpaved, unmarked breakers, unlit) on kilometres. Code re-anchors anything said only in words to the km where it was said. A Verifier agent may only remove items. A guard in code then blocks anything outside the road, any number not in the facts, and anything less cautious than the weather rules; road damage from one anonymous driver waits for a second report, a roadside post, or 3 phones that felt the jolt. The engine turns what passes into speeds per vehicle (physics: stopping distance with the grip of that surface; Safe System limits; IMD fog bands), so an agent can lower a speed but never set or raise one. The Dispatcher proposes patrols, school notices and roadside questions; the Messenger drafts the Hindi and English message, and any number not from the engine sends it back to a template. With automatic runs on, it reads live weather every 20 minutes and within about 2 minutes of a new road report. Measured on the AI Scorecard: every case 3 times, with held-out cases and 3 rebuilt real incidents."],
  ["Setu agent (grounded open language model)", "A language model (Azure OpenAI GPT-4.1-mini, with the open Qwen 2.5 3B on our own server as backup) answers an officer's questions. The code first gathers the facts (road status, speed hotspots, recent reports, the fog forecast) and the rules pick any patrol to propose; the model only words a 2–3 sentence answer from those facts. A fact check rejects any answer that names a kilometre not in the facts, and the rules answer instead. Hindi questions get a rules answer in Hindi. It maps a driver's free words to a fixed command, accepted only if the words contain a cue for it, with a 4-second limit. It can only propose; a person approves."],
  ["Multi-modal fusion", "Four kinds of evidence are combined for the control room: the fog forecaster (weather ML), phone-camera readings and refused frames (computer vision), closing speeds and hard stops (vehicle physics), and roadside posts and drivers (human sensors). The rules count which inputs see rising risk and write a two-sentence brief; the model may reword it, and its words are used only if they name no speed and every km and number in them is in the facts. Speeds stay with the rules."],
  ["Hinglish triage", "A driver's sentence or a post's text becomes one structured intent: “truck kharab khada hai, kuch dikh nahi raha” is a stopped vehicle and about 20 m of visibility. Rules first, in under a millisecond; fixed codes (DHUND 50, GAADI RUKI) work word for word. Only an ambiguous message goes to the model, and its label stands only if the message's own words back it."],
  ["Explainable forecast and camera", "Each fog forecast lists the readings that pushed it (dew-point spread, humidity, wind, visibility and their 3-hour trends), exactly, because a logistic regression is a sum. Each camera reading shows its extinction coefficient β (visibility = 3/β), its confidence, and whether glare was refused."],
  ["GPS map matching", "A phone's fix is matched to the real OpenStreetMap centreline of the road to get its km and carriageway; the direction comes from movement along the line, so a real drive works, not only the demo."],
  ["Azure deploy", "One small Linux VM (Central India) runs the Node server, the model and Caddy for HTTPS (phones only allow GPS, camera and microphone on HTTPS). Alerts go out as CAP 1.2 XML to any webhook (a state control room, an alert gateway)."],
];

const RULES: [string, string][] = [
  ["Blocks, like a railway", "Each carriageway is cut into 1 km blocks. Each block has one state: clear, slow, danger, hold or no data. A stopped vehicle turns its block and the 2 blocks behind it red, and the block before that yellow."],
  ["Speed from physics and policy", "Max speed = the lowest of: the speed you can stop within 70% of the visibility (reaction 2.5 s; road friction 0.35 for cars, 0.30 for two-wheelers, 0.25 for trucks, buses and tractors), the fog policy band (100–200 m: 60 light / 50 heavy; 50–100 m: 40 / 30), and the posted limit. Under 50 m there is no number: hold and convoy."],
  ["Trust, not crowds", "Toll staff, patrol and cameras are high trust. Driver voice reports, helpline calls, automatic hard-stop detection and traffic slowdowns are medium: they need two different senders. Weather models are low trust and never change a signal on their own."],
  ["Never a stale green", "Evidence expires after 20 minutes. In fog watch, a block with no fresh evidence is grey (no data), never green. Danger clears only when toll staff or patrol report the spot clear."],
  ["Slow to relax", "A worse state applies at once. A better state must hold for 10 minutes first, so the signal does not flicker."],
  ["Virtual tail-light", "If a vehicle ahead in your lane is slower and too close to stop for in this fog, your phone warns you, even when no one has reported anything (inspired by aircraft collision avoidance, TCAS)."],
  ["Auto-flare", "A phone that goes from 40+ km/h to a stop within 3 s with a hard jolt, away from a toll plaza, raises a possible hazard. A second phone or the driver saying “haan, accident” confirms it."],
  ["Every day, not only in fog", "The same red protects against a truck broken down or parked in the lane at night, the year round. In 2025, rear-end crashes killed 44,114 people in India (up 17.9%, the largest collision type) and crashes into parked vehicles 4,716 (MoRTH, Road Accidents in India 2025). Before each trip the cab shows the road ahead; after it, a trip report: warnings received and the share of time within the advised max."],
  ["Roadside posts", "Quiet rural roads may see a few vehicles an hour, so the authority registers fixed reporters once: a petrol pump, dhaba, school gate, panchayat office or health centre. Each texts from any basic phone (DHUND 50, GAADI RUKI) and counts as one trusted sender at its kilometre: two posts, or a post and a driver, confirm a block. With fog watch on, a block nobody has reported shows not above 40 (trucks 30) until someone reports: the speed that stops within 75 m."],
  ["Villages, schools and bends", "On rural roads each village, school, market and sharp bend has its limit, lower for trucks and lower again after dark. On the Shamli road the mandis (km 39.1–39.8) come from OpenStreetMap and the two bends from the road line's own curvature (radius under 230 m), by a script anyone can rerun (npm run osm-zones). OpenStreetMap maps no school on the first 20 km, so one school and one market are marked as examples in every screen. The cab shows a road sign with 500 m → 200 m → in zone and both limits, light and heavy."],
  ["Where to act: speed hotspots", "Setu Control shows, for each kilometre and direction, the share of the last hour's moving time spent above the limit that applied there (posted, fog-season, fog advice, or a village, school or bend), and the stretches to act on first, with a suggested measure: rumble strips and a camera at a school, chevrons before a bend, a patrol where fog advice is ignored. It comes from the phones already on the road, so the authority knows where the next camera should go before it buys one. It counts only app users and keeps only per-kilometre totals for one hour; it guides patrols and engineering, it is not evidence for a fine."],
  ["Private by design", "No account, no name, no phone number. A trip gets a random id that ends with the trip. Positions are held in memory and dropped 2 minutes after the last one; nothing is written to disk. A citizen report is tied only to a salted hash of its network address, used to count senders, and the salt is never stored."],
  ["Seasonal limits built in", "On the Yamuna Expressway the limit drops from 100 to 75 km/h for light vehicles and from 80 to 60 for heavy vehicles from 25 Nov to 15 Feb (YEIDA order, Nov 2026). RoadSetu applies these dates automatically, so a green block in January says 75, not 100."],
  ["A person decides", "Under 50 m there is no safe number. The rules propose a convoy at the nearest toll plaza upstream; a person in the control room approves or rejects it, and only then is it sent to drivers. Toll, patrol and camera reports need a staff code; a citizen's report is medium trust, and one network counts as one sender."],
  ["Every phone near the crash, not only app users", "A confirmed red zone becomes a proposed public alert: CAP 1.2, the format of India's SACHET integrated alert system, which can reach every phone in the area by cell broadcast and SMS, including basic phones and locked screens. A person approves it first. Text is fixed templates in Hindi and English; the SMS fits one 160-character message."],
  ["After the stop: get out, behind the barrier", "In a pile-up the stopped queue is what the next vehicle hits; on 16 Dec 2025 most of the 13 died of burns. When a phone has been stopped (or creeping under 15 km/h) for 10 s in a red, yellow or no-data block, the cab drops everything else and says one thing: hazard lights on, everyone out by the left door, behind the crash barrier, never behind the vehicle; for a bus, get the passengers out. 112 is one tap. The public alert carries the same line. This follows standard advice (UK Highway Code rule 275, FHWA, NHAI fog advisories): the app does not invent safety rules."],
  ["Eyes on the road", "Each instruction starts with a tone pattern (four beeps for danger, two for caution), as cockpit alerts do, then a short spoken sentence. Audio-only mode turns the screen black. While moving, only the speak and “theek hai” buttons remain; the rest are for a co-passenger."],
  ["Voice like air traffic control", "Fixed phrases only: “theek hai” (acknowledge), “aage kya hai?” (what's ahead), “gaadi ruki hai” (vehicle stopped), “madad” (help). Every spoken sentence is a fixed template, never generated text."],
];

const FAILS: [string, string, string][] = [
  ["Night", "Works: the cab turns dark after sunset and every instruction is spoken; village and school limits drop after dark. Impact model, unlit road: severe impacts −72% with a quarter of vehicles on the app.", "Fewer reporters at night; more blocks show grey. Roadside posts and the cautious fog-watch number (40, trucks 30) soften it; between posts there is still no live data."],
  ["Rain and dust", "Any low visibility uses the same rules, and advised speeds already assume a wet road (0.35 g, 2.5 s: the AASHTO wet-pavement design value). Impact model, heavy rain: severe impacts −54%.", "Waterlogging is not its own hazard type yet; staff report it as stopped traffic."],
  ["Rural two-lane roads", "Tested on a two-way rural corridor with tractors (max 25 km/h).", "Few cameras or patrols; depends on phones. Weak mobile data delays updates."],
  ["No network", "The app opens offline, says “signal lost” once, keeps a danger heard before the drop with its age, and gives village and bend limits from the saved map using the last speed.", "New hazards cannot reach a phone with no data (public alerts by cell broadcast still can); dead reckoning drifts after a few minutes."],
  ["Wrong reports", "Medium-trust reports need two senders; trust is decided by the server.", "A determined group with several phones could fake a slowdown. Patrol confirmation limits the damage."],
  ["Driver distraction", "One big symbol, no map, tones and voice first, no typing while moving.", "Not yet tested with real drivers. Needs a study before any rollout."],
  ["Locked screen", "Audio-only mode keeps the page alive with a dark screen; public alerts reach locked phones by cell broadcast.", "A web page cannot run with the screen locked on most phones. A native app or the SACHET link is needed for that."],
];

export function Method() {
  return (
    <>
      <Header />
      <section className="hero" style={{ minHeight: 220 }}>
        <Snow density={60} />
        <SnowHills height={90} />
        <div className="section" style={{ position: "relative", zIndex: 2 }}>
          <p className="eyebrow">How it works</p>
          <h1 style={{ color: "var(--navy)", margin: 0, fontSize: 36 }}>Rules a road authority can audit</h1>
          <p className="note" style={{ maxWidth: 720, fontSize: 15 }}>
            The signal is decided by fixed, tested rules, not by a model's guess. Every change is written to an audit log with its evidence.
          </p>
        </div>
      </section>
      <div className="section">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
          {RULES.map(([h, p]) => (
            <div key={h} className="action">
              <h4 style={{ color: "var(--navy)" }}>{h}</h4>
              <p>{p}</p>
            </div>
          ))}
        </div>
        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>Does it save lives? Same fog, same traffic, with and without</h2>
        <p className="note">
          A simulated stop at km 125 in 40 m fog, 900 vehicles an hour, 20 runs of 15 minutes each. The app users' phones post to the real RoadSetu rules, and nothing tells them a crash happened.
          Severe means a rear-end impact at 30 km/h or more. A model, not a field trial: every assumption is in <code>apps/server/scripts/impact.ts</code>.
        </p>
        <table className="fails">
          <thead>
            <tr><th>Vehicles with the app</th><th>Severe impacts</th><th>All impacts</th><th>First warning</th></tr>
          </thead>
          <tbody>
            <tr><td>None</td><td><b>48</b></td><td>72</td><td>–</td></tr>
            <tr><td>10%</td><td><b>38</b> (−22%)</td><td>79 (more minor bumps)</td><td>7 min</td></tr>
            <tr><td>25%</td><td><b>18</b> (−63%)</td><td>53</td><td>5.6 min</td></tr>
            <tr><td>50%</td><td><b>11</b> (−77%)</td><td>36</td><td>3.8 min</td></tr>
          </tbody>
        </table>
        <p className="note">
          The simulation found two gaps, both now fixed. Hard stops inside slow traffic counted as a jam, so in fog they now confirm a pile-up. Trucks cannot brake at 0.6 g, so their hard-stop threshold is now 0.35 g. It also rejected an idea: telling warned drivers to open a 2-second gap at once made severe impacts rise, so the cab does not say it.
          With phones alone the first warning waits for an app user to reach the queue; a toll, patrol or helpline report turns the block red at once.
        </p>

        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>AI that runs on our own server</h2>
        <p className="note">No cloud AI service is needed: everything below runs on a laptop or one Azure VM. AI proposes and words; the rules and a person decide every signal.</p>
        <div className="card fusion" style={{ padding: 16, marginBottom: 14 }}>
          <div className="panel-k">🧠 MULTI-MODAL AI FUSION PIPELINE</div>
          <div className="pipe">
            <span className="pipe-b on">📷 Edge CV · visibility.ts on the phone · dark-channel haze, Koschmieder β</span>
            <span className="pipe-b on">🌫️ Predictive ML · METAR fog forecaster · AUC 0.96 on two unseen winters</span>
            <span className="pipe-b on">🧠 Grounded LLM · GPT-4.1-mini on Azure (Qwen 2.5 3B backup) · words only, km and numbers fact-checked</span>
            <span className="pipe-b on">🔒 Physics lock · packages/brain sets every speed (40 → 30 → 20)</span>
          </div>
          <p className="note" style={{ margin: 0 }}>Neuro-symbolic by design: the learned parts sense, forecast and word; the symbolic rules decide; a person approves anything public. Live status is in the header badge and in Setu Control.</p>
        </div>
        <table className="fails">
          <thead>
            <tr><th>Part</th><th>What it does here</th></tr>
          </thead>
          <tbody>
            {AI_ROWS.map(([svc, what]) => (
              <tr key={svc}><td><b>{svc}</b></td><td>{what}</td></tr>
            ))}
          </tbody>
        </table>

        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>Where it fails</h2>
        <div className="card" style={{ overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ background: "var(--ice)", textAlign: "left" }}>
                <th style={{ padding: 10 }}>Condition</th>
                <th style={{ padding: 10 }}>What RoadSetu does</th>
                <th style={{ padding: 10 }}>Where it falls short</th>
              </tr>
            </thead>
            <tbody>
              {FAILS.map(([a, b, c]) => (
                <tr key={a} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={{ padding: 10, fontWeight: 700 }}>{a}</td>
                  <td style={{ padding: 10 }}>{b}</td>
                  <td style={{ padding: 10, color: "var(--muted)" }}>{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>Honest gaps and the path to production</h2>
        <table className="roles gaps">
          <thead><tr><th>#</th><th>Gap</th><th>Level</th><th>Path</th></tr></thead>
          <tbody>
            {GAPS.map((g, i) => (
              <tr key={g.gap}><td>{i + 1}</td><td><b>{g.gap}</b></td><td><span className={`lvl ${g.level.toLowerCase()}`}>{g.level}</span></td><td>{g.path}</td></tr>
            ))}
          </tbody>
        </table>

        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>Evidence</h2>
        <ul className="note" style={{ fontSize: 14 }}>
          <li>MoRTH, Road Accidents in India 2025 (published Dec 2026): 1,84,769 deaths, the highest on record; 17,015 in fog and mist, up 12.6% from 15,115 in 2024; rear-end collisions 25.9% of crashes and 44,114 deaths; crashes into parked vehicles 4,716 deaths; over-speeding in 70.4% of deaths. 2024 edition: national highways carry 31% of crashes on 2.14% of road length.</li>
          <li>Lucknow airport (VILK) METAR, 16 Dec 2025: visibility fell from 1,200 m to under 50 m between 00:00 and 03:30. Delhi airport read 1.2–1.5 km at the same dawn, so airport readings miss road fog: RoadSetu uses people and cameras on the road.</li>
          <li>16 Dec 2025, about 04:30, Yamuna Expressway milestone 127 near Mathura, on the Agra → Noida carriageway: three cars collided, then buses ran into them in dense fog; eight buses burned and 13 people died (as reported by PTI and others). RoadSetu's replay is set there: “what if this had been running that morning?”</li>
          <li>NHAI and Reliance Jio signed an MoU (2025) for mobile safety alerts on national highways, including fog zones, by SMS, WhatsApp and priority calls, linked to Rajmargyatra and helpline 1033; it is a pilot. RoadSetu adds what zone-level alerts cannot: block-level signals that change within seconds of a crash, from trusted reports, with a person approving public alerts. Its feed and CAP alerts can supply such systems.</li>
          <li>SACHET, NDMA's integrated alert system built by C-DOT, uses the Common Alerting Protocol and now includes cell broadcast for geo-targeted alerts to all phones in an area.</li>
          <li>Yamuna Expressway: 165.5 km; toll plazas at km stone 38 (Jewar), 95 (Mathura) and 150 (Agra), as listed by YEIDA. Fog-season limits 75 km/h light and 60 km/h heavy, 15 Dec 2025 – 15 Feb 2026 (Gautam Buddh Nagar traffic police, as reported).</li>
          <li>Indian Railways uses about 19,742 Fog PASS devices (PIB). MoRTH's draft vehicle-to-vehicle rule makes V2V units mandatory in new vehicles from October 2028; RoadSetu gives the same warnings with the phones on the road today.</li>
        </ul>
        <h2 style={{ color: "var(--navy)", marginTop: 36 }}>Credits: data, models, standards, software</h2>
        <div className="card credits" style={{ padding: 16 }}>
          <ul>
            <li><b>Road lines and zones</b>: © OpenStreetMap contributors, ODbL 1.0 (Nominatim, Overpass API).</li>
            <li><b>Crash statistics</b>: MoRTH, Road Accidents in India (2024, 2025 editions).</li>
            <li><b>Seasonal limits and toll plazas</b>: YEIDA orders and listings, Yamuna Expressway.</li>
            <li><b>Weather for the fog model</b>: Iowa Environmental Mesonet (Iowa State University) METAR archive for VIDP, VILK, VIAG; live METAR from aviationweather.gov.</li>
            <li><b>Language models</b>: GPT-4.1-mini on Azure OpenAI (primary); Qwen 2.5 (Alibaba Cloud, Apache 2.0), served by Ollama (MIT), as backup.</li>
            <li><b>Computer vision method</b>: dark-channel prior (He, Sun and Tang, CVPR 2009); Koschmieder's law and the WMO 5% contrast threshold for visibility.</li>
            <li><b>Standards</b>: Common Alerting Protocol 1.2 (OASIS), as used by NDMA's SACHET; IRC:SP:55 (traffic management in work zones), IRC:67 (road signs), IRC:35 (markings), IRC:99 (traffic calming), IRC:103 (pedestrians), IRC:SP:84 (studs), IRC:73 (geometric design); UNECE R112 (headlamps) for the low-beam distance.</li>
            <li><b>Software</b>: Node.js, TypeScript, React, Vite, three.js, ws, vitest, Playwright, scikit-learn and NumPy (training only), Caddy.</li>
            <li><b>Hosting</b>: Microsoft Azure (one Linux VM, Central India).</li>
          </ul>
          <p className="note" style={{ margin: 0 }}>Costs in Setu Control are rough one-site ranges for comparison, not tender estimates. The demo fleet is simulated and labelled 🎭; no number on these pages comes from real drivers.</p>
        </div>
        <p className="note">Research prototype. Advisory only. The demo fleet is simulated and labelled 🎭. Built by Meenakshi Satpathy.</p>
      </div>
    </>
  );
}
