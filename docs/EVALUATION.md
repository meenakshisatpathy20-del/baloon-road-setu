# How RoadSetu was evaluated

What we measured, how, and what we have **not** measured yet. Every number here comes from a script in this repo that anyone can rerun; none comes from a field trial.

## 1. Automated tests

| Suite | What it covers | Result |
|---|---|---|
| `npm test` (vitest) | Signal engine, trust and expiry, stopping-sight speeds, signboard protocol and health, UPI order → signed callback → credit once, forged signature refused, FASTag reward rules, leaderboard masking, offline-sync counters | **all pass** |
| `tools/e2e/network-kill.mjs` (Playwright) | The scripted network-loss scenario below, end to end in a real browser | **PASS** |

## 2. The network-kill scenario (scripted, repeatable)

```bash
BASE=http://localhost:8080 node tools/e2e/network-kill.mjs
```

Start a trip → cut the network → tap **Vehicle stopped** → stay offline 10 s → reconnect → drive on → end the trip and claim the FASTag reward.

| Measure | Result (local server, headless Chromium) | Target |
|---|---|---|
| Cab page load | **85 ms** | < 5 s |
| Network loss shown on screen | **39 ms** after the cut | at once |
| Report kept while offline | saved on the phone, with a spoken and on-screen confirmation | never lost |
| Reconnect → report applied | **36–45 ms**; the resync itself 24 ms | < 2 s |
| Reports left pending after resync | **0** | 0 |
| Control room | 1 synced, 0 dropped, 0 duplicates, 11 s offline | counted once |
| Trip reward and leaderboard | ₹ credited, rank shown | works |

Over the hosted site, add the network round trip to the Mumbai server.

## 3. Usability against PACMAD (self-assessment, no user study yet)

PACMAD is a usability model for mobile apps (Harrison, Flood and Duce, 2013). We use its attributes, plus cognitive load, as a checklist. **These are design checks by the developer, not results from users.**

| Attribute | How the design addresses it | How we will measure it in the pilot |
|---|---|---|
| **Effectiveness** | One spoken sentence per change; car and truck speeds shown separately | % of warnings acted on (speed drop within 300 m) |
| **Efficiency** | No taps needed while moving; voice and big buttons | Taps per trip; time to report a hazard |
| **Satisfaction** | Rewards for careful driving; Hindi first | Post-trip 👍/👎 (already in the cab) |
| **Learnability** | A 2-minute demo drive; one screen | First-trip completion without help |
| **Memorability** | Same colours and words on cab, board and control room | Return users after a week |
| **Errors** | Grey (never green) with no data; offline queue cannot double-count | Wrong or stale warnings reported |
| **Cognitive load** | Advisory only; nothing to read while driving; offline state said aloud | Short NASA-TLX with 10 drivers |

## 4. Trade-offs we chose

| Trade-off | Our choice | Why |
|---|---|---|
| Freshness vs availability | **Availability**: offline, keep advising from the saved map and say how old it is | Silence is worse than a dated, labelled warning |
| Simple queue vs CRDT sync | **Append-only queue with ids** | Reports never edit shared data, so there is nothing to merge |
| Late reports vs safety | Applied only if < 10 min old and < 5 km away | A stale hazard misleads drivers behind |
| Privacy vs engagement | Leaderboard shows masked numbers (UP12••4471); the offline queue holds only km, type and time | No names or phone numbers leave the phone |
| Distraction vs features | Voice first; reports by voice or one big button | A driving app must not ask for attention |

## 5. Not measured yet

- Real drivers on a real road (planned: a winter pilot with one school-van fleet).
- Battery drain over a full shift; behaviour on 2G.
- The ESP32 firmware on a physical board (written for the Wokwi simulator, not flashed).
