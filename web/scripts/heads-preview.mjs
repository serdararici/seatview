// Close look at the detailed heads without the venue: one row per style, one
// column per version. Takes a few seconds, no server needed.
//
//   node scripts/heads-preview.mjs out.png "styles=bald,scarf,long&light=day&versions=5&angle=0.25"
//
// Options: styles (names of HAIR, "+top" for a TOP, e.g. long+hoodie), light
// (day | evening), versions, angle and high (where the camera is), yaw (turned
// heads), lod (fine | plain), w and h (pixels).

import { rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { rolldown } from "rolldown";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const here = path.dirname(fileURLToPath(import.meta.url));
const jobs = [];
for (let i = 2; i < process.argv.length; i += 2) jobs.push([process.argv[i], process.argv[i + 1] ?? ""]);

const bundle = await rolldown({ input: path.join(here, "heads", "page.ts"), resolve: { alias: { "@": path.join(here, "..", "src") } }, logLevel: "silent" });
const { output } = await bundle.generate({ format: "iife", codeSplitting: false });
const file = path.join(os.tmpdir(), `heads-${process.pid}.html`);
writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><body><script>${output[0].code.replaceAll("</script", "<\\/script")}</script>`);
const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [out, options] of jobs) {
  const q = new URLSearchParams(options);
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("console", (m) => m.type() === "error" && console.log(m.text().slice(0, 1500)));
  await page.setViewport({ width: Number(q.get("w") ?? 1900), height: Number(q.get("h") ?? 1500) });
  await page.goto(`file:///${file.replaceAll("\\", "/")}#${options}`);
  await page.waitForFunction(() => window.done, { timeout: 60000 });
  await page.screenshot({ path: out });
  await page.close();
}
await browser.close();
rmSync(file);
