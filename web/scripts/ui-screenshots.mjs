// Screenshots of the homepage and the venue page on desktop and phones, saved
// to ../screenshots/ui-*.png (repo root). Needs a running server (default
// http://localhost:3123) and Microsoft Edge (or BROWSER).
//
//   node scripts/ui-screenshots.mjs [origin]

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });

const devices = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  narrow: { width: 360, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});

async function open(device, url) {
  const page = await browser.newPage();
  await page.setViewport(devices[device]);
  await page.goto(url, { waitUntil: "networkidle0" });
  return page;
}

async function waitScene(page) {
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 90, { timeout: 90000 });
  await new Promise((r) => setTimeout(r, 2200)); // camera moves and bloom settle
}

for (const device of Object.keys(devices)) {
  // Homepage, whole page.
  const home = await open(device, `${origin}/`);
  await home.screenshot({ path: path.join(out, `ui-home-${device}.png`), fullPage: true });
  await home.close();

  // Venue page: overview, then tap the middle of the stands to get the block view.
  const venue = await open(device, `${origin}/venue/harbiye-acikhava?debug=1`);
  await waitScene(venue);
  await venue.screenshot({ path: path.join(out, `ui-venue-overview-${device}.png`) });
  const { width, height } = devices[device];
  // Slightly left of center: the exact center is the aisle between L and K.
  // On portrait phones the stands sit higher in the overview; phones get a real touch tap.
  // Points on a block (not in an aisle): desktop near L, phones on the M block.
  const at = device === "desktop" ? [width * 0.43, height * 0.72] : [width * 0.26, height * 0.6];
  if (device === "desktop") await venue.mouse.click(at[0], at[1]);
  else await venue.touchscreen.tap(at[0], at[1]);
  await new Promise((r) => setTimeout(r, 2200));
  await venue.screenshot({ path: path.join(out, `ui-venue-block-${device}.png`) });
  await venue.close();

  // Seat view with the seat card (bottom sheet on phones).
  const seat = await open(device, `${origin}/venue/harbiye-acikhava?debug=1&seat=l:17:10`);
  await waitScene(seat);
  await seat.screenshot({ path: path.join(out, `ui-venue-seat-${device}.png`) });
  await seat.close();
  console.log("done", device);
}
await browser.close();
