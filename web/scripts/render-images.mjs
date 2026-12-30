// Renders the pictures and the opening video of the site from our own 3D scene
// (no photos, no outside footage), frame by frame with ?capture=1 (see
// viewer/CaptureProbe.tsx). Needs a running production server and Edge; the
// video also needs ffmpeg (env FFMPEG).
//
//   node scripts/render-images.mjs [images] [video-wide] [video-tall]
//
// Output, all in public/:
//   images/venues/<slug>/…webp       overview (wide, tall, day) and three seats
//   video/opening-{wide,tall}.mp4    the loop behind the opening of the homepage
//   video/opening-{wide,tall}.webp   its first frame

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const ORIGIN = process.env.ORIGIN ?? "http://localhost:3123";
const SLUG = "harbiye-acikhava";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const venue = JSON.parse(readFileSync(path.join(root, "..", "venues", `${SLUG}.json`), "utf8"));
const imageDir = path.join(root, "public", "images", "venues", SLUG);
const videoDir = path.join(root, "public", "video");
mkdirSync(imageDir, { recursive: true });
mkdirSync(videoDir, { recursive: true });
const jobs = process.argv.length > 2 ? process.argv.slice(2) : ["images", "video-wide", "video-tall"];

/** Scene time (s) of all stills: the same moment of the show in every picture. */
const MOMENT = 24;

const browser = await puppeteer.launch({
  executablePath: BROWSER,
  headless: "new",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});

async function open(query, [width, height], scale = 1) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: scale });
  await page.goto(`${ORIGIN}/venue/${SLUG}?capture=1&quality=high&${query}`, { waitUntil: "load" });
  // Drive the start-up by hand, slowly enough for shaders and textures to arrive.
  await page.waitForFunction(
    () => {
      window.__n = (window.__n ?? 0) + 1;
      window.__seatviewCapture?.(window.__n * 0.01);
      return window.__seatviewComplete === true && window.__seatviewPeople === true && window.__seatviewBand === true;
    },
    { polling: 100, timeout: 25000 },
  );
  await page.waitForNetworkIdle({ idleTime: 800 });
  // Only the canvas stays visible.
  await page.addStyleTag({ content: "[data-overlay] > :not([data-canvas]) { display: none !important; }" });
  await page.evaluate(() => { for (let i = 0; i < 5; i++) window.__seatviewCapture(1 + i * 0.03); });
  return page;
}

async function still(file, query, size, scale) {
  const page = await open(query, size, scale);
  // Two frames: ambient occlusion and light colors settle.
  await page.evaluate((t) => { window.__seatviewCapture(t - 0.03); window.__seatviewCapture(t); }, MOMENT);
  const png = await page.screenshot({ type: "png" });
  await sharp(png).webp({ quality: 80, effort: 6 }).toFile(file);
  console.log(path.relative(root, file), Math.round(statSync(file).size / 1024), "KB");
  await page.close();
}

// --- the opening: a slow glide over the upper stand that ends in L 17/10 ---

const FPS = 30;
const GLIDE = 8.6; // s
const HOLD = 2.2; // s in the seat
const FADE = 0.8; // s, the end dissolves into the start so the loop has no cut
/** Where a seat looks at: head height of a performer, 3 m behind the stage edge (as in viewer/poses.ts). */
const TARGET = [venue.stage.position[0], venue.stage.height + 1.6, venue.stage.position[2] - 3];
const upper = venue.blocks.find((b) => b.id === "l");
/** Floor height of the upper stand at radius r, m. */
const floorAt = (r) => upper.baseHeight + ((r - upper.firstRowRadius) / upper.rowDepth) * upper.rowRise;

/** Camera at progress u (0..1) of the glide, ending at the seat's eye point. */
function glide(u, seat, view) {
  const r1 = Math.hypot(seat[0], seat[2]);
  const a1 = Math.atan2(seat[0], seat[2]);
  // Starts in motion (the loop dissolves into it) and comes to rest in the seat.
  const along = 1 - (1 - u) ** 2.4;
  // Sinks into the seat only in the last part.
  const sink = Math.min(1, Math.max(0, (u - 0.45) / 0.55));
  const down = sink * sink * (3 - 2 * sink);
  const a = view.from + (a1 - view.from) * along;
  const r = view.radius + (r1 - view.radius) * along;
  const high = floorAt(r) + view.height;
  const y = high + (seat[1] - high) * down;
  return { position: [r * Math.sin(a), y, r * Math.cos(a)], target: TARGET, fov: view.fov, shift: view.shift };
}

const VIEWS = {
  // targetKB: the page may load 2.5 MB (wide) and 1.2 MB (tall) including the still picture.
  // The picture is moved so the stage stays clear of the headline and the seat finder.
  wide: { size: [1600, 900], from: 0.72, radius: 42, height: 4.2, fov: 58, shift: [0.12, 0.12], width: 1280, targetKB: 2150 },
  tall: { size: [720, 1480], from: 0.6, radius: 42, height: 4.2, fov: 72, shift: [0, 0.2], width: 608, targetKB: 1020 },
};

async function video(name) {
  const view = VIEWS[name];
  const page = await open("seat=l:17:10", view.size);
  const seat = await page.evaluate(() => window.__seatviewCapture(1.2));
  const raw = path.join(os.tmpdir(), `seatview-${name}-${process.pid}.mkv`);
  const args = ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", raw];
  const encoder = spawn(FFMPEG, args, { stdio: ["pipe", "inherit", "inherit"] });
  const total = Math.round((GLIDE + HOLD) * FPS);
  const first = Math.round(FADE * FPS);
  const poster = path.join(videoDir, `opening-${name}.webp`);
  for (let i = 0; i < total; i++) {
    const shot = glide(Math.min(1, i / (GLIDE * FPS)), seat, view);
    await page.evaluate((t, s) => { window.__seatviewCapture(t, s); }, MOMENT - 6 + i / FPS, shot);
    const jpg = await page.screenshot({ type: "jpeg", quality: 96 });
    if (!encoder.stdin.write(jpg)) await new Promise((r) => encoder.stdin.once("drain", r));
    if (i === first) await sharp(await page.screenshot({ type: "png" })).webp({ quality: 74, effort: 6 }).toFile(poster);
  }
  encoder.stdin.end();
  await new Promise((r) => encoder.once("close", r));
  await page.close();
  encode(name, raw);
  if (process.env.KEEP_RAW) console.log("raw", raw);
  else rmSync(raw);
}

/** Cuts the loop out of the raw frames and compresses it to the target size (two passes). */
function encode(name, raw) {
  const view = VIEWS[name];
  const total = Math.round((GLIDE + HOLD) * FPS);
  const first = Math.round(FADE * FPS);
  // Runs from `first` to the end, whose last part dissolves into frames 0..first.
  // A light noise filter: single flickering pixels in the crowd cost most of the bits.
  const filter = `[0:v]split[a][b];[a]trim=start_frame=${first},setpts=PTS-STARTPTS[m];[b]trim=end_frame=${first},setpts=PTS-STARTPTS[h];[m][h]xfade=duration=${first / FPS}:offset=${(total - 2 * first) / FPS},hqdn3d=1.5:1.5:3:3,scale=${view.width}:-2:flags=lanczos,format=yuv420p[v]`;
  const out = path.join(videoDir, `opening-${name}.mp4`);
  const kbps = Math.floor((view.targetKB * 8.192) / ((total - first) / FPS));
  const pass = (n, ...rest) => spawnSync(FFMPEG, ["-y", "-loglevel", "error", "-i", raw, "-filter_complex", filter, "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "veryslow", "-b:v", `${kbps}k`, "-profile:v", "high", "-pass", String(n), "-passlogfile", raw, ...rest], { stdio: "inherit" });
  pass(1, "-f", "null", "-");
  pass(2, "-movflags", "+faststart", out);
  for (const f of [`${raw}-0.log`, `${raw}-0.log.mbtree`]) rmSync(f, { force: true });
  for (const f of [out, path.join(videoDir, `opening-${name}.webp`)]) console.log(path.relative(root, f), Math.round(statSync(f).size / 1024), "KB");
}

if (jobs.includes("images")) {
  const file = (name) => path.join(imageDir, `${name}.webp`);
  await still(file("overview"), "light=evening", [1920, 1080]);
  await still(file("overview-portrait"), "light=evening", [450, 975], 2);
  await still(file("day"), "light=day", [1920, 1080]);
  for (const [b, row, seat] of [["c", 5, 14], ["l", 17, 10], ["p", 20, 8]]) {
    await still(file(`seat-${b}-${row}-${seat}`), `light=evening&seat=${b}:${row}:${seat}`, [1920, 1080]);
  }
}
for (const name of ["wide", "tall"]) {
  if (jobs.includes(`video-${name}`)) await video(name);
  // encode-wide=<raw file>: only compress again (raw kept with KEEP_RAW=1).
  const again = jobs.find((x) => x.startsWith(`encode-${name}=`));
  if (again) encode(name, again.slice(again.indexOf("=") + 1));
}
await browser.close();
