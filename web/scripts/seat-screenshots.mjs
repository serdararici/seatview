// Screenshots for the seat finding and audience features, saved to
// ../screenshots/ (repo root): block letters (overview, top view), the seat
// finder form, the block view (letters at the block edges, current one marked,
// way back), the settings menu, the opened seat card, and seats A 21/10, L 17/10, C 5/14 in
// the three audience modes, on desktop and phone. Prints the seat card's
// sight-line text per seat.
//
//   node scripts/seat-screenshots.mjs [origin]

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const venue = `${origin}/venue/harbiye-acikhava`;
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });

const devices = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const seats = [
  ["a-21-10", "a:21:10"],
  ["l-17-10", "l:17:10"],
  ["c-5-14", "c:5:14"],
];
const crowds = ["bos", "dolu", "uzun"];

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });

async function open(device, url, motion = "no-preference") {
  const page = await browser.newPage();
  await page.setViewport(devices[device]);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: motion }]);
  await page.goto(url, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 90, { timeout: 90000 });
  // The seat card only appears once the camera has arrived.
  if (url.includes("seat=")) await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 2000));
  return page;
}

const visibleLabels = (page) =>
  page.evaluate(() => [...document.querySelectorAll('[aria-label="Bloklar"] button')].filter((b) => b.style.visibility === "visible").map((b) => b.textContent));

for (const device of Object.keys(devices)) {
  for (const view of ["overview", "top"]) {
    const page = await open(device, `${venue}?debug=1&view=${view}`);
    await page.screenshot({ path: path.join(out, `labels-${view}-${device}.png`) });
    const shown = await visibleLabels(page);
    console.log(`${device} ${view}: labels shown ${shown.length}: ${shown.join(", ")}`);
    if (view === "overview") {
      await page.click('button[aria-label="Ayarlar"]');
      await page.screenshot({ path: path.join(out, `settings-${device}.png`) });
      await page.keyboard.press("Escape");
      await page.evaluate(() => [...document.querySelectorAll('button[class*="finderIn"]')].find((b) => b.offsetParent)?.click());
      await new Promise((r) => setTimeout(r, 300));
      await page.screenshot({ path: path.join(out, `finder-${device}.png`) });
    }
    await page.close();
  }
  for (const block of ["l", "c", "a"]) {
    const page = await open(device, `${venue}?debug=1&block=${block}`);
    await page.screenshot({ path: path.join(out, `labels-block-${block}-${device}.png`) });
    const shown = await visibleLabels(page);
    console.log(`${device} block ${block}: labels shown ${shown.length}: ${shown.join(", ")}`);
    await page.close();
  }
  for (const [name, link] of seats) {
    for (const crowd of crowds) {
      const page = await open(device, `${venue}?debug=1&seat=${link}&crowd=${crowd}`);
      await page.screenshot({ path: path.join(out, `seat-${name}-${crowd}-${device}.png`) });
      if (crowd === "dolu") {
        await page.click('section[aria-labelledby="seat-title"] [aria-expanded]');
        await new Promise((r) => setTimeout(r, 1200));
        await page.screenshot({ path: path.join(out, `seat-${name}-open-${device}.png`) });
      }
      if (device === "desktop") {
        const text = await page.evaluate(() => document.querySelector('p[class*="sight"]')?.textContent?.replace(/\s+/g, " ").trim());
        console.log(`${name} ${crowd}: ${text}`);
      }
      await page.close();
    }
  }
}
const s = await (await open("desktop", `${venue}?debug=1&seat=l:17:10`)).evaluate(() => window.__seatview);
console.log("stats l:17:10 dolu", JSON.stringify({ calls: s.calls, triangles: s.triangles, quality: s.quality }));
await browser.close();
