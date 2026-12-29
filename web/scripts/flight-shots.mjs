// Screenshots of the hover outline, the glow of a picked seat, the fast part of
// the flight (speed blur) and the arrival, plus the L 12/8 hover case. Prints the
// frame rate during the flight. Saved to ../screenshots/ (repo root).
//
//   node scripts/flight-shots.mjs [origin]

import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const venue = `${origin}/venue/harbiye-acikhava`;
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const shot = (name) => page.screenshot({ path: path.join(out, `flight-${name}.png`) });
async function open(q) {
  await page.goto(`${venue}?debug=1${q}`, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60 && window.__seatviewVisible, { timeout: 90000 });
  await sleep(2500);
}

// From L 12/8: hover over the far stand on the right.
await open("&seat=l:12:8");
const spots = [];
for (let x = 900; x <= 1400; x += 100) for (let y = 380; y <= 620; y += 40) spots.push([x, y]);
const seen = {};
for (const [x, y] of spots) {
  await page.mouse.move(x, y);
  await sleep(60);
  const tip = await page.evaluate(() => document.querySelector('[class*="tip"]:not([hidden])')?.textContent ?? "-");
  const block = tip.split(",")[0];
  seen[block] = (seen[block] ?? 0) + 1;
}
console.log("L 12/8, right side, blocks under the pointer:", JSON.stringify(seen));
const near = await page.evaluate(() => window.__seatviewPoint("l:11:7", "head"));
await page.mouse.move(near[0], near[1]);
await sleep(200);
await shot("hover-seat");

// Overview: hover, glow, flight, arrival.
await open("");
const p = await page.evaluate(() => window.__seatviewPoint("l:3:8", "head"));
await page.mouse.move(p[0], p[1]);
await sleep(200);
await shot("hover-overview");
await page.mouse.click(p[0], p[1]);
await sleep(180);
await shot("1-glow");
// Shots stall the page, so each phase gets its own flight.
for (const [name, wait] of [["2-fast", 1300], ["3-arrived", 4500]]) {
  await open("");
  await page.mouse.click(p[0], p[1]);
  await sleep(wait);
  if (name === "3-arrived") {
    const dts = await page.evaluate(() => window.__seatview.frames.slice(-400).map((f) => f.dt));
    console.log(`fps around the flight: ${(dts.length / dts.reduce((a, b) => a + b, 0)).toFixed(0)}, slowest frame ${(Math.max(...dts) * 1000).toFixed(0)} ms`);
  }
  await shot(name);
}
await browser.close();
