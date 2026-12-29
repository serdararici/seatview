// How much of the screen height the 3D scene keeps, per view and phone size.
// The free band runs from the lowest top overlay (bar) to the highest wide
// bottom overlay (hint bar, seat card). Small corner buttons (narrower than
// half the screen) and elements that let clicks through (pointer-events: none)
// do not count. Prints one line per case.
//
//   node scripts/layout-check.mjs [origin] [label]

import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const label = process.argv[3] ?? "";
const venue = `${origin}/venue/harbiye-acikhava`;

const sizes = [
  [360, 640],
  [390, 844],
];
const views = [
  ["overview", ""],
  ["block", "&block=l"],
  ["seat", "&seat=l:17:10"],
];

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [w, h] of sizes) {
  for (const [name, q] of views) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(`${venue}?debug=1${q}`, { waitUntil: "load", timeout: 90000 });
    await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60, { timeout: 90000 });
    if (name === "seat") await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1500));
    const r = await page.evaluate(() => {
      const root = document.querySelector("canvas").closest('[class*="root"]');
      let top = 0;
      let bottom = innerHeight;
      const parts = [];
      for (const el of root.querySelectorAll(":scope > *")) {
        if (el.tagName === "CANVAS" || el.contains(document.querySelector("canvas"))) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.pointerEvents === "none" || el.hidden) continue;
        const b = el.getBoundingClientRect();
        if (b.height === 0 || b.width < innerWidth / 2) continue;
        if (b.top < innerHeight / 2) top = Math.max(top, b.bottom);
        else bottom = Math.min(bottom, b.top);
        parts.push(`${el.tagName.toLowerCase()} ${Math.round(b.top)}–${Math.round(b.bottom)}`);
      }
      return { top: Math.round(top), bottom: Math.round(bottom), keep: (bottom - top) / innerHeight, parts };
    });
    console.log(`${label}${w}x${h} ${name.padEnd(8)} 3D keeps ${(r.keep * 100).toFixed(0)} % (${r.bottom - r.top} of ${h} px; top band ${r.top} px, bottom from ${r.bottom}) [${r.parts.join(", ")}]`);
    await page.close();
  }
}
await browser.close();
