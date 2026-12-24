# Evidence, cost-benefit and the pilot plan

RoadSetu has not yet been tested on a real road with real drivers. This page sets out what can be known without a trial, and how a trial would settle the rest. Every number below is either **published elsewhere** (with its source), **measured by us** in the repository, or **an estimate**, labelled as one.

## 1. Does the idea work? What published field studies show

RoadSetu rests on three links. Each has already been measured on real roads, with roadside hardware instead of a phone.

| Link | What was measured, where | Source |
|---|---|---|
| **Lower speed → fewer deaths** | Fatal crashes change roughly with the **4th power of mean speed** (Nilsson's power model). A meta-analysis of 98 studies (460 estimates) agrees, and the model holds best on **rural highways and freeways**, RoadSetu's roads. | Nilsson 2004; Elvik 2009, TØI report 1034; Cameron & Elvik 2010 ([summary](https://fsr.eui.eu/wp-content/uploads/2020/12/2020-10-08-speed_input_paper.pdf), [SWOV](https://swov.nl/en/publicatie/updated-estimates-relationship-between-speed-and-road-safety-aggregate-and-individual)) |
| **Fog speed advice slows drivers** | A16 motorway, Netherlands: the fog signalling system cut speeds in fog by **8–10 km/h**. In extreme fog, compliance dropped. | [US DOT ITS knowledge base](https://www.itskrs.its.dot.gov/2000-b00022) |
| **…and cuts crashes** | I-77, Virginia: crash rates in low visibility fell to **less than half** of the rate before the fog speed limits (the authors note limited data). I-75, Tennessee: **one** fog-related crash from 1994, when the warning system was installed, to 2003. | [Virginia Transportation Research Council 19-R6](https://vtrc.virginia.gov/reports/all-reports/19-r6/); [US DOT best practice](https://www.itskrs.its.dot.gov/2008-b00531) |
| **In-vehicle speed help reduces speeding** | New York City's fleet pilot of in-vehicle speed assistance: time spent speeding fell by up to **77%** on 50 mph roads. That system limited speed; RoadSetu only advises, so expect less. | [NYC DCAS evaluation, 2024](https://www.nyc.gov/assets/dcas/downloads/pdf/fleet/nyc-intelligent-speed-assistance-pilot-evaluation-2024-oct.pdf) |

**What is new in RoadSetu:** those systems needed gantries, sensors and fibre on every kilometre. RoadSetu delivers the same advice through the driver's phone, a basic-phone SMS and existing roadside staff, so it reaches roads that will never get a gantry.

### What that implies, as an estimate

Take the weakest of these results: the A16's 8 km/h drop in fog. If RoadSetu achieves only that, from 60 to 52 km/h, the power model gives (52/60)⁴ ≈ 0.56: **about 44% lower fatal-crash risk for those drivers in fog**.

This is an estimate built from published effects, not a RoadSetu measurement. Our own simulator (README §6) points the same way: −63% severe rear-end impacts at 25% adoption. It is a model as well.

## 2. What we measured without a road trial

| Check | Result | Where |
|---|---|---|
| Automated tests, including abuse cases | **202 passing** | `npm test` |
| Fog forecaster on 2 winters it never saw (4,895 real airport reports, 149 onsets) | AUC **0.96**, 85% of onsets caught, **62% fewer false alarms** than the old rule | [`apps/server/ml`](../apps/server/ml) |
| AI agents against fixed cases, each run 3 times | **32/34 right vs 19/34 for rules alone**, 3/3 real incidents rebuilt, **0 unsafe speeds** reached a driver | [`/scorecard`](https://roadsetu-baloon.indiasouthcentral.cloudapp.azure.com/scorecard) |
| The real road | Both road lines, bends and mandis from OpenStreetMap; 0 of the 225 road segments mapped as lit, so the cab assumes darkness | [`osm-zones.ts`](../apps/server/scripts/osm-zones.ts), [`osm-lit.ts`](../apps/server/scripts/osm-lit.ts) |
| Real phone | GPS matched to the road line, Hindi voice, vibration and camera work in a phone browser | README §4 |
| AI cost per run | **2,845 input + 424 output tokens** per Crew run, measured on Azure | [`crew-tokens.ts`](../apps/server/scripts/crew-tokens.ts) |

## 3. Cost-benefit

| Item | Amount | Basis |
|---|---|---|
| Server (one Azure VM, both roads, 100 km) | ≈ ₹111 per km per month | README §5; check the Azure calculator for today's price |
| AI agents (GPT-4.1-mini, a Crew run every 15 min, both roads) | ≈ ₹10 per km per month | measured tokens × $0.44 / $1.76 per million tokens |
| **Total running cost** | **≈ ₹120 per km per month** | ≈ ₹58,000 a year for a 40 km pilot road |
| One VMS gantry (the hardware route) | ₹50–100 lakh, one site | rough range, not a tender |
| Economic loss of one road death in India | ≈ ₹91 lakh | IIT Delhi study, quoted by the Government of India ([source](https://www.policycircle.org/opinion/road-safety-a-fiscal-imperative/)) |

**Break-even:** a 40 km road costs about ₹58,000 a year to run. Preventing **one death** on it pays for about **150 years** of running; preventing one serious injury pays for several years.

## 4. The pilot that would prove it

**Where:** the 40 km Shamli–Muzaffarnagar road, with UP PWD. A comparison road nearby gets no RoadSetu.
**When:** one fog season, December to February.

| Weeks | What happens |
|---|---|
| 1–4 | Register 10–15 roadside posts (dhabas, panchayat offices, petrol pumps) and the PWD patrol vehicle. Enter the real school and market zones. Calibrate the camera fog meter against a visibility meter on foggy mornings. Start the SMS sender registration (DLT). |
| 5–16 | Live season. Drivers join through transport unions, school-van owners and the toll-free number. An officer approves every public alert under the SOP. |
| 17–20 | Compare with the comparison road and with last winter. Publish the results. |

**What we measure, and what counts as success**

| Measure | How | Target |
|---|---|---|
| Speed in fog and at night, per block | Opt-in phones: mean speed against the advice | ≥ 5 km/h lower than on the comparison road |
| Following the advice | Share of time within 5 km/h of the advised speed | ≥ 60% of app users |
| Warning time | From the first report to the driver's warning | median under 60 s |
| False alerts | Red or yellow blocks a patrol could not confirm | under 1 in 10 |
| Crashes | iRAD/eDAR records for both roads, this winter against the last three | tracked, not a pass mark: one season is too short |
| Drivers' view | Did the warning help? Asked after each trip, in the cab | ≥ 70% say yes |

## 5. How it fits what India already runs

| System | What RoadSetu does with it |
|---|---|
| **SACHET** (NDMA's public alert platform, CAP format) | RoadSetu's approved alerts are already CAP 1.2, so a state can forward them to SACHET. |
| **iRAD / eDAR** (MoRTH crash database) | It supplies the before-and-after crash outcomes for the pilot and later deployments. |
| **Rajmargyatra** (NHAI's highway app) | It could show the same block speeds; RoadSetu's web API is open. |
| **DLT** (TRAI SMS sender registration) | It is needed before real SMS posts and SAFE replies go live; the gateway plugs into `POST /api/sms/inbound`. |
| **Existing staff** | Toll staff and patrols become the high-trust reporters; panchayat posts cover rural roads. No new hardware is needed. |

**Who pays:** the road owner (NHAI, a state PWD or an expressway authority) from its road safety budget. At ≈ ₹120 per km per month this is about 0.5% of the ₹23,720 per km per month that highway ATMS operations and maintenance already cost (NHAI benchmark, README §5).

**Risks:**

| Risk | How we handle it |
|---|---|
| Too few drivers use the app | Basic-phone SMS posts and patrols still set the blocks; the roadside boards and public alerts reach everyone else. |
| Drivers ignore the advice | Hotspot cards send a speed gun to the exact km and minutes. |
| A wrong red or green block | The trust rules, the 20-minute evidence expiry and the officer's approval for public alerts. |
