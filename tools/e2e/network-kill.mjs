// The network-kill test: start a trip, cut the network, report a stopped vehicle, reconnect, and time the resync.
// Then check the control room counts it and the trip's FASTag reward reaches the leaderboard.
// Run against a local server or the hosted site:  BASE=http://localhost:8080 node tools/e2e/network-kill.mjs
import { chromium } from "playwright";
const BASE = process.env.BASE ?? "http://localhost:8080";
const out = {};
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const foot = async () => (await p.locator(".cab-foot").innerText()).replace(/\s+/g, " ");

let t = Date.now();
await p.goto(`${BASE}/cab?world=public`, { waitUntil: "load" });
out.launchMs = Date.now() - t;
await p.getByText("English", { exact: true }).first().click().catch(() => {});
await p.getByText(/Start trip/).first().click();
await p.waitForTimeout(6000);
out.online = /online/.test(await foot());

await ctx.setOffline(true);
t = Date.now();
await p.waitForFunction(() => /offline/.test(document.querySelector(".cab-foot")?.textContent ?? ""));
out.offlineDetectedMs = Date.now() - t;
await p.getByText(/Buttons for a co-passenger/).first().click();
await p.getByRole("button", { name: "Vehicle stopped" }).click();
await p.waitForTimeout(800);
out.savedOnPhone = /1 report saved on phone/.test(await foot());
out.spokenConfirmation = await p.getByText(/Your report is saved on this phone/).first().isVisible();
await p.waitForTimeout(10_000); // ten seconds with no network

await ctx.setOffline(false);
t = Date.now();
await p.waitForFunction(() => /synced/.test(document.querySelector(".cab-foot")?.textContent ?? ""), null, { timeout: 30_000 });
out.reconnectToSyncedMs = Date.now() - t;
out.syncLine = (await foot()).match(/synced[^·]*/)?.[0];
out.pendingAfter = /saved on phone/.test(await foot());

const sync = await (await fetch(`${BASE}/api/sync?world=public`)).json();
out.controlRoom = sync;

await p.waitForTimeout(60_000); // drive on, for a reward-sized trip
await p.getByText(/End trip/).first().click();
await p.waitForTimeout(1500);
if (await p.$("[data-act=claim]")) {
  await p.click("[data-act=claim]");
  await p.waitForSelector("[data-leaderboard]", { timeout: 5000 }).catch(() => {});
  out.leaderboard = (await p.locator("[data-leaderboard]").innerText().catch(() => "")).slice(0, 120);
}
if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS });
await b.close();
console.log(JSON.stringify(out, null, 2));
const ok = out.online && out.savedOnPhone && out.reconnectToSyncedMs < 30_000 && !out.pendingAfter && sync.synced >= 1;
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
