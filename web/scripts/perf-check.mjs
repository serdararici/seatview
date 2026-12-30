// Frame times of the venue scene on the real GPU, without vsync: steady (median,
// 95th percentile, worst), while turning the head, and during seat changes.
// Also the time spent in the frame callback (cpu) and on the graphics card
// (gpu, timer queries), draw calls and triangles of all passes of a frame.
// Works on older versions of the page too, so two servers can be compared.
// Runs alone: anything else that uses the GPU spoils the numbers.
//
//   node scripts/perf-check.mjs [origin] [label] [quality] [scale] [evening|day|both]
//
// Prints a table and writes ../screenshots/perf-<label>-<quality>-<scale>x-<light>.json.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const label = process.argv[3] ?? "now";
const quality = process.argv[4] ?? "high";
const scale = Number(process.argv[5] ?? 1.25);
const lights = !process.argv[6] || process.argv[6] === "both" ? ["evening", "day"] : [process.argv[6]];
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });

/** A full HD screen at 125 % Windows scaling (scale 1.25), in CSS pixels. */
const VIEW = { width: 1536, height: 776 };

/** Visited in this order; every step to a seat is also measured as a seat change. */
const STOPS = ["c:5:14", "l:17:10", "p:20:8", "c:5:14", null];

/** Runs in the page before its own scripts: logs every frame. */
function hook() {
  localStorage.setItem("seatview.hintSeen", "1");
  const log = (window.__perf = { frames: [], renderer: "" });
  let gl = null;
  let ext = null;
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const c = get.call(this, type, ...rest);
    if (type === "webgl2" && c && this.closest("[data-canvas]")) {
      gl = c;
      ext = c.getExtension("EXT_disjoint_timer_query_webgl2");
      log.renderer = c.getParameter(c.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    }
    return c;
  };
  const pending = [];
  const raf = window.requestAnimationFrame.bind(window);
  // All callbacks of one animation frame share its time stamp.
  let frame = null;
  let fence = null;
  // Without vsync the page would queue many frames ahead of the graphics card and
  // then stall; ask for a frame only when the last one is done, so the steps are
  // real frame times. (Polled by messages: timers are too coarse.)
  const port = new MessageChannel();
  const waiting = [];
  const poll = () => {
    if (fence && !gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return port.port2.postMessage(0);
    if (fence) gl.deleteSync(fence);
    fence = null;
    for (const go of waiting.splice(0)) raf(go);
  };
  port.port1.onmessage = poll;
  window.requestAnimationFrame = (cb) => {
    if (waiting.length === 0) port.port2.postMessage(0);
    waiting.push((now) => {
      if (!frame || frame.now !== now) {
        frame = { now, t: performance.now(), cpu: 0, gpu: null };
        log.frames.push(frame);
        while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
          const { q, f } = pending.shift();
          f.gpu = (f.gpu ?? 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(q);
        }
      }
      const f = frame;
      const q = ext && gl && !gl.isContextLost() ? gl.createQuery() : null;
      if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const start = performance.now();
      try {
        cb(now);
      } finally {
        f.cpu += performance.now() - start;
        if (q) {
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          pending.push({ q, f });
          if (fence) gl.deleteSync(fence);
          fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
        }
      }
    });
    return 0; // nothing on this page cancels frames by number while it is measured
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const round = (x) => (x === undefined || x === null ? null : +x.toFixed(1));

function stats(frames) {
  const steps = frames.slice(1).map((f, i) => f.t - frames[i].t).sort((a, b) => a - b);
  const of = (key) => frames.map((f) => f[key]).filter((x) => x !== null).sort((a, b) => a - b);
  return { median: round(at(steps, 0.5)), p95: round(at(steps, 0.95)), worst: round(steps.at(-1)), over50: steps.filter((s) => s > 50).length, cpu: round(at(of("cpu"), 0.5)), gpu: round(at(of("gpu"), 0.5)), gpu95: round(at(of("gpu"), 0.95)) };
}

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const rows = [];
for (const light of lights) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.setViewport({ ...VIEW, deviceScaleFactor: scale });
  await page.evaluateOnNewDocument(hook);
  await page.goto(`${origin}/venue/harbiye-acikhava?debug=1&quality=${quality}&light=${light}&seat=a:12:6`, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => window.__seatviewComplete, { timeout: 90000 });
  // Versions before the detailed people have no such flag.
  await page.waitForFunction(() => window.__seatviewPeople !== false, { timeout: 60000 });
  await sleep(1500);
  if (light === lights[0]) console.log("renderer:", await page.evaluate(() => window.__perf.renderer));

  const record = async (view, act, wait) => {
    await page.evaluate(() => (window.__perf.frames.length = 0));
    await act?.();
    await sleep(wait);
    const [frames, info] = await page.evaluate(() => [window.__perf.frames, { calls: window.__seatview.calls, triangles: window.__seatview.triangles }]);
    const row = { light, view, ...stats(frames), calls: info.calls, ktri: Math.round(info.triangles / 1000) };
    rows.push(row);
    // What the long frames of a seat change consist of.
    if (process.env.LONG) for (const [i, f] of frames.entries()) if (i > 0 && f.t - frames[i - 1].t > 40) console.log(`  ${light} ${view}: ${Math.round(f.t - frames[i - 1].t)} ms at ${Math.round(frames[i - 1].t - frames[0].t)}; frame before it: cpu ${round(frames[i - 1].cpu)}, gpu ${round(frames[i - 1].gpu)}`);
  };

  for (const [i, seat] of STOPS.entries()) {
    await record(
      `${i + 1} to ${seat ?? "overview"}`,
      async () => {
        await page.evaluate((s) => {
          const url = new URL(location.href);
          if (s) url.searchParams.set("seat", s);
          else url.searchParams.delete("seat");
          url.searchParams.delete("block");
          history.pushState(history.state, "", url);
          window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
        }, seat);
        await sleep(300);
        await page.waitForFunction((s) => (s ? document.querySelector('section[aria-labelledby="seat-title"]') : true) && window.__seatviewPeople !== false, { timeout: 60000, polling: 100 }, seat);
      },
      seat ? 500 : 3000,
    );
    if (i === 3) continue; // a seat visited before: only the change
    await record(seat ?? "overview", null, 1500);
    if (!seat) continue;
    await record(
      `${seat} turning`,
      async () => {
        // Drag to the left end, the right end and back to the middle.
        await page.mouse.move(768, 300);
        await page.mouse.down();
        for (const [to, n] of [[1068, 15], [468, 30], [768, 15]]) await page.mouse.move(to, 300, { steps: n });
        await page.mouse.up();
      },
      200,
    );
  }
  await page.close();
}
await browser.close();
console.table(rows);
writeFileSync(path.join(out, `perf-${label}-${quality}-${scale}x-${lights.join("-")}.json`), JSON.stringify(rows, null, 2));
