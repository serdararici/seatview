// Views for comparing the people near the seat and the band before and after a
// change, and what they cost: frame time without vsync, draw calls, triangles,
// and the time until the scene is live and complete. Images go to
// ../screenshots/people-<label>-<view>.png, numbers to people-<label>.json.
//
//   node scripts/people-shots.mjs [origin] [label] [comma separated views | all] [nofps]

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const label = process.argv[3] ?? "now";
const only = process.argv[4] && process.argv[4] !== "all" ? process.argv[4].split(",") : null;
const measure = process.argv[5] !== "nofps";
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });

const SEATS = ["c:5:14", "l:17:10", "p:20:8", "a:12:6", "e:9:5", "l:4:12"];
const desktop = { width: 1440, height: 900, deviceScaleFactor: 1 };
/** Extra close look: twice the pixels, without the seat card. */
const big = { width: 1440, height: 900, deviceScaleFactor: 2 };
const phone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const views = {};
for (const s of SEATS) {
  for (const light of ["evening", "day"]) views[`${s.replaceAll(":", "-")}-${light}`] = [desktop, `quality=high&light=${light}&seat=${s}`];
}
for (const q of ["medium", "low"]) views[`l-17-10-${q}`] = [desktop, `quality=${q}&light=evening&seat=l:17:10`];
views["c-5-14-medium"] = [desktop, "quality=medium&light=evening&seat=c:5:14"];
for (const [s, light] of [["l:17:10", "day"], ["c:5:14", "evening"], ["p:20:8", "evening"], ["a:12:6", "day"]]) views[`big-${s.replaceAll(":", "-")}`] = [big, `quality=high&light=${light}&seat=${s}`];
// The band from about 12 m, through a longer lens (crop of a 2x picture).
views["band"] = [{ width: 1440, height: 900, deviceScaleFactor: 2 }, "quality=high&light=evening&seat=c:5:14"];
views["phone"] = [phone, "light=evening&seat=l:17:10"];
for (const s of ["c:5:14", "p:20:8"]) views[`phone-${s.replaceAll(":", "-")}`] = [phone, `light=evening&seat=${s}`];

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const report = {};
for (const [name, [viewport, query]] of Object.entries(views)) {
  if (only && !only.includes(name)) continue;
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(name, "pageerror", e.message));
  page.on("console", (m) => (m.type() === "error" || /THREE|WebGL/.test(m.text())) && console.log(name, m.type(), m.text().slice(0, 600)));
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(() => localStorage.setItem("seatview.hintSeen", "1"));
  await page.goto(`${origin}/venue/harbiye-acikhava?debug=1&${query}`, { waitUntil: "load", timeout: 90000 });
  // Live: the first frames are drawn (time since navigation start).
  const live = await page.waitForFunction(() => ((window.__seatview?.frames.length ?? 0) > 2 ? window.__seatview.frames[0].t : false), { timeout: 90000, polling: 20 }).then((h) => h.jsonValue());
  const complete = await page.waitForFunction(() => (window.__seatviewComplete ? performance.now() : false), { timeout: 90000, polling: 20 }).then((h) => h.jsonValue());
  await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 30000 });
  // Detailed people (medium and high) are built after that; versions before them have no such flag.
  const peopleMs = query.includes("quality=low") || label.startsWith("before") ? 0 : await page.waitForFunction(() => window.__seatviewPeople && window.__seatviewBand && performance.now(), { timeout: 60000, polling: 50 }).then((h) => h.jsonValue());
  await new Promise((r) => setTimeout(r, 3500));
  if (measure) {
    const m = await page.evaluate(async () => {
      window.__seatview.frames.length = 0;
      await new Promise((r) => setTimeout(r, 3000));
      const f = window.__seatview.frames;
      const steps = f.slice(1).map((x, i) => x.t - f[i].t).sort((a, b) => a - b);
      return { ms: +((f.at(-1).t - f[0].t) / (f.length - 1)).toFixed(2), p95: +steps[Math.floor(steps.length * 0.95)].toFixed(2), calls: window.__seatview.calls, triangles: window.__seatview.triangles, quality: window.__seatview.quality };
    });
    report[name] = { ...m, liveMs: Math.round(live), completeMs: Math.round(complete), peopleMs: Math.round(peopleMs) };
    console.log(name.padEnd(18), JSON.stringify(report[name]));
  }
  if (viewport === big) await page.addStyleTag({ content: "[data-overlay] > :not([data-canvas]), nextjs-portal { display: none !important; }" });
  const clip = name === "band" ? { x: 380, y: 400, width: 680, height: 160 } : undefined;
  await page.screenshot({ path: path.join(out, `people-${label}-${name}.png`), clip });
  await context.close();
}
if (measure && !only) writeFileSync(path.join(out, `people-${label}.json`), JSON.stringify(report, null, 2));
await browser.close();
