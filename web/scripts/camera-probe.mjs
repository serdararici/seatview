// Measures the camera move after a seat click: frame times (dt) and how far the
// camera travels per frame. Needs a running server (default http://localhost:3123)
// and the installed Microsoft Edge (or set BROWSER to another Chromium binary).
//
//   node scripts/camera-probe.mjs [url]
//
// Development aid only; uses the `?debug=1` probe (src/viewer/DebugProbe.tsx).

import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const base = process.argv[2] ?? "http://localhost:3123/venue/harbiye-acikhava";

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: process.env.HEADED ? false : "new",
  args: ["--window-size=1440,900", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: process.env.REDUCED ? "reduce" : "no-preference" }]);
await page.goto(`${base}?debug=1`, { waitUntil: "networkidle0" });
await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60, { timeout: 60000 });

const renderer = await page.evaluate(() => {
  const c = document.createElement("canvas").getContext("webgl2");
  const ext = c?.getExtension("WEBGL_debug_renderer_info");
  return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown";
});
console.log("renderer:", renderer);

const stats = await page.evaluate(() => {
  const d = window.__seatview;
  return { calls: d.calls, triangles: d.triangles, quality: d.quality };
});
console.log("overview stats:", JSON.stringify(stats));

// Click into the seating area (lower middle of the overview).
const clickAt = { x: Number(process.env.CLICK_X ?? 720), y: Number(process.env.CLICK_Y ?? 560) };
const t0 = await page.evaluate(() => performance.now());
await page.mouse.click(clickAt.x, clickAt.y);
if (process.env.SECOND_X) {
  // Optional second click: SECOND_DELAY ms later (during the move = redirect,
  // after it = seat to seat).
  await new Promise((r) => setTimeout(r, Number(process.env.SECOND_DELAY ?? 600)));
  await page.mouse.click(Number(process.env.SECOND_X), Number(process.env.SECOND_Y));
}
await new Promise((r) => setTimeout(r, Number(process.env.WAIT_MS ?? 2600)));

const frames = await page.evaluate((since) => window.__seatview.frames.filter((f) => f.t >= since), t0);
const label = await page.evaluate(() => document.querySelector('[aria-label="Selected seat"] p')?.textContent ?? "no seat selected");
console.log("clicked:", label);

const steps = [];
let moving = 0;
let maxDt = 0;
let firstMove = null;
let lastMove = null;
for (let i = 1; i < frames.length; i++) {
  const a = frames[i - 1].pos;
  const b = frames[i].pos;
  const step = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  maxDt = Math.max(maxDt, frames[i].dt);
  if (step > 1e-3) {
    steps.push(step);
    moving++;
    firstMove ??= frames[i].t - t0;
    lastMove = frames[i].t - t0;
  }
}
const big = frames.map((f) => f.dt).filter((d) => d > 0.05);
console.log(
  JSON.stringify(
    {
      framesRecorded: frames.length,
      framesWithMovement: moving,
      firstMoveMs: firstMove && Math.round(firstMove),
      lastMoveMs: lastMove && Math.round(lastMove),
      maxDt: Number(maxDt.toFixed(3)),
      // Jump check: the largest per-frame step compared with the median.
      maxStepM: steps.length ? Number(Math.max(...steps).toFixed(3)) : 0,
      medianStepM: steps.length ? Number(steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)].toFixed(3)) : 0,
      dtsOver50ms: big.map((d) => Number(d.toFixed(3))),
      firstDts: frames.slice(0, 8).map((f) => Number(f.dt.toFixed(3))),
    },
    null,
    2,
  ),
);
if (process.env.WHERE) {
  // Where the largest step happened: time since the first click and the positions around it.
  let k = 1;
  for (let i = 1; i < frames.length; i++) {
    const d = (j) => Math.hypot(...frames[j].pos.map((v, c) => v - frames[j - 1].pos[c]));
    if (d(i) > d(k)) k = i;
  }
  console.log("largest step at", Math.round(frames[k].t - t0), "ms");
  for (let i = Math.max(0, k - 3); i <= Math.min(frames.length - 1, k + 3); i++) {
    console.log(Math.round(frames[i].t - t0), frames[i].dt.toFixed(3), frames[i].pos.map((v) => v.toFixed(2)).join(" "));
  }
}
if (process.env.STATS) {
  const s = await page.evaluate(() => ({ calls: window.__seatview.calls, triangles: window.__seatview.triangles }));
  console.log("seat view stats:", JSON.stringify(s));
}
await browser.close();
