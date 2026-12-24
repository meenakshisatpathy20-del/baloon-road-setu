# RoadSetu: a dumb road, made smart

**जहाँ नज़र रुके, वहाँ सेतु देखे।** *Where your sight ends, Setu sees for you.*

**Baloon National Hackathon 2.0 · Smartify the Physical World · Challenge area 4: Smart Monitoring & Automation** (with 2: Smart Payments)
**Meenakshi Satpathy** · BIT Mesra · individual participant

| | |
|---|---|
| 🌐 **Hosted prototype** | [https://13-203-229-251.sslip.io](https://13-203-229-251.sslip.io) |
| 🎬 **Demo video** | *(link added at submission)* |
| 🛠️ **Setup instructions** | [Run it yourself](#5-run-it-yourself) · [Deploy on AWS](infra/aws/DEPLOY.md) · [Flash the ESP32 board](hardware/esp32-signboard/README.md) |
| 📚 **Deep dive** | [docs/DETAILS.md](docs/DETAILS.md) · [Evidence and pilot plan](docs/EVIDENCE.md) |

> **Disclosures (Rules 5 and 7).** RoadSetu's core (the block-signal engine, the driver cab, the control room) was **developed by me before this hackathon**, in December 2026. **New in this round** for Baloon: the [smart signboard node](#2-the-physical-device-a-smart-signboard-node) (server protocol, browser node, ESP32 firmware), [pay-per-use fleet billing over UPI](#3-smart-payments-fleets-pay-10-paise-per-live-speed), [FASTag safe-driving rewards](#safe-driving-rewards-to-fastag-new), the [offline report queue with resync](#works-with-no-network-the-network-kill-test-new), and the board monitoring in the control room. **Simulated, and labelled on screen:** the vehicles on the road, the signboard hardware (browser nodes and the Wokwi ESP32 simulator; no board is installed on a real road), and the UPI and FASTag payments (sandboxes: no money moves). Advisory only: road signs and police come first.

---

## 1. The problem: road infrastructure is passive

A speed sign is a piece of painted metal. It shows one number all year. But the safe speed on a rural road changes every kilometre: a tractor with no tail-lights at night, a stopped truck in fog, a market spilling onto the road, a school gate at 7 am. Nobody behind the first crash is told.

- **70.4%** of India's road deaths are linked to over-speeding; **44,114** died in rear-end crashes, the largest collision type; **17,015** in fog and mist, up 12.6% in a year (MoRTH, *Road Accidents in India 2025*).
- On **16 December 2025**, on the Yamuna Expressway, cars and then buses drove into a crash they could not see in fog: 13 people died.
- The fix today is a **VMS gantry at ₹50–100 lakh each**, at a few points only. Most rural roads will never get one.

**RoadSetu makes the existing road smart instead:** every 1 km gets a live signal, like railway block signals, built from what is already on the road (phones, toll staff, patrols, roadside posts that send one SMS). The signal reaches drivers by **voice inside the cab**, on **smart signboards** on the pole, to **fleet trackers through a paid API**, and to every phone as a **public alert** once an officer approves.

![The foggy-morning replay: grey, then the distant warning in Hindi, then red](docs/img/replay.gif)

## 2. The physical device: a smart signboard node

The painted board stays on its pole. Next to it goes a small **ESP32 node** with a display, a 4G link and a solar panel. Every few seconds it asks the server what is true **now** at its kilometre and shows the safe speed for cars and trucks: the same number the driver hears in the cab.

![Three simulated signboard nodes stepping down towards a hazard, with the node's console](docs/img/board.png)

| | |
|---|---|
| **Protocol** | `GET /api/board?km=140&dir=down&format=txt&node=esp32-km140&shown=<frame>` returns one line: `DANGER\|20\|20\|STOPPED VEHICLE 0.8 KM\|ff4d3d\|2\|9c1e44ab` (state, car km/h, truck km/h, text, RGB colour, seconds to next poll, frame id). About 50 bytes: cheap on 2G or NB-IoT, no JSON parser on the chip. |
| **Fail-safe** | If no fresh reply comes for 30 s, the firmware blanks the numbers and shows **DRIVE WITH CARE**. A board never keeps showing an old speed. |
| **Monitored** | Each poll is a heartbeat that carries the frame the board is showing. **Setu Control** lists every board as 🟢 online, 🟠 stuck on an old frame, or 🔴 offline. Cut a board's power on the page and watch it turn red in the control room. |
| **Firmware** | [`hardware/esp32-signboard/sketch.ino`](hardware/esp32-signboard/sketch.ino): ESP32 + SSD1306 OLED + WS2812 RGB LED. Runs in the free **Wokwi** ESP32 simulator with the included [`diagram.json`](hardware/esp32-signboard/diagram.json). |
| **Try it** | Open **Smart Board** on the site: three nodes start in your browser and run the same protocol as the ESP32. |

![Setu Control: the roadside signboards, online and offline](docs/img/control-boards.png)

## 3. Smart payments: fleets pay 10 paise per live speed

Drivers never pay. **Fleet operators** (transporters, bus and school-van companies) already track every vehicle. Their tracker asks RoadSetu for the safe speed at each vehicle's kilometre and warns its own driver. They pay **per answer, in advance, over UPI**.

![Fleet API: sign up, 402 Payment Required, UPI order and QR, signed callback verified, balance and ledger](docs/img/fleet.png)

1. **Sign up** → an API key (`rs_test_…`).
2. **Ask** `GET /api/fleet/speed?key=…&km=127&kind=truck` → with no balance: **`402 Payment Required`**.
3. **Top up**: ₹10 = 100 lookups, ₹50 = 600, ₹100 = 1,300. The server creates a UPI order and a standard `upi://pay` link and QR code.
4. **Pay**: the sandbox gateway plays the bank's part and sends a **signed callback** (HMAC-SHA256) to the webhook. A forged signature is refused; a repeated callback never credits twice.
5. **Use**: each answer takes one lookup; the ledger shows every top-up, lookup and refusal.

**Sandbox, disclosed:** the payee is `roadsetu.sandbox@nopay`, which no bank knows, so no real UPI app can pay it. Going live means swapping the sandbox gateway for a licensed one (Razorpay, Cashfree, PhonePe PG) behind the same webhook.

### Safe-driving rewards to FASTag (new)

Fleets pay; **careful drivers earn**. At the end of a trip the cab shows the **server's own record** of that phone (the phone cannot claim it): km driven and the share of time at or under the advised speed. A trip of **2 km or more with 85% or more within the advice earns ₹2 per km, up to ₹50**, credited to the vehicle's **FASTag** with a NETC-style transaction id, once per trip.

![Cab trip report: 2.5 km, 100% within the advised speed, ₹5 credited to the FASTag of UP12AT4471](docs/img/fastag.png)

*Sandbox: no money moves. A real version would be funded by insurers or the road authority and paid through an issuer bank's FASTag API.* Endpoints: `GET /api/rewards/trip?world&vehicleId`, `POST /api/rewards/claim {world, vehicleId, vrn}`, `GET /api/rewards/wallet?vrn`.

### Works with no network: the network-kill test (new)

Highways lose signal for minutes. The cab is **offline-first**:

1. **The phone knows at once** (airplane mode, no tower): the screen says *Offline mode* and keeps the saved road map, zone limits and voice.
2. **Reports are saved on the phone, not lost.** "Vehicle stopped", a fog estimate or a camera reading made offline is stored on the device with the **km where it was made** and a checksum, and the driver hears *"Your report is saved on this phone"*. The footer shows **💾 1 report saved on phone, pending**.
3. **Resync in milliseconds** when the network is back: oldest first, each report **once** (the server keeps its id), and the footer shows **✅ synced 1 in 24 ms** (measured in the browser test).

![Network cut: offline mode, the report saved on the phone, pending](docs/img/offline.png)

**Guards, so a delayed report cannot mislead drivers behind:** the server applies it at its own km only if it is **under 10 minutes old** and **within 5 km** of where the vehicle is now; anything older is dropped and counted as dropped on screen. A damaged entry (checksum mismatch) is never sent.

**Trade-off, stated plainly:** signals flow one way (server → road), and every report is an *append* (a new reading), never an edit of shared data. So there are no write conflicts to merge, and a simple queue with ids is enough; heavier sync machinery (CRDTs) would add complexity for no gain here. We chose **availability over freshness**: offline, the cab keeps advising from the saved map and says how old its data is, rather than going silent.

## 4. The rest of the system (previously developed)

| Screen | What it does |
|---|---|
| **Setu Cab** (driver) | One spoken sentence per change, in Hindi, English, Punjabi or Bengali; separate speeds for cars and trucks; a 500 m → 200 m → in-zone countdown before markets and schools; a "virtual tail-light" for an unlit tractor found from the braking of the cars ahead; the phone camera measures fog in metres. Works offline on the saved road map. |
| **Setu Control** (road authority) | 1 km block strip, trust levels and expiry on every report, an SOP checklist before any public alert, speed hotspots with the matching low-cost fix, four AI agents that can only **lower** a speed, never raise it, and now the **roadside boards**. |
| **Setu Reporter** and **roadside posts** | A dhaba, a school gate or a petrol pump sends one SMS (`DHUND 50`, `SAFE TRUCK`); toll staff and patrols report with a staff code. |
| **Setu Feed** | An open JSON feed and CAP 1.2 public alerts (the format of India's SACHET system). |

| In the cab | In the control room |
|---|---|
| ![Cab at night: slow vehicle ahead in the dark, 700 m](docs/img/cab-tractor.png) | ![Setu Control](docs/img/control.png) |

**How it decides.** A low-trust report needs a second independent sender; every report expires; with no fresh data a block turns **grey, never green**. Speeds come from stopping-sight physics (a car or truck must stop within what can be seen), not from AI. The AI reads weather and people's words, places the hazard and proposes; a person approves anything public.

```
 Physical world            Server (Node, TypeScript)              Outputs
 ─────────────             ─────────────────────────              ───────
 phones (GPS, camera) ─┐   trust + expiry → 1 km block signals ┌─ cab voice and screen
 toll staff, patrol  ──┼─▶ stopping-sight speed per vehicle  ──┼─ ESP32 signboard nodes  ◀─ heartbeat
 roadside posts (SMS) ─┘   AI agents propose, guard checks     ├─ fleet API (UPI, pay per use)
                           officer approves public alerts      └─ CAP 1.2 alert, open feed
```

## 5. Run it yourself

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

Run the tests (all pass, including the new board and payment tests in [`apps/server/test/devices.test.ts`](apps/server/test/devices.test.ts)):

```bash
npm test
```

**The ESP32 board in Wokwi:** see [`hardware/esp32-signboard/README.md`](hardware/esp32-signboard/README.md).

**Deploy** (one server, HTTPS, about 10 minutes). The hosted prototype runs on **AWS EC2** in Mumbai, from AWS CloudShell:

```bash
bash infra/aws/deploy.sh
```

Details: [`infra/aws/DEPLOY.md`](infra/aws/DEPLOY.md). The same server also deploys on Azure: [`infra/azure/DEPLOY.md`](infra/azure/DEPLOY.md). Without a language model every feature still works: the rules write the text.

## 6. API reference (new endpoints)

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

## 7. Feasibility, scale and cost

- **No new roadside build-out needed** to start: phones, SMS and existing toll staff are the sensors. Boards are added where they matter most.
- **One board node:** ESP32 module ≈ ₹400, 4G modem ≈ ₹1,200, LED matrix and driver ≈ ₹4,000–8,000, solar panel and battery ≈ ₹3,000. Roughly **₹10,000–15,000 per board**, against **₹50–100 lakh for a VMS gantry**. Rough market prices, not a tender.
- **Server:** one Azure VM runs a whole district's roads; about ₹120 per km per month with the AI included (measured; see [EVIDENCE.md](docs/EVIDENCE.md)).
- **Revenue that pays for it:** at 10 paise a lookup, 300 fleet trucks asking once a minute for 10 hours a day pay about ₹54,000 a month, enough for roughly 40 km of road.
- **Scales** to any road with an OpenStreetMap line; one rule everywhere, so the cab, the board and the fleet API never disagree.

**Real-world evidence.** Published trials of the same idea with gantries: on the Dutch A16, fog speed advice cut speeds by 8–10 km/h; on I-77 in Virginia, low-visibility crashes fell to under half. RoadSetu's own impact figures (−63% severe rear-end impacts with 1 vehicle in 4 on the app) are **from simulation**; a field pilot comes next. See [docs/EVIDENCE.md](docs/EVIDENCE.md).

## 8. Limits, honestly

- No board is installed on a road yet; the ESP32 firmware is written for the Wokwi simulator and standard parts, and has not been flashed on a physical board.
- The UPI and FASTag flows are sandboxes; a licensed payment gateway and a FASTag issuer bank are needed for real money.
- The fleet balances, FASTag wallets and board list live in memory and reset when the server restarts.
- Vehicles on the road are simulated; with few real users, the signal relies on toll staff, patrols and roadside posts.

## Credits and licence

- **Built by** Meenakshi Satpathy, solo. Open-source tools and APIs, with thanks:
- **Map data:** © OpenStreetMap contributors (ODbL 1.0), via Nominatim and Overpass. The expressway line as published at github.com/Suyash2527/Fog-Crash_Shiled.
- **Data:** MoRTH, YEIDA, Iowa Environmental Mesonet (airport weather), aviationweather.gov.
- **Models:** Qwen 2.5 (Apache 2.0) with Ollama (MIT) on our server; GPT-4.1-mini on Azure OpenAI as an option.
- **Software:** Node.js, TypeScript, React, Vite, three.js, ws, qrcode, vitest, Playwright, scikit-learn, Caddy.
- **Hardware libraries:** Arduino-ESP32, Adafruit SSD1306, Adafruit GFX, Adafruit NeoPixel; simulator: Wokwi.
- **Standards:** UPI deep links (NPCI), OASIS CAP 1.2, IRC road codes. **Fonts:** Noto (SIL OFL). **Hosting:** Amazon Web Services (EC2), sslip.io; Microsoft Azure also supported.

MIT licence: see [LICENSE](LICENSE).
