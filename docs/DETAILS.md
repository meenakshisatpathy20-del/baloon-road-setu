# RoadSetu: the full story, data and results

The [README](../README.md) is the short version. This page keeps everything behind it: the crash it is built around, what each screen does, how it compares with what exists, the rules in full, every number and its source, the impact model, the load test and where it fails.

## 1. The morning this is built for

**16 December 2025, about 4:30 am. Yamuna Expressway, milestone 127, near Mathura, on the carriageway towards Noida.**

In dense fog, three cars collided. Then buses drove into them, one after another, unable to see what was in front of them. Eight buses caught fire. Thirteen people died, most of them of burns (as reported by PTI and others).

Two failures killed people that morning:

1. **Nobody behind the first crash was told.** Each driver found the wreck only when they were already too close to stop.
2. **Nobody in the stopped queue was told to get out.** The people in stopped vehicles are the next ones to be hit, and a bus full of sleeping passengers is a trap.

This is not rare. According to MoRTH, *Road Accidents in India 2025*, published December 2026:

| Figure | 2025 |
|---|---|
| Deaths in fog and mist | **17,015**, up 12.6% from 2024 |
| Deaths in rear-end crashes | **44,114**, the largest collision type, up 17.9% |
| Deaths in crashes into parked vehicles | **4,716** |
| Share of road deaths linked to over-speeding | **70.4%** |

**Fog turns a legal speed into over-speeding.** At 50 m visibility, even 60 km/h is faster than a driver can stop within what they can see.


## 2. What RoadSetu does

**One loop, not a list of features.** Someone sees trouble: a toll clerk, a patrol, a camera, a driver's voice, a phone that stops hard. RoadSetu decides how far to trust it. The 1 km block signal changes. Every driver behind hears it in time, in Hindi, without looking. The next report, or the absence of one, keeps the signal honest. Everything below is one part of that loop.

RoadSetu has four screens, all live on the same signals:

| Screen | For | What it does |
|---|---|---|
| **Setu Cab** | Drivers of a truck, bus, car, two-wheeler or tractor | One big signal and a spoken sentence. A tone comes before every instruction, so the driver knows how serious it is without looking. Voice-first while moving. |
| **Setu Control** | Highway control room (NHAI, UP police, 1033) | Block signals for both carriageways. Proposals that wait for a person's decision. Live speed compliance and a **speed-hotspot map**: where to send the patrol or put the next camera. A full audit log. |
| **Setu Reporter** | Toll staff, patrol, citizens | A report in two taps. Staff reports need a code; citizens' reports are medium trust. |
| **Setu Feed** | Signboards, map apps, alert systems | An open JSON feed, a variable-message-sign preview, and the public alert as CAP 1.2 XML plus SMS. |

**The three things that matter most:**

1. **The truck you can't see, announced before you see it.** A stopped vehicle turns its own 1 km block and the two blocks behind it red, and the block before that yellow. Every phone behind hears *"खतरा आगे"* ("danger ahead"). It also hears a distant warning up to 5 km out: *"Danger 3.3 km ahead · vehicle stopped"*. Inside the red zone, the speed steps down 40 → 30 → 20 km/h towards the hazard, as in work-zone practice (IRC:SP:55), instead of one sudden drop.
2. **After the stop: get out, behind the barrier.** If a phone has been stopped for 10 s in fog, or creeping in a stop-and-go queue, the cab drops everything else and says one thing. Hazard lights on. Everyone out by the left door. Go behind the crash barrier, never stand behind the vehicle. For a bus: get the passengers out. 112 is one tap. Almost every fog project warns the vehicle that is still moving. This one also protects the people who have already stopped.
3. **Every phone near the crash, not only app users.** A confirmed red zone becomes a **proposed** public alert in the format of India's SACHET alert system (CAP 1.2). SACHET can send it by cell broadcast and SMS to every phone in the area, including basic phones and locked screens. A person approves it first. Example SMS, 157 characters, one message:
   > RoadSetu ALERT: Yamuna Expwy km 127-130 Noida ki taraf: KHATRA, vahan ruka hai. Uske paas 20 km/h, doori rakhein. Rukna pade to sab railing ke peeche jayein.

   (Roughly: "Danger towards Noida at km 127–130: a vehicle has stopped. Near it, keep to 20; keep your distance. If you have to stop, everyone behind the railing.")

| Driver, approaching | Driver, stopped in the queue | Rural road: a bazaar ahead | Control room |
|---|---|---|---|
| ![Cab: slow to 40, a stopped vehicle 3.3 km ahead](img/cab-slow.png) | ![Cab: stopped, get out behind the barrier](img/cab-stopped.png) | ![Cab on a rural road: a bazaar 400 m ahead, trucks keep to 30](img/cab-village.png) | ![Control: block strip, decisions for a person, public alert issued](img/control.png) |

**Three things a map app cannot do, because they need trust, not just location:**

- **Green needs someone who can see.** On 16 Dec 2025 traffic was moving fast right up to the wreck, so "traffic is flowing" proved nothing. With fog watch on, moving phones alone can never turn a block green. Green needs a visibility of 200 m or more, reported by people, or a toll or patrol clear. Until then the block stays grey, *"nobody has reported how far they can see"*.
- **Every driver is a fog sensor.** Pilots report what they see to the tower (a PIREP). RoadSetu does the same on the road. On a grey or yellow block it asks once, out loud: *"Kitni door tak dikh raha hai? Boliye: pachaas, sau, ya do sau."* ("How far can you see? Say fifty, a hundred or two hundred.") The driver answers by voice or with one of four big buttons. One answer makes the block yellow and unconfirmed. A second driver's answer confirms it. It asks at most once every 5 km and 5 minutes, and never while the block is red.
- **An alert that expires on time.** A forwarded WhatsApp message about fog lives for days and keeps scaring people after the road has cleared. Every public alert has its own page with a deadline: *"Valid until 05:02 IST"*. When the zone grows, the alert is revised but **the deadline does not move**. Five minutes before it, if the road is still red, the control room is asked whether to extend it by 20 minutes; nobody answering means it expires. When the road is reported clear, the alert is withdrawn with a CAP *Cancel*, and the same link now says *"This alert has ended. Please do not forward it."*

- **Roadside posts for quiet roads.** A rural road may see a few vehicles an hour, so two drivers may never agree. The authority registers fixed reporters once (a petrol pump, a dhaba, a school gate, a panchayat office, a health centre). Each texts from any basic phone: *DHUND 50* or *GAADI RUKI*. Each post is one trusted sender at a known kilometre, so two posts, or a post and one driver, confirm a block. A grey block under fog watch still gives a cautious number, *not above 40 until someone reports* (30 for trucks), from the 75 m stopping rule.
- **School vans.** A school van in the cab is never told more than **40 km/h** (the CBSE speed-governor rule, restated after the 2017 Etah school-bus crash in fog), gets 30 in dense fog, and hears *"bachche saath hain"* before every speed. School-gate zones drop to **25 km/h for every vehicle** in school hours. When the forecaster sees dense fog before the school run, each principal and van driver gets one SMS a day (*"van 30 se upar nahin, 30 min der se niklein; zila prashasan ka aadesh pehle"*), and the principal gets an opt-in weekly report per van (minutes over the safe speed, warnings heard; never per child, no live tracking).

**It is also for every day, not only for fog.** The same red protects against a truck broken down in the lane at night, all year round. On rural roads the road authority also enters its villages, schools, markets and sharp bends once. Their lower limits (lower still for trucks, and after dark) reach the cab 500 m before each one. That is the moment a driver must come down from highway speed.

**It watches your speed, not your screen.** If the driver stays above the advised maximum for 4 seconds (block, village, fog or posted limit, with a small margin), the cab says one short sentence: *"Speed zyada hai. Yahan tees tak."* It speaks at most once every 30 seconds, and never while the driver is already braking. **In a dead zone it keeps working.** The app opens without network. Villages and bends still come from the saved map, using the last known position and speed. A danger heard before the signal dropped stays on screen with its age. Silence never means "all clear".

**It tells the road authority where to act.** The same phones show where drivers break the limit that applied to them: the posted or fog-season limit, the fog advice, or a village, school or bend. Setu Control maps the share of moving time over the limit for each kilometre and direction over the last hour. It lists the stretches to act on first, each with a measure to match: rumble strips and a camera at a school, chevrons before a bend, a patrol where fog advice is ignored. An authority learns where its next camera should go **before buying it**. Only per-kilometre totals are kept, for one hour. Only app users are counted, so it guides patrols and engineering; it is not evidence for a fine.

![Setu Control speed hotspots on the rural road: the school zone near Banat and a stretch where fog advice is ignored stand out, each with a measure to match](img/hotspots.png)

Before a trip, the cab shows the road ahead. After it, a trip report shows the warnings received and the share of time spent within the advised maximum. The fog-season limits are built in: on the Yamuna Expressway, from 25 Nov to 15 Feb (the 2026–27 order), light vehicles drop from 100 to 75 km/h and heavy vehicles from 80 to 60. A green block in January therefore says 75, not 100.

### How it compares to what exists today

| What exists | What it does well | What it misses | RoadSetu |
|---|---|---|---|
| **Fixed signs, VMS gantries, toll-plaza announcements, the fog-season speed cut** (NHAI, YEIDA) | Official, seen by everyone | Fixed places (a gantry about every 20 km), one message for the whole road, nothing between plazas | Gives every kilometre its own live signal, and feeds the same signal to the gantries (Setu Feed) |
| **Highway traffic management systems** (cameras about every km on equipped corridors) | Sees incidents | The picture goes to a control room, not into the vehicles behind | Cameras and patrols are its high-trust senders; their report reaches the cab in under a second |
| **Map apps** (fog warnings on some routes, accident-prone-spot alerts in some cities) | Huge reach | No confirmed, carriageway-level "vehicle stopped 2 km ahead"; nothing for people already stopped; no human approval; smartphones only | Trust rules, step-down speeds, after-stop advice, approved public alerts to every phone |
| **Phone-to-phone hard-brake warning apps** (several student and research projects) | Very fast relay between app users | Anyone can trigger them; only app users benefit; no human approval; nothing after the stop; mostly expressways | Same speed of relay, plus trust, plus a person, plus alerts to phones without the app, plus village and bend limits on rural roads |
| **Collision-warning sensors in new cars** (radar, automatic braking) | Works in fog for that one car | Rare on India's trucks, buses, two-wheelers and older cars | Works on any phone, today |
| **Roadside fog sensors and warning lights** | Measures fog on the spot | Cost and upkeep at every site, so few sites | Uses those readings where they exist; phones and staff cover the rest |

## 3. How it works

### The rules (code decides, AI only words)

Every signal comes from fixed, unit-tested rules in [`packages/brain`](../packages/brain). No AI model ever sets a signal or a speed.

| Rule | What it does |
|---|---|
| **Blocks, like a railway** | Each carriageway is cut into 1 km blocks. Each block has one state: 🟢 clear, 🟡 slow, 🔴 danger, 🟣 hold, or ⚪ no data. |
| **Speed from physics and policy** | Max speed = the lowest of three: (a) the speed at which you can stop within 70% of the visibility (reaction time 2.5 s; road friction 0.35 for cars, 0.30 for two-wheelers, 0.25 for heavy vehicles); (b) the fog policy band (100–200 m: 60 light / 50 heavy; 50–100 m: 40 / 30); (c) the posted limit for the season. |
| **Under 50 m, no number** | No safe speed exists, so the block goes to 🟣 hold. A convoy at the nearest toll plaza upstream is proposed, and a person approves it. |
| **Trust, not crowds** | Toll staff, patrol and cameras are high trust. Driver voice, helpline calls, auto-flare (a phone's hard stop) and slowdowns from probe phones are medium trust: they need two different senders. Weather models are low trust and never change a signal on their own. |
| **Never a stale green** | Evidence expires after 20 minutes. In fog watch, a block with no fresh evidence is grey, never green. Danger clears only when toll staff or patrol report the spot clear. |
| **Green needs visibility evidence** | In fog watch, moving traffic is not proof that the road is safe. A block turns green only with a reported visibility of 200 m or more (two drivers, or one high-trust sender) or a staff clear. |
| **Drivers report visibility** | Spoken or tapped answers to *"how far can you see?"* are medium-trust visibility readings: one makes a block 🟡 unconfirmed, two from different drivers confirm the number. Each phone can report at most once every 2 minutes. |
| **Alerts expire on time** | A public alert lives 20 minutes. Revisions never move the deadline. Extending needs a person's approval, asked 5 minutes before the deadline; an unanswered request lapses. A withdrawal is a CAP *Cancel* and the alert page turns grey. |
| **Slow to relax** | A worse state applies at once. A better state must hold for 10 minutes first, so the signal does not flicker. |
| **Virtual tail-light** | If a slower vehicle ahead in your lane is too close to stop for in this fog, your phone warns you, even if no one has reported anything. The idea comes from aircraft collision avoidance (TCAS). |
| **A person decides** | Convoys, public alerts and fog watch are only proposed by the rules. Nothing reaches drivers until an officer approves it. |

### Architecture

```mermaid
flowchart LR
  subgraph Sources
    T[Toll staff / patrol<br/>staff code]:::hi
    C[Cameras]:::hi
    V[Driver voice<br/>auto-flare · probes]:::mid
    P[Citizen / helpline]:::mid
    W[Airport weather<br/>METAR]:::lo
  end
  T & C & V & P --> B[Signal brain<br/>blocks · trust · expiry]
  W -->|ML forecaster: fog within 3 h| Q
  CAM[Phone camera<br/>CV visibility]:::mid --> B
  B --> Q[Proposals<br/>convoy · public alert · fog watch]
  Q -->|officer approves| O((Setu Control))
  B -->|WebSocket| Cab[Setu Cab<br/>tone + Hindi voice + haptics]
  O -->|approved| WH[CAP 1.2 webhook] --> SMS[SACHET gateway · state control room]
  O -->|approved| AP[Alert page<br/>expires on time]
  B --> F[Setu Feed<br/>JSON · VMS · CAP]
  GPS[Phone GPS + motion sensors] -->|map-matched to the OpenStreetMap road line| B
  LLM[Setu agent<br/>open LLM on our server] -.questions, drafts, patrol proposals.-> O
  classDef hi fill:#e6f4ea,stroke:#1e7e34;
  classDef mid fill:#fff4d6,stroke:#b8860b;
  classDef lo fill:#eee,stroke:#888;
```

### AI on our own server (no cloud AI service)

Every AI part runs on a laptop or one Azure VM; none of them sets a signal. The rules in `packages/brain` decide every speed a driver hears.

| Part | Kind | What it does | How well it works |
|---|---|---|---|
| **Phone camera as a fog sensor** ([`packages/brain/src/visibility.ts`](../packages/brain/src/visibility.ts)) | Computer vision, in the browser | Dark-channel haze per image row; the flat-road distance of each row from the camera height and field of view; a linear fit of −ln(1 − I/A) against distance gives the extinction β, and visibility = 3/β (Koschmieder, the WMO definition). R² is the confidence. Median of five frames. The image never leaves the phone. | 8 unit tests on synthetic fog frames from 30 m to 400 m; clear air reads 1 km+, a white-out reads 20 m. Not yet validated against a visibility meter on a real road. |
| **Fog-onset forecaster** ([`apps/server/ml`](../apps/server/ml)) | Machine learning (logistic regression) | Predicts dense fog (under 200 m) within 3 h from dew-point spread, humidity, wind, visibility, their 3-hour trends and the hour, at Delhi, Lucknow and Agra airports. Proposes a fog watch; an officer approves. `python3 apps/server/ml/train_fog.py` retrains it from the CSVs in the repo. | Trained on 5 winters (19,121 half-hourly reports), tested on the 2 winters it never saw (4,895 reports, 149 onsets): **AUC 0.96, 85% of onsets caught, 62% fewer alarms** than the old spread-and-wind rule (11.3 vs 29.6 alerts per 100 h). An airport can be 50–100 km from the road, so it is a regional heads-up; road reports decide each block. |
| **Setu Crew** ([`apps/server/src/crew.ts`](../apps/server/src/crew.ts), [`crewEval.ts`](../apps/server/src/crewEval.ts)) | Four AI agents on Azure OpenAI (GPT-4.1-mini) | Conditions reads live weather and what people say ("pul pe paala", "gaddhe hain") and places each hazard on the right km; Verifier removes what it cannot back; Dispatcher proposes patrols, school notices and public alerts; Messenger drafts the Hindi and English text. A code guard checks every number against the facts and blocks anything less cautious than the weather rules: an agent can only lower a speed, never raise one. A person approves anything public. | Public AI Scorecard, every case run 3 times: **32/34 cases right vs 19/34 for rules alone**, 3/3 real incidents rebuilt, 0 unsafe speeds reached a driver, 5.8 s per crew run (median). |
| **Setu agent** ([`apps/server/src/agents.ts`](../apps/server/src/agents.ts), [`llm.ts`](../apps/server/src/llm.ts)) | Grounded open language model | Qwen 2.5 3B through Ollama on the same server (no cloud AI; any OpenAI-compatible endpoint works). The code gathers the facts (road status, speed hotspots, recent reports, the fog forecast when asked) and the rules pick any patrol to propose; the model only words a 2–3 sentence answer. A fact check rejects any kilometre not in the facts, and the rules answer instead. Devanagari questions get a Hindi rules answer. Free driver words map to one of six fixed commands only if the words contain a cue for it, with a 4-second limit. | Real run with Qwen 2.5 3B on CPU (`npm run eval-llm`): 10/10 driver phrases; officer answers correct in English and Hinglish in 3–10 s. The 1.5B model failed (wrong kilometres, invented Hindi), which led to the grounded design. Also tested against a scripted model: invented kilometres rejected, model down → rules. |
| **GPS map matching and dead reckoning** ([`packages/brain/src/road.ts`](../packages/brain/src/road.ts), [`reckon.ts`](../packages/brain/src/reckon.ts)) | Geometry and sensor fusion | A fix is projected onto the OpenStreetMap centreline for km and offset; the carriageway comes from the GPS heading against the road bearing, or from km moving up or down when the heading is missing. The accelerometer detects hard stops. With no signal, the km is estimated from the last speed with an error bar that grows. | Phone GPS end-to-end test with an emulated phone; 14 unit tests on the road line and dead reckoning. |

### Where it runs: Azure (Central India)

One Linux VM runs the Node server, the model (Ollama) and Caddy for HTTPS (phones allow GPS, camera and microphone only on HTTPS). [`infra/azure/deploy.sh`](../infra/azure/deploy.sh) creates it with the Azure CLI and [`cloud-init.yaml`](../infra/azure/cloud-init.yaml) sets it up; see [`infra/azure/DEPLOY.md`](../infra/azure/DEPLOY.md). Approved public alerts are POSTed as CAP 1.2 XML to any webhook (`ALERT_WEBHOOK_URL`): an alert gateway such as SACHET's, or a state control room.

**Why one server and not serverless functions and a database?** A block's signal depends on every report and every phone on that stretch *together*. That includes the trust rules (two senders), hysteresis and the protected blocks behind a hazard. So the whole stretch is recomputed in one place, in memory, within 150 ms of a change. Splitting it into functions would put a database round-trip between each phone and its warning. The load test shows one small machine is enough: 1,500 phones with every driver behind a stop warned within 0.11 s. When a state goes live, the scale-out is one process per stretch of road, not a redesign. **Why AI only for words:** a language model can be wrong, so it never sets a speed or a signal. The model proposes and writes drafts that a person approves, and the rules in `packages/brain` decide everything a driver hears.

## 4. Data

Every number in this project is one of four kinds, and is labelled as such.

| Kind | Examples | Source |
|---|---|---|
| ✅ **Official** | Fog deaths 17,015 (2025); rear-end deaths 44,114; over-speeding 70.4%; expressway 165.5 km with toll plazas at km 38, 95 and 150; fog-season limits 75/60 | MoRTH, *Road Accidents in India 2025* (Tables 1.5, 3.8); YEIDA; Gautam Buddh Nagar traffic police (as reported) |
| ✅ **Measured from public data** | Lucknow airport (VILK) visibility fell from 1,200 m to under 50 m between 00:00 and 03:30 on 16 Dec 2025, while Delhi airport read 1.2–1.5 km. **Airport weather misses road fog**, so RoadSetu signals from the road itself. | METAR archive, Iowa Environmental Mesonet |
| 🧮 **Calculated** | Stopping-sight speeds and step-down speeds | Formulas in [`packages/brain/src/speed.ts`](../packages/brain/src/speed.ts), unit-tested |
| ✅ **Open map data** | The Yamuna Expressway centreline (165.2 km) and the Shamli → Muzaffarnagar highway centreline, and the villages along it (Banat, Butrara) | OpenStreetMap contributors (ODbL), checked by reverse geocoding every kilometre. The school, market and bend zones on the rural road are **examples**: OpenStreetMap maps none on this road, and a road authority would enter its own. |
| 🎭 **Simulated** | The 70-vehicle fleet, the replay, the compliance percentage | [`apps/server/src/sim.ts`](../apps/server/src/sim.ts). Simulated vehicles obey the advice 60% of the time. Always labelled **simulated** on screen. |

**What it costs to run.** RoadSetu adds no hardware to the road. It uses the phones already in vehicles, the reports that toll staff and patrols already make, and the public-alert channels that already exist.

| Item | Cost | Note |
|---|---|---|
| One Azure VM for both pilot roads (100 km), with the language model (B4ms, 16 GB, Central India) | roughly $130 a month (≈ ₹11,000), **≈ ₹111 per km per month**; check the Azure calculator | Handles 1,500 phones at once (load test below). No per-request AI fees: the model runs on the same VM. |
| Existing highway ATMS (cameras every km, sign gantries every 20 km) | NHAI's benchmark for operations and maintenance alone: **₹23,720 per km per month** | NHAI ATMS circular. RoadSetu does not replace ATMS: its cameras and patrols are RoadSetu's high-trust senders. |
| SMS and cell broadcast to phones without the app | the partner's existing rates | Sent under the road authority's own DLT registration, or through SACHET. |
| Phones, drivers, toll staff | ₹0 extra | No device to buy, no account, no login. |

**Standards it follows, rather than inventing its own:**
- The step-down speeds inside a red zone (40 → 30 → 20 km/h) follow work-zone practice in IRC:SP:55.
- Public alerts are CAP 1.2, the format of NDMA's SACHET system.
- Stopping-sight speeds use the reaction-time and friction approach of the IRC geometric design codes.
- Under 50 m visibility no number is given, only "hold and convoy". Any number there would invite false confidence.

**The replay is a reconstruction, not a recording.** It asks: *what if RoadSetu had been running that morning?* The crash time, place, carriageway and sequence follow the press reports. The cameras, patrol and phones in the replay are simulated.

## 5. Results: tests, numbers and where it fails

**Tests:** 202 automated tests, all passing, plus a phone end-to-end run:
- **82** on the signal rules, zones and the camera estimator (including night and glare refusal, the OpenStreetMap zones, the low-beam night speed, and the IRC fix for each hotspot cause): speed physics, trust, expiry, hysteresis, step-down speeds, the distant signal, seasonal limits, village and school zones, the over-speed reminder, speed hotspots, hard stops for heavy vehicles, CAP and SMS format, GPS-to-km, the fog rule that traffic speeding into fog never turns a block green, and visibility words in Hindi, Hinglish and English, the public alert's speed always matching what the cab says near the stopped vehicle, dead reckoning with an error bar that grows with time, and the camera visibility estimator on synthetic fog from 30 m to 400 m.
- **50** on the server and the AI (including abuse cases: a phone spamming crash reports, phones parked at a dhaba, a phone that has not driven the road, the opposite carriageway, and the bend finder on the road geometry): the 16 Dec replay, a restart that keeps reports and issued alerts, one person unable to confirm a hazard alone (two tabs, or two phones in one car, count once), real-use answers kept apart from the simulation, the convoy and public-alert approvals, the alert deadline (revisions keep it, extensions need approval, withdrawal sends a CAP *Cancel*), driver visibility reports, the after-stop advice, the rural night, the hotspot map, GPS on both OpenStreetMap road lines, the fog forecaster on real Indian METARs and their 3-hour trends, the Setu agent against a scripted OpenAI-compatible model (tool calls, a patrol proposal that waits for approval, unknown commands dropped, the rules answering when the model is down), a driver's help request reaching the control room, and the impact simulation.

[`apps/web/e2e/phone-gps.cjs`](../apps/web/e2e/phone-gps.cjs) drives an emulated phone with fake GPS fixes along the real road line, off it, and through the trip question. A browser run also drives every screen end to end: Home, Cab (in Hindi and English, demo and GPS), Control approvals, Reporter (with and without a staff code), Feed, and the trip report.

**What the replay shows** (simulated):
- A phone 4 km behind the crash is warned at once, from a grey block: *"Danger 4.1 km ahead"*.
- In the red zone it is told 40 → 30 → 20 km/h.
- In the queue it is told to get out.
- Every phone near km 127–130 is sent the public alert seconds after the officer approves it.

**Impact simulation: the same foggy traffic, with and without RoadSetu** (`npm run impact -w @roadsetu/server`)

A vehicle stops suddenly at km 125 on one carriageway, as the first car did on 16 Dec 2025. Traffic keeps arriving at 900 vehicles an hour (65% cars, 25% trucks, 10% buses). Drivers see only as far as the fog allows. They react 1.5 s late and brake as hard as their vehicle can, using a delayed car-following model (the Human Driver Model, Treiber et al., 2006). The phones of app users post to the **real RoadSetu server code**, every 2 s, and 80% of those drivers follow what their cab says. Nothing tells the phones that a crash happened: the signal turns red only through the product's own rules, from hard stops and drivers' voice reports. Each row is the mean of 20 runs over 15 minutes, with identical traffic in every row.

| Visibility | Share of vehicles with the app | Rear-end impacts | **Severe impacts (≥ 30 km/h)** | Trucks and buses hit | First warning after the stop |
|---|---|---|---|---|---|
| 40 m | none | 72 | **48** | 46 | – |
| 40 m | 10% | 79 | **38** (−22%) | 51 | 7 min |
| 40 m | 25% | 53 | **18** (−63%) | 33 | 5.6 min |
| 40 m | 50% | 36 | **11** (−77%) | 24 | 3.8 min |
| 80 m | none | 62 | **42** | 38 | – |
| 80 m | 25% | 46 | **14** (−66%) | 28 | 6.7 min |

What it found, and what changed because of it:
- **A gap in the trust rule.** Hard stops inside slow traffic were treated as an ordinary jam, so a forming pile-up was never confirmed. In fog, two hard stops at a queue tail now confirm danger; in clear weather the jam rule still filters false alarms.
- **A gap in the auto-alert.** It needed a 0.6 g jolt, but a loaded truck or bus cannot brake past about 0.45 g, so a truck's emergency stop never raised it. Thresholds are now 0.5 g for light vehicles and 0.35 g for heavy ones.
- **Advice we tested and dropped.** Also telling app drivers, at the moment of the red warning, to open a 2-second gap at once and flash their hazard lights made things worse: severe impacts rose from 18 to 24 at 25% of vehicles with the app. Drivers who brake to open a gap get hit from behind. The cab does not say it.
- **It holds when the assumptions change** (`npm run impact -w @roadsetu/server -- --robust`; severe impacts, no app → a quarter of vehicles with it):

  | Condition | No app | 25% with app | Change |
  |---|---|---|---|
  | Base case, 40 m fog | 48 | 18 | **−63%** |
  | Only half of app drivers follow the advice | 48 | 27 | **−45%** |
  | Heavy traffic, 1,200 vehicles/h | 64 | 22 | **−65%** |
  | Light traffic, 500 vehicles/h | 29 | 10 | **−66%** |
  | Night, no fog, unlit road | 39 | 11 | **−72%** |
  | Heavy rain, wet road | 71 | 33 | **−54%** |
  | Slow reactions, 2.5 s for every driver | 129 | 105 | **−19%** |

  The weakest case teaches the most. When every driver reacts slowly, the pile-up grows before any app phone reaches the queue. That is why a single staff, patrol or helpline report, which turns the block red at once, matters as much as the phones.
- **The honest limits.** At 10% of vehicles with the app, minor bumps rise (79 against 72), because slowed app cars bunch the traffic behind them, even as severe impacts fall. With phones alone, the first warning waits until an app user reaches the queue, which took 4–7 minutes here. A toll or patrol report, or a helpline call entered in Reporter, turns the block red at once. This is a model, not a field trial: speeds, reaction times and braking are assumptions in `scripts/impact.ts`, and every one can be changed and re-run.

**Load test** (one Node process; a script plays phones that each send a position every 2 s and listen on their own socket; a patrol then reports a stopped vehicle):

| Phones on the corridor | Position replies: 99% within | Time until every phone behind the stop hears it |
|---|---|---|
| 400 | 5 ms | 0.06 s |
| 1,500 | 50 ms | 0.11 s |
| 3,000 | 3.8 s (saturated) | 0.55 s |

The first version recomputed every signal and pushed to every phone on each position. At 1,500 phones, 1 in 100 replies took up to 12 s. Now positions only mark the road "changed", one recompute runs within 150 ms for all of them, and a phone is sent a message only when its own picture changes. Messages fell from 5.5 to 0.2 per phone per second. At 60 km/h, 1,500 phones is one phone every 80 m on both carriageways of the 60 km pilot, all at the same moment. Past that, one process per stretch of road is the next step.

**Security checked:**
- A patrol report without the staff code is refused (403).
- A citizen cannot report a road "clear".
- Two fake citizen ids from one network count as one sender, so they produce only 🟡, never 🔴.

**Where it fails (honestly):**

| Situation | What works | What doesn't, yet |
|---|---|---|
| Night | The cab turns dark after sunset, and every instruction is spoken. Village and school limits drop after dark. In the impact model (unlit road, headlights about 70 m), severe impacts fall 72% with a quarter of vehicles using the app. | Fewer people report at night, so more blocks show grey. Roadside posts and the fog-watch number (40, trucks 30) soften it, but between posts there is still no live data. |
| Rain and dust | Low visibility from any cause uses the same rules. Advised speeds already assume a wet road: 0.35 g braking with a 2.5 s reaction, the AASHTO design value that 90% of drivers exceed on wet pavement (Fambro et al., 2000). In the impact model with heavy rain (about 150 m visibility, wet braking), severe impacts fall 54%. | Waterlogging and aquaplaning are not reported as their own hazard yet; staff report them as a stopped-traffic hazard. |
| Rural two-lane roads | Runs on a real two-way road (Shamli → Muzaffarnagar, from OpenStreetMap) with a tractor (max 25 km/h). GPS works there. | Few cameras or patrols there; it depends on phones, and weak data slows updates. Its school and market zones are examples until a road authority enters the real ones. |
| No network | The app opens offline. It says "signal lost" once, within 20 s. It keeps a danger heard before the drop, with its age, and still gives village and bend limits from the saved map using the last speed. Tested by cutting the network mid-drive. An approved public alert still reaches phones by cell broadcast and SMS. | New hazards cannot reach a phone with no data. The estimated km carries an error bar that grows with time (about 10% of distance with live GPS speed, 25% + 200 m without); past 1.5 km the cab says the position is uncertain, and after 10 minutes it stops guessing. |
| Wrong reports | Medium-trust reports need two senders. A phone counts as its own sender only after it has driven 60 s and 300 m of the road near where it reports; before that it is an anonymous citizen on its network. Two phones moving together count once. | A group with several phones each driven on the road could still fake a slowdown. It takes real driving, and patrol confirmation limits the damage. |
| Driver distraction | One big symbol, no map, tone first, no typing while moving. | **Not yet tested with real drivers in a moving vehicle.** That is the first pilot step. |
| Locked screen | Audio-only mode keeps the page alive with a black screen; public alerts reach locked phones. | A web page cannot run with the screen locked on most phones; a native app is needed. |
| SMS in India | The approved alert goes out as CAP XML to the partner's gateway. | Business SMS to Indian numbers needs DLT registration. In a pilot, the partner (NHAI, a state transport body) sends it under their registration. |

