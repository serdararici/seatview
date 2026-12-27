// Renders the homepage images from our own 3D scene (no photos, no external
// assets): the hero view from L row 17 in the evening and the venue feature
// image (day overview). The overlay is hidden so only the 3D view is saved.
// Needs a running server (default http://localhost:3123) and Microsoft Edge.
//
//   node scripts/render-images.mjs [baseUrl]

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const base = process.argv[2] ?? "http://localhost:3123/venue/harbiye-acikhava";
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "images");
mkdirSync(path.join(pub, "venues"), { recursive: true });

const shots = [
  { file: path.join(pub, "hero-harbiye.webp"), query: "seat=l:17:10&light=evening", size: [1600, 1000] },
  { file: path.join(pub, "venues", "harbiye-acikhava.webp"), query: "view=overview&light=day", size: [1200, 750] },
];

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});
for (const s of shots) {
  const page = await browser.newPage();
  await page.setViewport({ width: s.size[0], height: s.size[1] });
  await page.goto(`${base}?debug=1&quality=high&${s.query}`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 120, { timeout: 90000 });
  // Hide the HTML overlay: only the canvas stays visible.
  await page.addStyleTag({ content: "header, section, p[role=status] { display: none !important; }" });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: s.file, type: "webp", quality: 82 });
  console.log("saved", path.relative(process.cwd(), s.file));
  await page.close();
}
await browser.close();
