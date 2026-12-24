# RoadSetu: a dumb road, made smart

**जहाँ नज़र रुके, वहाँ सेतु देखे।** *Where your sight ends, Setu sees for you.*

**Baloon National Hackathon 2.0 · Smartify the Physical World · Challenge area 4: Smart Monitoring & Automation** (with 2: Smart Payments)
**Meenakshi Satpathy** · BIT Mesra · individual participant

| | |
|---|---|
| 🌐 **Hosted prototype** | [https://3-109-201-187.sslip.io](https://3-109-201-187.sslip.io) |
| 🎬 **Demo video** | [Watch the 3:49 demo](https://drive.google.com/file/d/10b6eGKHTYq8hIUh_mVe6VGQo1mn32W8o/view?usp=sharing): a live recording of this prototype |
| 🛠️ **Setup instructions** | [Run it yourself](#6-run-it-yourself) · [Deploy on AWS](infra/aws/DEPLOY.md) · [Flash the ESP32 board](hardware/esp32-signboard/README.md) |
| 📚 **Deep dive** | [docs/DETAILS.md](docs/DETAILS.md) · [Evaluation and measured results](docs/EVALUATION.md) · [Evidence and pilot plan](docs/EVIDENCE.md) |

> **Disclosures (Rules 5 and 7).** RoadSetu's core (the block-signal engine, the driver cab, the control room) was **developed by me before this hackathon**, in December 2026. **New in this round** for Baloon: the [smart signboard node](#1-putting-a-brain-on-the-pole-the-smart-signboard) (server protocol, browser node, ESP32 firmware), [pay-per-use fleet billing over UPI](#2-who-pays-fleets-10-paise-at-a-time), [FASTag safe-driving rewards](#3-rewarding-the-careful-driver-fastag-credits), the [offline report queue with resync](#4-when-the-network-dies-the-network-kill-test), the safe-driving leaderboard, and the board monitoring in the control room. **Simulated, and labelled on screen:** the vehicles on the road, the signboard hardware (browser nodes and the Wokwi ESP32 simulator; no board is installed on a real road), and the UPI and FASTag payments (sandboxes: no money moves). Advisory only: road signs and police come first.

---

## A morning on the expressway

It is 6:40 am in December. A truck driver is doing 70 km/h into fog. Ahead of him, out of sight, a car has stopped on the carriageway. The speed sign he passed says **100**: it is painted metal, and it said 100 yesterday at noon too.

That is how most of India's rear-end crashes start. **70.4%** of road deaths are linked to over-speeding; **44,114** people died in rear-end crashes, the largest collision type; **17,015** in fog and mist, up 12.6% in a year (MoRTH, *Road Accidents in India 2025*). On **16 December 2025**, on the Yamuna Expressway, cars and then buses drove into a crash they could not see in fog: 13 people died.

The road already "knows" what is going on. The cars ahead braked; a toll booth saw the fog roll in; a dhaba owner can see 50 m and no more. Nobody tells the truck. The answer today is a **VMS gantry at ₹50–100 lakh each**, at a few points only. Most rural roads will never get one.

**RoadSetu makes the road we already have smart.** Every kilometre gets a live signal, like railway block signals, built from what is already on the road: phones, toll staff, patrols, and roadside posts that send one SMS. The signal reaches the truck driver as **one spoken Hindi sentence in his cab**, on a **smart signboard on the pole**, through his **fleet's tracker**, and as a **public alert** once an officer approves.

![The foggy-morning replay: grey, then the distant warning in Hindi, then red](docs/img/replay.gif)

> **Try it in two minutes:** open the [hosted prototype](https://3-109-201-187.sslip.io) → **Smart Board** (watch three roadside boards step down to a hazard) → **Fleet API** (pay ₹10 by sandbox UPI and get a safe speed) → **Home → Be the driver** (the cab talks to you). Everything simulated is labelled on screen.

## 1. Putting a brain on the pole: the smart signboard

For this hackathon's theme, *Smartify the Physical World*, I started with the most physical thing on a road: the sign.

The painted board stays. Next to it goes a small **ESP32 node** with a display, a 4G link and a solar panel, roughly ₹10,000–15,000 of parts. Every few seconds it asks the server one question: *what is true at my kilometre right now?* It shows the safe speed for cars and for trucks, the same numbers the driver hears in the cab. As the fog thickens or a vehicle stops ahead, the boards along the road step down, one after another.

![Three simulated signboard nodes stepping down towards a hazard, with the node's console](docs/img/board.png)

I made three design choices for real roads, not demos:

- **A protocol a cheap chip can read.** The answer is one line of about 50 bytes, not JSON. It works on 2G or NB-IoT.
- **Fail safe, never stale.** If no fresh answer arrives for 30 seconds, the board blanks its numbers and shows **DRIVE WITH CARE**. A board must never keep showing yesterday's speed.
- **Every board is watched.** Each poll doubles as a heartbeat that says which frame the board is showing. The control room sees every board as 🟢 online, 🟠 stuck on an old frame, or 🔴 offline. On the site you can **cut a board's power** and watch it turn red in the control room.

| | |
|---|---|
| **Protocol** | `GET /api/board?km=140&dir=down&format=txt&node=esp32-km140&shown=<frame>` returns one line: `DANGER\|20\|20\|STOPPED VEHICLE 0.8 KM\|ff4d3d\|2\|9c1e44ab` (state, car km/h, truck km/h, text, RGB colour, seconds to next poll, frame id). About 50 bytes: cheap on 2G or NB-IoT, no JSON parser on the chip. |
| **Fail-safe** | If no fresh reply comes for 30 s, the firmware blanks the numbers and shows **DRIVE WITH CARE**. A board never keeps showing an old speed. |
| **Monitored** | Each poll is a heartbeat that carries the frame the board is showing. **Setu Control** lists every board as 🟢 online, 🟠 stuck on an old frame, or 🔴 offline. Cut a board's power on the page and watch it turn red in the control room. |
| **Firmware** | [`hardware/esp32-signboard/sketch.ino`](hardware/esp32-signboard/sketch.ino): ESP32 + SSD1306 OLED + WS2812 RGB LED. Runs in the free **Wokwi** ESP32 simulator with the included [`diagram.json`](hardware/esp32-signboard/diagram.json). |
| **Try it** | Open **Smart Board** on the site: three nodes start in your browser and run the same protocol as the ESP32. |

![Setu Control: the roadside signboards, online and offline](docs/img/control-boards.png)

## 2. Who pays? Fleets, 10 paise at a time

Hardware on poles needs money every month. Drivers should never pay for a safety warning, so I asked who already wants this data: **fleet operators**. Transporters, bus and school-van companies already track every vehicle. Their tracker can ask RoadSetu for the safe speed at each vehicle's kilometre and warn their own driver. They pay **per answer, in advance, over UPI**, the way India already pays for everything.

![Fleet API: sign up, 402 Payment Required, UPI order and QR, signed callback verified, balance and ledger](docs/img/fleet.png)

The whole flow works end to end on the site:

1. **Sign up** → an API key (`rs_test_…`).
2. **Ask** `GET /api/fleet/speed?key=…&km=127&kind=truck` → with no balance: **`402 Payment Required`**.
3. **Top up**: ₹10 = 100 lookups, ₹50 = 600, ₹100 = 1,300. The server creates a UPI order and a standard `upi://pay` link and QR code.
4. **Pay**: the sandbox gateway plays the bank's part and sends a **signed callback** (HMAC-SHA256) to the webhook. A forged signature is refused; a repeated callback never credits twice.
5. **Use**: each answer takes one lookup; the ledger shows every top-up, lookup and refusal.

At 10 paise a lookup, 300 trucks asking once a minute for 10 hours a day pay about **₹54,000 a month**, enough to run roughly 40 km of road.

**Sandbox, disclosed:** the payee is `roadsetu.sandbox@nopay`, which no bank knows, so no real UPI app can pay it. Going live means swapping the sandbox gateway for a licensed one (Razorpay, Cashfree, PhonePe PG) behind the same webhook.

## 3. Rewarding the careful driver: FASTag credits

Fleets pay; **careful drivers earn**. While you drive, the server keeps its own record of your trip: kilometres, and the share of time you were at or under the advised speed. The phone cannot fake it, because the phone never sends the score. A trip of **2 km or more with 85% or more within the advice earns ₹2 per km, up to ₹50**, credited to the vehicle's **FASTag** with a NETC-style transaction id, once per trip.

![Cab trip report: 2.5 km, 100% within the advised speed, ₹5 credited to the FASTag of UP12AT4471](docs/img/fastag.png)

Careful driving also becomes a game: after claiming, the driver sees their **rank on a safe-driving leaderboard** (vehicle numbers masked, UP12••4471). A fleet can run it as a weekly challenge between its own drivers.

*Sandbox: no money moves. A real version would be funded by insurers or the road authority and paid through an issuer bank's FASTag API.*

## 4. When the network dies: the network-kill test

Highways lose signal exactly where you need it: cuttings, river bridges, long rural stretches. So I asked the judge's question myself: **what happens if I pull the network mid-trip?**

1. **The phone knows at once** (airplane mode, no tower): the screen says *Offline mode* and keeps the saved road map, zone limits and voice.
2. **Reports are saved on the phone, not lost.** "Vehicle stopped", a fog estimate or a camera reading made offline is stored on the device with the **km where it was made** and a checksum, and the driver hears *"Your report is saved on this phone"*. The footer shows **💾 1 report saved on phone, pending**.
3. **Resync in milliseconds** when the network is back: oldest first, each report **once** (the server keeps its id), and the footer shows **✅ synced 1 in 24 ms** (measured in the browser test).

![Network cut: offline mode, the report saved on the phone, pending](docs/img/offline.png)

Back online, the driver hears *"Network is back. Your 1 saved report was sent"*, and the report buttons wait while sending, so nobody taps twice. The control room counts every late report: synced, dropped as too old, or ignored as a duplicate.

![Setu Control: offline sync counts and the safe-driving leaderboard](docs/img/control-sync.png)

**Measured, not claimed** (scripted test [`tools/e2e/network-kill.mjs`](tools/e2e/network-kill.mjs), local server): network loss shown in **39 ms**, report applied **45 ms** after reconnecting, **0** left pending. Full results, a PACMAD usability checklist and the trade-offs table: [docs/EVALUATION.md](docs/EVALUATION.md).

**Guards, so a late report cannot mislead the drivers behind:** the server applies it at its own km only if it is **under 10 minutes old** and **within 5 km** of where the vehicle is now; anything older is dropped and shown as dropped. A damaged entry (checksum mismatch) is never sent.

**The trade-off I chose, stated plainly:** signals flow one way (server → road), and every report is an *append* (a new reading), never an edit of shared data. So there are no write conflicts to merge, and a queue with ids is enough; heavier sync machinery (CRDTs) would add complexity for no gain here. And I chose **availability over freshness**: offline, the cab keeps advising from the saved map and says how old its data is, rather than going silent.

## 5. The engine underneath (built before this hackathon)

The board, the payments, the rewards and the offline queue all sit on a system I had already built: the signal engine, the driver's cab and the control room.

| Screen | What it does |
|---|---|
| **Setu Cab** (driver) | One spoken sentence per change, in Hindi, English, Punjabi or Bengali; separate speeds for cars and trucks; a 500 m → 200 m → in-zone countdown before markets and schools; a "virtual tail-light" for an unlit tractor found from the braking of the cars ahead; the phone camera measures fog in metres. Works offline on the saved road map. |
| **Setu Control** (road authority) | 1 km block strip, trust levels and expiry on every report, an SOP checklist before any public alert, speed hotspots with the matching low-cost fix, four AI agents that can only **lower** a speed, never raise it, and now the **roadside boards**. |
| **Setu Reporter** and **roadside posts** | A dhaba, a school gate or a petrol pump sends one SMS (`DHUND 50`, `SAFE TRUCK`); toll staff and patrols report with a staff code. |
| **Setu Feed** | An open JSON feed and CAP 1.2 public alerts (the format of India's SACHET system). |

| In the cab | In the control room |
|---|---|
| ![Cab at night: slow vehicle ahead in the dark, 700 m](docs/img/cab-tractor.png) | ![Setu Control](docs/img/control.png) |

| In the cab | In the control room |
|---|---|
| ![Cab at night: slow vehicle ahead in the dark, 700 m](docs/img/cab-tractor.png) | ![Setu Control](docs/img/control.png) |

**How it decides, and why you can trust it.** A low-trust report needs a second, independent sender. Every report expires. With no fresh data a block turns **grey, never green**: silence is not safety. The speeds come from stopping-sight physics (a car or truck must be able to stop within what can be seen), not from AI. The AI reads weather and people's words, places the hazard and proposes; a person approves anything public.

```
 Physical world            Server (Node, TypeScript)              Outputs
 ─────────────             ─────────────────────────              ───────
 phones (GPS, camera) ─┐   trust + expiry → 1 km block signals ┌─ cab voice and screen
 toll staff, patrol  ──┼─▶ stopping-sight speed per vehicle  ──┼─ ESP32 signboard nodes  ◀─ heartbeat
 roadside posts (SMS) ─┘   AI agents propose, guard checks     ├─ fleet API (UPI, pay per use)
                           officer approves public alerts      └─ CAP 1.2 alert, open feed
```

## 6. Run it yourself

You need **Node 20 or later**.

```bash
git clone https://github.com/meenakshisatpathy20-del/baloon-road-setu.git
```

```bash
cd baloon-road-setu && npm install && npm run local
```

Open <http://localhost:8080>. Then:

1. **Smart Board**: three signboard nodes start. Press **⏻ Cut power** on one.
2. **Setu Control**: the *Roadside signboards* card shows two online and one offline.
3. **Fleet API**: get a key → ask a speed (402) → buy ₹10 → **Approve in UPI app (simulated)** → ask again (200, 99 left).
4. **Home → Rural road at night → Be the driver**: the cab warns of the unlit tractor in Hindi. Drive 2 km or more, press **End trip**, and credit the reward to a FASTag.

Run the tests (all pass, including the new board, payment, reward and sync tests in [`apps/server/test/devices.test.ts`](apps/server/test/devices.test.ts)):

```bash
npm test
```

The network-kill test, in a real browser (needs Playwright):

```bash
BASE=http://localhost:8080 node tools/e2e/network-kill.mjs
```

**The ESP32 board in Wokwi:** see [`hardware/esp32-signboard/README.md`](hardware/esp32-signboard/README.md).

**Deploy** (one server, HTTPS, about 10 minutes). The hosted prototype runs on **AWS EC2** in Mumbai, from AWS CloudShell:

```bash
bash infra/aws/deploy.sh
```

Details: [`infra/aws/DEPLOY.md`](infra/aws/DEPLOY.md). The same server also deploys on Azure: [`infra/azure/DEPLOY.md`](infra/azure/DEPLOY.md). Without a language model every feature still works: the rules write the text.

## 7. API reference (new endpoints)

| Endpoint | Purpose |
|---|---|
| `GET /api/board?world&km&dir[&format=txt][&node&shown&hw&rssi&up]` | What a signboard at this km shows; with `node`, also its heartbeat |
| `GET /api/boards?world` | Every board with its health (ok, stale, offline) |
| `POST /api/fleet/signup {name}` | A fleet account and API key |
| `POST /api/fleet/order {key, rupees}` | A UPI order with its `upi://pay` link |
| `POST /api/fleet/pay {orderId, outcome}` | Sandbox gateway: approve or decline, then the signed callback |
| `POST /api/fleet/webhook` (header `X-Signature`) | The webhook: verifies the HMAC, credits once |
| `GET /api/fleet/speed?key&world&km&dir&kind&vehicle` | Pay-per-use safe speed; `402` when the balance is empty |
| `GET /api/fleet/account?key` | Balance, orders and ledger |
| `GET /api/rewards/trip?world&vehicleId` | The server's safe-driving record of one trip and its reward |
| `POST /api/rewards/claim {world, vehicleId, vrn}` | Credits the reward to that vehicle's FASTag, once (sandbox) |
| `GET /api/rewards/leaderboard[?vrn]` | Safe-driving ranking, numbers masked; with `vrn`, that vehicle's rank |
| `POST /api/voice {…, queued, queueId, km, agoS}` | A report saved offline, applied once at its own km if recent and plausible |
| `GET /api/sync?world` | Offline reports synced, dropped and duplicated |

## 8. Can this work for real?

- **No big build-out to start.** Phones, SMS and existing toll staff are the sensors; boards go where they matter most.
- **One board node:** ESP32 module ≈ ₹400, 4G modem ≈ ₹1,200, LED matrix and driver ≈ ₹4,000–8,000, solar panel and battery ≈ ₹3,000. About **₹10,000–15,000 per board**, against **₹50–100 lakh for a VMS gantry**. Rough market prices, not a tender.
- **Server:** one small cloud server runs a whole district's roads; about ₹120 per km per month with the AI included (measured; see [EVIDENCE.md](docs/EVIDENCE.md)). The hosted prototype runs on one AWS server in Mumbai.
- **It pays for itself:** fleet lookups at 10 paise cover the servers and boards (section 2).
- **It scales** to any road with an OpenStreetMap line, with one rule everywhere, so the cab, the board and the fleet API never disagree.

**Evidence that the idea works.** Published trials of fog speed advice with gantries: on the Dutch A16, speeds fell by 8–10 km/h; on I-77 in Virginia, low-visibility crashes fell to under half. RoadSetu's own impact figure (−63% severe rear-end impacts with 1 vehicle in 4 on the app) is **from simulation**; a field pilot comes next. See [docs/EVIDENCE.md](docs/EVIDENCE.md).

## 9. What is not done yet, honestly

- No board is installed on a road yet. The ESP32 firmware is written for the Wokwi simulator and standard parts, and has not been flashed on a physical board.
- The UPI and FASTag flows are sandboxes; real money needs a licensed payment gateway and a FASTag issuer bank.
- Fleet balances, FASTag wallets and the board list live in memory and reset when the server restarts.
- Vehicles on the road are simulated; with few real users, the signal leans on toll staff, patrols and roadside posts.

**Next:** flash two real boards, put them at a known fog stretch with one toll plaza, and run a winter pilot with one school-van fleet paying through a live gateway.

## Credits and licence

- **Built by** Meenakshi Satpathy, solo. Open-source tools and APIs, with thanks:
- **Map data:** © OpenStreetMap contributors (ODbL 1.0), via Nominatim and Overpass. The expressway line as published at github.com/Suyash2527/Fog-Crash_Shiled.
- **Data:** MoRTH, YEIDA, Iowa Environmental Mesonet (airport weather), aviationweather.gov.
- **Models:** Qwen 2.5 (Apache 2.0) with Ollama (MIT) on our server; GPT-4.1-mini on Azure OpenAI as an option.
- **Software:** Node.js, TypeScript, React, Vite, three.js, ws, qrcode, vitest, Playwright, scikit-learn, Caddy.
- **Hardware libraries:** Arduino-ESP32, Adafruit SSD1306, Adafruit GFX, Adafruit NeoPixel; simulator: Wokwi.
- **Standards:** UPI deep links (NPCI), OASIS CAP 1.2, IRC road codes. **Fonts:** Noto (SIL OFL). **Hosting:** Amazon Web Services (EC2), sslip.io; Microsoft Azure also supported.

MIT licence: see [LICENSE](LICENSE).
