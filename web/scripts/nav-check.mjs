// Navigation and camera motion check in a real browser (Edge, GPU):
// runs once with prefers-reduced-motion "reduce" and once "no-preference",
// on desktop (mouse) and on a 390 px phone (touch). Clicks real seats and heads
// on screen (positions from window.__seatviewPoint, ?debug=1), checks where
// each click leads, which block letters show, the back buttons, browser Back
// and Esc, and reports every camera move: kind, duration, frames with movement.
// Also: the first-visit hint, the glow before a flight, the settings menu
// (motion is on by default also under reduced motion) and the seat card
// (phone strip: tap, swipe, Esc; desktop: "Detay").
//
//   node scripts/nav-check.mjs [origin] [reduce|no-preference]
//
// The second argument runs only that motion preference, so the two halves can
// run side by side.

import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const venue = `${origin}/venue/harbiye-acikhava`;

const devices = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
let failures = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, label) {
  if (!ok) failures++;
  console.log(`    ${ok ? "ok  " : "FAIL"} ${label}`);
}

async function open(device, motion) {
  const context = await browser.createBrowserContext(); // fresh localStorage
  const page = await context.newPage();
  await page.setViewport(devices[device]);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: motion }]);
  await page.goto(`${venue}?debug=1`, { waitUntil: "load", timeout: 90000 });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60 && window.__seatviewPoint, { timeout: 90000 });
  await page.waitForSelector('p[class*="hint"]', { timeout: 5000 }).catch(() => {}); // up once the scene runs smoothly
  await sleep(300);
  return { page, context };
}

/** Runs an action and waits for the camera to settle; returns the move record(s) it caused. */
async function step(page, action) {
  const n = await page.evaluate(() => window.__seatviewMoves.length);
  await action();
  await page.waitForFunction((k) => window.__seatviewMoves.length > k, { timeout: 15000 }, n).catch(() => {});
  await sleep(400);
  return page.evaluate((k) => window.__seatviewMoves.slice(k), n);
}

function fmt(moves) {
  if (!moves.length) return "no move";
  return moves.map((m) => (m.kind === "jump" ? "jump (cut, 0 frames of movement)" : `${m.kind} ${m.seconds.toFixed(2)} s (planned ${m.planned} s), ${m.movingFrames}/${m.frames} frames moving`)).join("; ");
}

const state = (page) =>
  page.evaluate(() => {
    const q = new URLSearchParams(location.search);
    const labels = [...document.querySelectorAll('[aria-label="Bloklar"] button')];
    const group = document.querySelector('[aria-label="Bloklar"]');
    return {
      seat: q.get("seat"),
      block: q.get("block"),
      labels: group && !group.hidden ? labels.filter((b) => b.style.visibility === "visible").map((b) => b.textContent) : [],
      active: labels.find((b) => b.getAttribute("aria-current"))?.textContent ?? null,
      card: Boolean(document.querySelector('section[aria-labelledby="seat-title"]')),
      back: [...document.querySelectorAll('nav[aria-label="Geri dön"] button')].map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent.trim(), visible: r.top >= 0 && r.bottom <= innerHeight && r.height >= 44 };
      }),
      hint: document.querySelector('p[class*="hint"]')?.textContent ?? null,
      cardOpen: document.querySelector('section[aria-labelledby="seat-title"] [aria-expanded]')?.getAttribute("aria-expanded") === "true",
      cardTop: document.querySelector('section[aria-labelledby="seat-title"]')?.getBoundingClientRect().top ?? null,
    };
  });

async function pointOf(page, link, part) {
  return page.evaluate((l, p) => window.__seatviewPoint(l, p), link, part);
}

/**
 * First seat (given rows, numbers 1–16 of the given blocks) whose person's
 * head is well on screen. From a seat only the own row and the row in front
 * are used: heads further ahead hide behind the people in between.
 */
async function visibleSeat(page, blocks, box, rows) {
  for (const b of blocks) {
    for (const row of rows) {
      for (let n = 1; n <= 16; n++) {
        const xy = await pointOf(page, `${b}:${row}:${n}`, "head");
        if (xy && xy[0] > box[0] && xy[0] < box[2] && xy[1] > box[1] && xy[1] < box[3]) return `${b}:${row}:${n}`;
      }
    }
  }
  return null;
}

/** First candidate whose point is on the canvas itself (not under a letter, the bar, the hint or the card). */
async function onCanvas(page, links, part = "head") {
  for (const link of links) {
    const xy = await pointOf(page, link, part);
    if (!xy) continue;
    const free = await page.evaluate(([x, y]) => x > 8 && y > 8 && x < innerWidth - 8 && y < innerHeight - 8 && document.elementFromPoint(x, y)?.tagName === "CANVAS", xy);
    if (free) return link;
  }
  return null;
}

/** Any seat of a block whose person's head is visible and free on the canvas, middle rows first. */
async function anyOnCanvas(page, block, skip = null) {
  return page.evaluate(
    (b, no) => {
      const found = [];
      const order = [10, 8, 12, 6, 14, 5, 16, 4, 18, 3, 20, 2, 11, 9, 13, 7, 15, 17, 19, 21];
      for (const row of order) {
        for (const n of [6, 4, 8, 3, 10, 5, 7, 2, 9, 12]) {
          const link = `${b}:${row}:${n}`;
          if (link === no) continue;
          const xy = window.__seatviewPoint(link, "head");
          if (!xy) continue;
          const [x, y] = xy;
          if (x > 8 && y > 8 && x < innerWidth - 8 && y < innerHeight - 8 && document.elementFromPoint(x, y)?.tagName === "CANVAS") found.push([link, xy]);
        }
      }
      // Only a head that is really in view: another person may be drawn in front of it.
      const drawn = window.__seatviewVisible(found.map((f) => f[1]));
      return found.find(([link], i) => drawn[i] === window.__seatviewIndex(link))?.[0] ?? null;
    },
    block,
    skip,
  );
}

const asId = (label) => label?.toLowerCase().replace(/ /g, "-");

async function tapOrClick(page, device, xy) {
  if (device === "phone") await page.touchscreen.tap(xy[0], xy[1]);
  else await page.mouse.click(xy[0], xy[1]);
}

async function clickSeat(page, device, link, part = "head") {
  if (!link) throw new Error("no seat on screen to click");
  const xy = await pointOf(page, link, part);
  if (!xy) throw new Error(`${link} ${part} not on screen`);
  return step(page, () => tapOrClick(page, device, xy));
}

/** Presses a button that does not move the camera. */
async function pressButton(page, text) {
  await page.evaluate((t) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === t)?.click(), text);
  await sleep(400);
}

async function clickButton(page, text) {
  return step(page, () =>
    page.evaluate((t) => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === t);
      b?.click();
    }, text),
  );
}

/** Finger swipe with real touch events. */
async function swipe(page, x, y0, y1) {
  const t = await page.touchscreen.touchStart(x, y0);
  for (let i = 1; i <= 6; i++) {
    await t.move(x, y0 + ((y1 - y0) * i) / 6);
    await sleep(16);
  }
  await t.end();
  await sleep(500);
}

/** Phone seat card: closed strip, tap and swipe up open it, swipe down and Esc close it. */
async function checkSheet(page, seatNow) {
  const box = () =>
    page.evaluate(() => {
      const c = document.querySelector('section[aria-labelledby="seat-title"]');
      const r = c.getBoundingClientRect();
      return { top: r.top, h: r.height, text: c.querySelector("button").innerText.replace(/\s+/g, " ") };
    });
  const b = await box();
  check(!(await state(page)).cardOpen && b.h <= 90, `card starts closed, ${Math.round(b.h)} px: "${b.text}"`);
  await page.touchscreen.tap(150, b.top + 30);
  await sleep(500);
  let s = await state(page);
  check(s.cardOpen && s.cardTop >= 844 * 0.49, `tap opens it (top at ${Math.round(s.cardTop)} px)`);
  const first = await page.evaluate(() => document.querySelector("#seat-details").firstElementChild.getAttribute("aria-label"));
  check(first === "Seyirci", "audience switch comes first");
  await swipe(page, 150, s.cardTop + 20, s.cardTop + 160);
  check(!(await state(page)).cardOpen, "swipe down closes it");
  await swipe(page, 150, b.top + 40, b.top - 100);
  check((await state(page)).cardOpen, "swipe up opens it");
  await page.keyboard.press("Escape");
  await sleep(500);
  s = await state(page);
  check(!s.cardOpen && s.seat === seatNow, "Esc closes the card and stays in the seat");
}

async function run(device, motion) {
  console.log(`\n== ${device}, prefers-reduced-motion: ${motion} ==`);
  const { page, context } = await open(device, motion);
  let s = await state(page);
  check(s.labels.length >= 13, `overview: ${s.labels.length} letters (${s.labels.join(" ")})`);

  // First-visit hint: lets clicks through, gone after about 4 s, not shown again.
  const hintOff = await page.evaluate(() => {
    const h = document.querySelector('p[class*="hint"]');
    return h ? getComputedStyle(h).pointerEvents : null;
  });
  check(s.hint !== null && hintOff === "none", `first visit hint "${s.hint}", pointer-events ${hintOff}`);
  await page.waitForFunction(() => !document.querySelector('p[class*="hint"]'), { timeout: 6000 }).catch(() => {});
  check((await state(page)).hint === null, "hint gone by itself");
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => (window.__seatview?.frames.length ?? 0) > 60 && window.__seatviewPoint, { timeout: 90000 });
  await sleep(800);
  check((await state(page)).hint === null, "no hint on the second visit");

  if (device === "desktop") {
    const hl = await onCanvas(page, ["l:6:5", "l:3:8", "l:4:12"]);
    const xy = await pointOf(page, hl, "head");
    await page.mouse.move(xy[0], xy[1]);
    await sleep(300);
    const tip = await page.evaluate(() => document.querySelector('[class*="tip"]:not([hidden])')?.textContent ?? null);
    const [, hr, hn] = hl.split(":");
    check(tip === `L blok, ${hr}. sıra, ${hn} numara`, `hover label: "${tip}"`);
  }

  // 1. Seat from the overview (a click on the head of the person sitting there).
  const first = await onCanvas(page, ["l:6:5", "l:3:8", "l:2:4", "l:4:12", "l:18:6"]);
  let m = await clickSeat(page, device, first);
  s = await state(page);
  console.log(`  overview → seat ${first} (click on the head): ${fmt(m)}`);
  check(s.seat === first && s.card, `one click, seated in ${first} (card ${s.card})`);
  check(s.labels.length === 0, "no letters in the seat view");
  check(s.back.length === 2 && s.back.every((b) => b.visible), `back buttons: ${s.back.map((b) => `${b.text}${b.visible ? "" : " (NOT visible)"}`).join(", ")}`);
  check(m[0]?.kind === "overviewToSeat", `flight on by default (reduced motion: ${motion})`);
  if (device === "phone") await checkSheet(page, first);
  else {
    check(!s.cardOpen, "card starts compact");
    await page.click('section[aria-labelledby="seat-title"] [aria-expanded]');
    check((await state(page)).cardOpen, '"Detay" opens the rest');
    await page.keyboard.press("Escape");
    await sleep(200);
    s = await state(page);
    check(!s.cardOpen && s.seat === first, "Esc closes the details and stays in the seat");
  }

  if (device === "desktop") {
    // 2. Another seat in the same block, clicked on its person from the seat view.
    const same = await visibleSeat(page, ["l"], [520, 160, 1400, 860], [Number(first.split(":")[1]) - 1]);
    m = await clickSeat(page, device, same);
    s = await state(page);
    console.log(`  seat → seat in the same block (${same}): ${fmt(m)}`);
    check(s.seat === same, `seated in ${s.seat}`);
    // 3. A seat in another block, from the seat view.
    // First person of the neighbouring blocks that is well on screen (not under the card or bar).
    // Another block from the seat view: with the audience switched to "Boş"
    // (empty), click a seat pan of block D, in view left of the pit.
    await pressButton(page, "Boş");
    const pick = await onCanvas(
      page,
      ["d:3:4", "d:2:5", "d:4:6", "d:5:3", "d:1:6", "d:3:8"],
      "seat",
    );
    m = await clickSeat(page, device, pick, "seat");
    s = await state(page);
    console.log(`  seat → seat in another block (aimed at ${pick} seat pan, empty audience): ${fmt(m)}`);
    // The seat in front of the aimed one may be what is visible there, so any seat outside L counts.
    check(Boolean(s.seat) && !s.seat.startsWith("l:"), `one click, seated in ${s.seat}`);
    await pressButton(page, "Dolu");
  }

  // 4. "Başka koltuk": block view from above, letters back, current one marked.
  m = await clickButton(page, "Başka koltuk");
  s = await state(page);
  const blk = s.block;
  console.log(`  "Başka koltuk" → block ${blk}: ${fmt(m)}`);
  check(s.labels.length >= 5 && asId(s.active) === blk, `letters after coming back: ${s.labels.length} (${s.labels.join(" ")}), active ${s.active}`);
  check(s.back.length === 1 && s.back[0].text === "Tüm bloklar" && s.back[0].visible, "block view: Tüm bloklar button visible");

  // Click on a head in the block view: must pick that person's seat (one click).
  const target = await anyOnCanvas(page, blk);
  m = await clickSeat(page, device, target);
  s = await state(page);
  console.log(`  block → seat ${target} (click on the head): ${fmt(m)}`);
  check(s.seat === target, `one click on the head, seated in ${s.seat}`);

  // A seat in another block from the block view.
  await clickButton(page, "Başka koltuk");
  let other = null;
  for (const b of ["m", "l", "k", "d", "e", "c"]) if (b !== blk && !other) other = await anyOnCanvas(page, b);
  m = await clickSeat(page, device, other);
  s = await state(page);
  console.log(`  block → seat in another block ${other}: ${fmt(m)}`);
  check(s.seat === other, `seated in ${s.seat}`);

  let lastSeat = other;
  // Redirect during a move (desktop, motion on): a second click mid-flight.
  if (device === "desktop") {
    await clickButton(page, "Başka koltuk");
    const b2 = (await state(page)).block;
    const la = await anyOnCanvas(page, b2);
    const pa = await pointOf(page, la, "head");
    let lb = null;
    m = await step(page, async () => {
      await page.mouse.click(pa[0], pa[1]);
      await sleep(900); // 0.3 s glow, then 0.6 s into the flight
      // Second target picked mid-flight, where it is on screen right now.
      lb = await anyOnCanvas(page, b2, la);
      const pb = await pointOf(page, lb, "head");
      await page.mouse.click(pb[0], pb[1]);
    });
    s = await state(page);
    console.log(`  click during a move (${la}, then ${lb} after 0.9 s): ${fmt(m)}; seated in ${s.seat}`);
    // The second click may hit the person in front of the aimed one (the camera keeps moving), so any other seat counts.
    check(Boolean(s.seat) && s.seat !== la && m.length === 1 && m[0].movingFrames >= m[0].frames - 2, "redirected smoothly in one continuous move");
    lastSeat = s.seat;
  }

  // 5. "Tüm bloklar" from the seat view.
  m = await clickButton(page, "Tüm bloklar");
  s = await state(page);
  console.log(`  "Tüm bloklar" → overview: ${fmt(m)}`);
  check(!s.seat && !s.block && s.labels.length >= 13, `overview, ${s.labels.length} letters`);

  // 6. Browser Back returns to the seat, Esc steps back again, Forward redoes.
  m = await step(page, () => page.evaluate(() => history.back()));
  s = await state(page);
  console.log(`  browser Back → ${s.seat ?? s.block ?? "overview"}: ${fmt(m)}`);
  check(s.seat === lastSeat, `Back returns to the seat visited before (${lastSeat})`);
  m = await step(page, () => page.keyboard.press("Escape"));
  s = await state(page);
  console.log(`  Esc → ${s.seat ?? `block ${s.block}` ?? "overview"}: ${fmt(m)}`);
  check(Boolean(s.block) && !s.seat, "Esc steps back to the block view visited before");
  m = await step(page, () => page.evaluate(() => history.forward()));
  s = await state(page);
  console.log(`  browser Forward → ${s.seat}: ${fmt(m)}`);
  check(s.seat === lastSeat, "Forward goes to the seat again");

  // Letter in the block view moves to that block.
  await clickButton(page, "Başka koltuk");
  m = await step(page, () =>
    page.evaluate(() => {
      const b = [...document.querySelectorAll('[aria-label="Bloklar"] button')].find((x) => x.style.visibility === "visible" && !x.getAttribute("aria-current") && x.textContent.length === 1);
      window.__picked = b?.textContent;
      b?.click();
    }),
  );
  s = await state(page);
  const picked = await page.evaluate(() => window.__picked);
  console.log(`  letter ${picked} in the block view → block ${s.block}: ${fmt(m)}`);
  check(s.block === asId(picked) && s.active === picked, `moved to block ${picked}, letter marked as current`);

  // Settings: switch the motion off, the choice is saved and the camera jumps.
  await page.click('button[aria-label="Ayarlar"]');
  await sleep(200);
  await page.click('button[role="switch"]');
  const saved = await page.evaluate(() => localStorage.getItem("seatview.cameraMotion"));
  const before = (await state(page)).block;
  await page.keyboard.press("Escape");
  await sleep(300);
  const menuOpen = await page.evaluate(() => Boolean(document.querySelector("#scene-settings")));
  check(!menuOpen && (await state(page)).block === before, "Esc closes the settings and nothing else");
  m = await clickButton(page, "Tüm bloklar");
  console.log(`  after switching "Kamera geçişi" off: ${fmt(m)}; saved "${saved}"`);
  check(m[0]?.kind === "jump" && saved === "off", "saved choice wins: no flight");
  await context.close();
}

const motions = process.argv[3] ? [process.argv[3]] : ["reduce", "no-preference"];
for (const motion of motions) {
  for (const device of ["desktop", "phone"]) await run(device, motion);
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
