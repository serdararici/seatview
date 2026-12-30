// The same set of views for comparing the look of the scene before and after a
// change, plus the cost of each: uncapped FPS, draw calls and triangles per
// frame, and the download size of the page. Images go to
// ../screenshots/look-<label>-<view>.png, numbers to look-<label>.json.
//
//   node scripts/realism-shots.mjs [origin] [label] [comma separated views] [nofps]

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const label = process.argv[3] ?? "now";
const only = process.argv[4] && process.argv[4] !== "all" ? process.argv[4].split(",") : null;
const measure = process.argv[5] !== "nofps";
const venue = `${origin}/venue/harbiye-acikhava?debug=1`;
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });

const desktop = { width: 1440, height: 900, deviceScaleFactor: 1 };
const phone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const views = {
  overview: [desktop, "&quality=high"],
  "block-l": [desktop, "&quality=high&block=l"],
  "seat-l17": [desktop, "&quality=high&seat=l:17:10"],
  "seat-a21": [desktop, "&quality=high&seat=a:21:10"],
  "seat-c5": [desktop, "&quality=high&seat=c:5:14"],
  "seat-empty": [desktop, "&quality=high&seat=l:12:8&crowd=bos"],
  "day-overview": [desktop, "&quality=high&light=day"],
  "day-seat": [desktop, "&quality=high&light=day&seat=l:17:10&crowd=bos"],
  "low-overview": [desktop, "&quality=low"],
  "low-seat": [desktop, "&quality=low&seat=l:17:10"],
  "phone-overview": [phone, ""],
  "phone-seat": [phone, "&seat=l:17:10"],
};

// No vsync, so the frame rate shows how much headroom there is.
const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const report = {};
for (const [name, [viewport, query]] of Object.entries(views)) {
  if (only && !only.includes(name)) continue;
  const context = await browser.createBrowserContext(); // empty cache: real download size
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(name, "pageerror", e.message));
  page.on("console", (m) => (m.type() === "error" || /THREE|WebGL/.test(m.text())) && console.log(name, m.type(), m.text().slice(0, 600)));
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  let bytes = 0;
  cdp.on("Network.loadingFinished", (e) => (bytes += e.encodedDataLength));
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(() => localStorage.setItem("seatview.hintSeen", "1"));
  await page.goto(venue + query, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 90, { timeout: 90000 });
  if (query.includes("seat=")) await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1500));
  if (measure) {
    report[name] = await page.evaluate(async () => {
      window.__seatview.frames.length = 0;
      await new Promise((r) => setTimeout(r, 2000));
      const f = window.__seatview.frames;
      return { fps: Math.round((1000 * (f.length - 1)) / (f.at(-1).t - f[0].t)), calls: window.__seatview.calls, triangles: window.__seatview.triangles, quality: window.__seatview.quality };
    });
    report[name].downloadKB = Math.round(bytes / 1024);
    console.log(name.padEnd(15), JSON.stringify(report[name]));
  }
  await page.screenshot({ path: path.join(out, `look-${label}-${name}.png`) });
  await context.close();
}
if (measure && !only) writeFileSync(path.join(out, `look-${label}.json`), JSON.stringify(report, null, 2));
await browser.close();
