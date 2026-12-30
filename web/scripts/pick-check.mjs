// Compares the seat a click would pick with the seat actually visible at that
// pixel (window.__seatviewPickCheck, see src/viewer/PickProbe.tsx) at random
// points in seat, block and overview views, with full, tall and empty audience.
//
//   node scripts/pick-check.mjs [origin] [points per view]

import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const points = Number(process.argv[3] ?? 200);
const venue = `${origin}/venue/harbiye-acikhava`;

const views = [
  ["overview", ""],
  ["block l", "&block=l"],
  ["block c", "&block=c"],
  ["seat l:12:8", "&seat=l:12:8"],
  ["seat l:12:8 empty", "&seat=l:12:8&crowd=bos"],
  ["seat l:12:8 tall", "&seat=l:12:8&crowd=uzun"],
  ["seat a:21:10", "&seat=a:21:10"],
  ["seat e:5:4", "&seat=e:5:4"],
];

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const total = { hits: 0, match: 0, near: 0 };
for (const [name, q] of views) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${venue}?debug=1&quality=high${q}`, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60 && window.__seatviewPickCheck, { timeout: 90000 });
  if (q.includes("seat=")) await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 30000 });
  if (q.includes("seat=") && !q.includes("bos")) await page.waitForFunction(() => window.__seatviewPeople, { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1500));
  const r = await page.evaluate((n) => window.__seatviewPickCheck(n, 7), points);
  const pct = (k) => ((100 * k) / r.hits).toFixed(1);
  console.log(`${name.padEnd(18)} ${r.hits} points on seats: exact ${pct(r.match)} %, within 1 px ${pct(r.near)} %`);
  for (const e of r.examples.slice(0, 4)) console.log("    differs", JSON.stringify(e));
  total.hits += r.hits;
  total.match += r.match;
  total.near += r.near;
  await page.close();
}
console.log(`all views: ${total.hits} points, exact ${((100 * total.match) / total.hits).toFixed(1)} %, within 1 px ${((100 * total.near) / total.hits).toFixed(1)} %`);
await browser.close();
