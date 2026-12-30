// Homepage check in a real browser: screenshots of every section on desktop
// and phones, contrast of the text over the moving picture on many frames,
// sideways overflow, layout shift, touch targets, and what keyboard, drag,
// plan and finder do. Needs a running server.
//
//   node scripts/home-check.mjs [origin] [shots|behavior|video|contrast]

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}`);
};

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const sizes = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  small: { width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  laptop: { width: 1280, height: 640 },
  tablet: { width: 820, height: 1180, isMobile: true, hasTouch: true },
  full: { width: 1920, height: 1080 },
};

async function open(size, { reduced = false, setup } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(sizes[size]);
  // Always set: the computer's own setting must not decide what is tested.
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }]);
  await page.evaluateOnNewDocument(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: "layout-shift", buffered: true });
  });
  if (setup) await page.evaluateOnNewDocument(setup);
  await page.goto(origin, { waitUntil: "load" });
  return { page, context };
}

const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const WHITE = lum([0xf4, 0xf5, 0xf1]);

/** Lowest contrast of light text against the picture behind it: 99.5th percentile of the brightest pixels in each text box. */
async function contrast(page, name) {
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 3, { timeout: 15000 });
  await page.evaluate(() => { const v = document.querySelector("video"); v.pause(); v.pause = v.play = () => Promise.resolve(); });
  const boxes = await page.evaluate(() => {
    const el = [...document.querySelectorAll("header a, #opening-title, #opening-title + p, section:first-of-type a, video ~ button")];
    return el.map((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const r = range.getBoundingClientRect();
      e.style.color = "transparent";
      e.style.textDecorationColor = "transparent";
      return { text: e.textContent.slice(0, 18), size: parseFloat(getComputedStyle(e).fontSize), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    }).filter((b) => b.w > 0 && b.y >= 0);
  });
  const worst = boxes.map(() => 99);
  const scale = sizes[name].deviceScaleFactor ?? 1;
  for (let t = 0; t < 10; t += 0.7) {
    await page.evaluate((s) => new Promise((r) => { const v = document.querySelector("video"); v.onseeked = () => requestAnimationFrame(() => requestAnimationFrame(r)); v.currentTime = s; }), t);
    const png = await page.screenshot({ type: "png" });
    for (const [i, b] of boxes.entries()) {
      const box = { left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale };
      const { data, info } = await sharp(png).extract(box).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const l = [];
      for (let k = 0; k < data.length; k += info.channels) l.push(lum([data[k], data[k + 1], data[k + 2]]));
      l.sort((a, c) => a - c);
      worst[i] = Math.min(worst[i], (WHITE + 0.05) / (l[Math.floor(l.length * 0.995)] + 0.05));
    }
  }
  boxes.forEach((b, i) => check(worst[i] >= 4.5, `${name}: contrast ${worst[i].toFixed(1)}:1 on the worst frame, "${b.text}"`));
}

async function shots(name) {
  const { page, context } = await open(name);
  await sleep(1500);
  await page.screenshot({ path: path.join(out, `home-${name}-1-opening.png`) });
  const n = await page.$$eval("main > section, main > p", (e) => e.length);
  for (let i = 1; i < n; i++) {
    const h = (await page.$$("main > section, main > p"))[i];
    await h.evaluate((e) => e.scrollIntoView({ block: "start", behavior: "instant" }));
    await sleep(700);
    await h.screenshot({ path: path.join(out, `home-${name}-${i + 1}.png`), captureBeyondViewport: true });
  }
  await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: "instant" }));
  await sleep(500);
  await page.screenshot({ path: path.join(out, `home-${name}-end.png`) });
  const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cls: window.__cls, small: [...document.querySelectorAll("a, button, select")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && !e.className.includes("skip") && (b.height < 43.5 || b.width < 43.5); }).map((e) => e.textContent.slice(0, 20)) }));
  check(r.over <= 0, `${name}: no sideways scrolling`);
  check(r.cls < 0.01, `${name}: layout shift ${r.cls.toFixed(4)}`);
  check(r.small.length === 0, `${name}: touch targets >= 44 px ${r.small.join(", ")}`);
  await context.close();
}

async function behavior() {
  const { page, context } = await open("desktop");
  await sleep(600);
  // Keyboard: skip link first, then through the finder in reading order.
  const order = [];
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement.labels?.[0] ?? document.activeElement).textContent.trim().slice(0, 22)));
  }
  console.log("  tab order:", order.join(" | "));
  const active = () => page.$eval('[aria-pressed="true"]', (e) => e.textContent);
  const track = await page.$('ul[class*="track"]');
  await track.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await sleep(400);
  const box = await track.boundingBox();
  const at = async (x) => page.mouse.move(x, box.y + 200, { steps: 8 });
  await at(box.x + 700);
  await page.mouse.down();
  await at(box.x + 250);
  await page.mouse.up();
  await sleep(1200);
  check((await active()).startsWith("L"), `drag shows the next seat (${await active()})`);
  check(page.url().replace(/\/$/, "") === origin, "a drag does not open the seat");
  await page.$$eval("button[aria-pressed]", (b) => b[2].click());
  await sleep(1200);
  check((await active()).startsWith("P"), `the plan switches the picture (${await active()})`);
  await page.mouse.click(box.x + 400, box.y + 200);
  await page.waitForFunction(() => location.pathname.startsWith("/venue/"), { timeout: 10000 }).catch(() => {});
  check(decodeURIComponent(page.url()).endsWith("?seat=p:20:8"), `a click opens the seat (${page.url()})`);
  await page.goto(origin, { waitUntil: "load" });
  await sleep(500);
  const [b, r, s] = await page.$$("form select");
  await b.select("n");
  await r.select("4");
  await s.select("9");
  await page.click("form button[type=submit]");
  await page.waitForFunction(() => /seat=/.test(location.search), { timeout: 10000 }).catch(() => {});
  check(decodeURIComponent(page.url()).endsWith("?seat=n:4:9"), `the finder opens the chosen seat (${page.url()})`);
  await page.waitForFunction(() => /N blok/.test(document.querySelector("#seat-title")?.textContent ?? ""), { timeout: 15000 }).catch(() => {});
  check(await page.evaluate(() => /N blok/.test(document.querySelector("#seat-title")?.textContent ?? "")), "the venue page sits in that seat");
  await context.close();

  await steps(false);
  await steps(true);
}

/** Previous and next buttons, with and without reduced motion. */
async function steps(reduced) {
  const tag = reduced ? "reduced motion" : "normal motion";
  const { page, context } = await open("desktop", { reduced });
  const active = () => page.$eval('[aria-pressed="true"]', (e) => e.textContent.slice(0, 1));
  const off = (label) => page.$eval(`[aria-label="${label}"]`, (e) => e.getAttribute("aria-disabled") === "true");
  const next = await page.$('[aria-label="Sonraki koltuk"]');
  await next.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await sleep(300);
  check(await off("Önceki koltuk"), `${tag}: "previous" is off at the start`);
  await next.click();
  await sleep(1000);
  check((await active()) === "L", `${tag}: "next" shows the second seat (${await active()})`);
  await next.focus();
  await page.keyboard.press("Enter");
  await sleep(1000);
  check((await active()) === "P" && (await off("Sonraki koltuk")), `${tag}: Enter on "next" shows the last seat, "next" is off (${await active()})`);
  await next.click();
  const previous = await page.$('[aria-label="Önceki koltuk"]');
  await previous.click();
  await previous.click();
  await sleep(1200);
  check((await active()) === "C", `${tag}: two quick presses go two seats back (${await active()})`);
  check(page.url().replace(/\/$/, "") === origin, `${tag}: the buttons do not open a seat`);
  const link = await page.$eval('a[target="_blank"]', (a) => [a.href, a.rel]);
  check(link[0].startsWith("https://www.google.com/maps/search/?api=1&query=Harbiye+") && link[1] === "noopener noreferrer", `map link ${link[0]}`);
  await context.close();
}

/** The opening video: starts, waits, is remembered, in every case the button covers. */
async function video() {
  const state = (page) =>
    page.evaluate(() => {
      const v = document.querySelector("video");
      return { button: [...document.querySelectorAll("button")].find((b) => /Videoyu/.test(b.textContent))?.textContent, loaded: !!v.src, moves: !v.paused && v.currentTime > 0 };
    });
  const expect = async (page, label, moves, loaded = moves) => {
    if (moves) await page.waitForFunction(() => document.querySelector("video").currentTime > 0, { timeout: 8000 }).catch(() => {});
    else await sleep(800);
    const s = await state(page);
    check(s.moves === moves && s.loaded === loaded && s.button === (moves ? "Videoyu durdur" : "Videoyu oynat"), `video, ${label}: ${JSON.stringify(s)}`);
  };
  const press = (page) => page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Videoyu/.test(b.textContent)).click());

  const a = await open("desktop", { reduced: true });
  await expect(a.page, "reduced motion", false);
  await press(a.page);
  await expect(a.page, "reduced motion, pressed play", true);
  await a.page.reload({ waitUntil: "load" });
  await expect(a.page, "reduced motion, next visit after play", true);
  await press(a.page);
  await expect(a.page, "stopped", false, true);
  await a.context.close();

  const b = await open("phone");
  await expect(b.page, "normal", true);
  await press(b.page);
  await b.page.reload({ waitUntil: "load" });
  await expect(b.page, "normal, next visit after stop", false);
  await b.context.close();

  const cases = {
    "data saving": () => Object.defineProperty(navigator, "connection", { value: { saveData: true } }),
    "storage blocked": () => Object.defineProperty(window, "localStorage", { get: () => { throw new DOMException("no", "SecurityError"); } }),
    "play refused": () => {
      const play = HTMLMediaElement.prototype.play;
      let first = true;
      HTMLMediaElement.prototype.play = function () {
        if (!first) return play.call(this);
        first = false;
        return Promise.reject(new DOMException("no", "NotAllowedError"));
      };
    },
  };
  for (const [name, setup] of Object.entries(cases)) {
    const c = await open("desktop", { setup });
    if (name !== "storage blocked") await expect(c.page, name, false, name === "play refused");
    else await expect(c.page, name, true);
    if (name !== "storage blocked") {
      await press(c.page);
      await expect(c.page, `${name}, pressed play`, true);
    }
    await c.context.close();
  }
}

const only = process.argv[3]; // "shots", "behavior", "video" or "contrast"
if (!only || only === "shots") {
  await Promise.all([shots("desktop"), shots("phone"), shots("small")]);
  await Promise.all([shots("laptop"), shots("tablet"), shots("full")]);
}
if (!only || only === "behavior") await behavior();
if (!only || only === "video") await video();
if (!only || only === "contrast") for (const name of ["desktop", "phone", "small"]) {
  const { page, context } = await open(name);
  await contrast(page, name);
  await context.close();
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "all ok");
process.exit(failures ? 1 : 0);
