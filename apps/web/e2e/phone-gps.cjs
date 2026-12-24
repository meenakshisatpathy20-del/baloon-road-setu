/**
 * Phone GPS end to end, with an emulated Pixel 7 and fake GPS fixes on the real road line:
 * join as a truck, be placed at km 127 (Baldeo, Mathura), drive west towards Noida, leave the road,
 * end the trip and answer the trip question; then check the answer reached Setu Control.
 * Start the server first (npm run local), then: node apps/web/e2e/phone-gps.cjs
 */
const path = require("path");
const os = require("os");
const { chromium, devices } = require("playwright");
const road = require(path.join(__dirname, "../../server/road/yamuna-osm.json")).coords;
const B = process.env.BASE ?? "http://localhost:8080";
const OUT = os.tmpdir();

(async () => {
  const br = await chromium.launch();
  const ctx = await br.newContext({ ...devices["Pixel 7"], geolocation: { latitude: 27.394141, longitude: 77.816949, accuracy: 10 }, permissions: ["geolocation"] });
  const errors = [];
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const before = (await (await fetch(`${B}/api/state`)).json()).realUse.gps.trips;
  await page.goto(`${B}/cab`);
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: /Truck/ }).first().click();
  await page.getByRole("button", { name: /Real drive/ }).click();
  await page.getByRole("button", { name: /Start/ }).last().click();
  await page.waitForTimeout(3000);
  const head = async () => (await page.locator("body").innerText()).split("\n").slice(0, 2).join(" ");
  const at = await head();
  console.log("at Baldeo:", at);
  // Drive west, towards Noida, along the real centreline: one fix a second.
  for (let i = 326; i > 316; i--)
    for (let k = 0; k < 4; k++) {
      const a = road[i], b = road[i - 1], t = k / 4;
      await ctx.setGeolocation({ latitude: a[1] + (b[1] - a[1]) * t, longitude: a[0] + (b[0] - a[0]) * t, accuracy: 10 });
      await page.waitForTimeout(1000);
    }
  const after = await head();
  console.log("after driving west:", after);
  await page.screenshot({ path: path.join(OUT, "roadsetu-phone-gps.png") });
  await ctx.setGeolocation({ latitude: 23.41, longitude: 85.44, accuracy: 10 }); // Ranchi: off the road
  await page.getByText("Not on this road").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "roadsetu-phone-offroad.png") });
  console.log("off road: says 'Not on this road'");
  await page.getByRole("button", { name: /End trip/ }).click();
  await page.getByRole("button", { name: /No/ }).click();
  await page.getByRole("button", { name: "Couldn't hear it" }).click();
  await page.getByText(/Thank you!/).waitFor();
  const gps = (await (await fetch(`${B}/api/state`)).json()).realUse.gps;
  console.log("real GPS trips in Setu Control:", before, "→", gps.trips);
  console.log("page errors:", errors);
  const ok = /km 127\.\d/.test(at) && /km 12[56]\.\d → Noida/.test(after) && gps.trips === before + 1 && !errors.length;
  console.log(ok ? "PASS" : "FAIL");
  if (!ok) process.exitCode = 1;
  await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
