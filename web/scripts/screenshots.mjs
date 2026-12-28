// Renders the Harbiye scene in both light modes and saves screenshots to
// ../screenshots/ (repo root), with draw calls and triangles per shot.
// Needs a running server (default http://localhost:3123) and Microsoft Edge
// (or set BROWSER to another Chromium binary).
//
//   node scripts/screenshots.mjs [baseUrl]
//
// Development aid only; uses the `?debug=1` probe (src/viewer/DebugProbe.tsx).

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const base = process.argv[2] ?? "http://localhost:3123/venue/harbiye-acikhava";
const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(outDir, { recursive: true });

const views = [
  ["overview", "view=overview"],
  ["a-21-10", "seat=a:21:10"],
  ["c-5-14", "seat=c:5:14"],
  ["c-row1", "seat=c:1:10"],
  ["a-row21", "seat=a:21:10"],
  ["l-row17", "seat=l:17:10"],
  ["top", "view=top"],
];
const modes = (process.env.MODES ?? "evening,day").split(",");
const only = process.env.ONLY?.split(",");

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  // Uncapped frame rate (no vsync) so the FPS column shows real headroom.
  args: ["--window-size=1440,900", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
  defaultViewport: { width: 1440, height: 900 },
});

const rows = [];
for (const mode of modes) {
  for (const [name, query] of views) {
    if (only && !only.includes(name)) continue;
    const page = await browser.newPage();
    const extra = (process.env.QUALITY ? `&quality=${process.env.QUALITY}` : "") + (process.env.EXTRA ?? "");
    await page.goto(`${base}?debug=1&light=${mode}&${query}${extra}`, { waitUntil: "load", timeout: 90000 });
    await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 90, { timeout: 90000 });
    await new Promise((r) => setTimeout(r, 1500)); // let shaders, shadows and bloom settle
    const stats = await page.evaluate(() => ({
      calls: window.__seatview.calls,
      triangles: window.__seatview.triangles,
      quality: window.__seatview.quality,
      fps: (() => {
        const f = window.__seatview.frames.slice(-60);
        return f.length > 1 ? Math.round(((f.length - 1) * 1000) / (f[f.length - 1].t - f[0].t)) : 0;
      })(),
    }));
    const file = path.join(outDir, `${mode}-${name}.png`);
    await page.screenshot({ path: file });
    rows.push({ shot: `${mode}-${name}`, ...stats });
    await page.close();
  }
}
console.table(rows);
await browser.close();
