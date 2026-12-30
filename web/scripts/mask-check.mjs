// Compares the sight-line calculation with a rendered mask (see
// src/viewer/MaskProbe.tsx) for 20 seats in all three audience modes.
// Prints both weighted visible shares per seat and the mean and largest
// difference. Needs a running server (default http://localhost:3123).
//
//   node scripts/mask-check.mjs [origin] [empty|full|tall|all] [seat,seat]

import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const seats = process.argv[4]?.split(",") ?? [
  "a:21:10", "l:17:10", "c:5:14", "c:1:10", "a:7:2", "e:5:3", "b:12:8", "d:20:5", "f:20:15", "p:20:10",
  "g:10:9", "h:5:7", "k:1:7", "m:15:10", "n:17:7", "protokol:2:13", "protokol:4:12", "c-sag:15:3", "loca-onu:2:8", "l:1:7",
];
const modes = [["empty", "bos"], ["full", "dolu"], ["tall", "uzun"]].filter(([m]) => !process.argv[3] || process.argv[3] === "all" || m === process.argv[3]);

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const jobs = seats.flatMap((link) => modes.map(([mode, param]) => ({ link, mode, param })));
const rows = new Array(jobs.length);
let next = 0;
// A few pages at a time: the result is a still render, so it does not depend on speed.
async function worker() {
  while (next < jobs.length) {
    const k = next++;
    const { link, mode, param } = jobs[k];
    const context = await browser.createBrowserContext(); // own window: background tabs do not render
    const page = await context.newPage();
    await page.setViewport({ width: 800, height: 600 });
    await page.goto(`${origin}/venue/harbiye-acikhava?debug=1&quality=high&seat=${link}&crowd=${param}`, { waitUntil: "load", timeout: 90000 });
    await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60 && window.__seatviewMask, { timeout: 90000 });
    await page.waitForSelector('section[aria-labelledby="seat-title"]', { timeout: 60000 }); // arrived
    if (mode !== "empty") await page.waitForFunction(() => window.__seatviewPeople, { timeout: 60000 }); // the detailed people
    await new Promise((r) => setTimeout(r, 600)); // near models are in place after arrival
    const r = await page.evaluate((l, m) => window.__seatviewMask(l, m), link, mode);
    rows[k] = { seat: link, mode, calc: +(r.calc * 100).toFixed(1), mask: +(r.mask * 100).toFixed(1), diff: +((r.calc - r.mask) * 100).toFixed(1) };
    await context.close();
  }
}
await Promise.all([worker(), worker()]);
await browser.close();
console.table(rows);
const abs = rows.map((r) => Math.abs(r.diff));
const worst = rows[abs.indexOf(Math.max(...abs))];
console.log(`mean |calc - mask| = ${(abs.reduce((a, b) => a + b, 0) / abs.length).toFixed(2)} points, largest = ${Math.max(...abs).toFixed(1)} points (${worst.seat} ${worst.mode})`);
