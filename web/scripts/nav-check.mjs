// Navigation and camera motion check in a real browser (Edge, GPU):
// runs once with prefers-reduced-motion "reduce" and once "no-preference",
// on desktop (mouse) and on a 390 px phone (touch). Clicks real seats and heads
// on screen (positions from window.__seatviewPoint, ?debug=1), checks where
// each click leads, which block letters show, the back buttons, browser Back
// and Esc, and reports every camera move: kind, duration, frames with movement.
//
//   node scripts/nav-check.mjs [origin]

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
  await sleep(800);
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
      hint: document.querySelector('[role="status"]')?.textContent ?? null,
      notice: Boolean([...document.querySelectorAll("p")].find((p) => p.textContent === "Cihazında animasyonlar kapalı.")),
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

/** Any seat of a block whose person's head is free on the canvas, middle rows first. */
async function anyOnCanvas(page, block, skip = null) {
  return page.evaluate(
    (b, no) => {
      const order = [10, 8, 12, 6, 14, 5, 16, 4, 18, 3, 20, 2, 11, 9, 13, 7, 15, 17, 19, 21];
      for (const row of order) {
        for (const n of [6, 4, 8, 3, 10, 5, 7, 2, 9, 12]) {
          const link = `${b}:${row}:${n}`;
          if (link === no) continue;
          const xy = window.__seatviewPoint(link, "head");
          if (!xy) continue;
          const [x, y] = xy;
          if (x > 8 && y > 8 && x < innerWidth - 8 && y < innerHeight - 8 && document.elementFromPoint(x, y)?.tagName === "CANVAS") return link;
        }
      }
      return null;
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

async function run(device, motion) {
  console.log(`\n== ${device}, prefers-reduced-motion: ${motion} ==`);
  const { page, context } = await open(device, motion);
  let s = await state(page);
  check(s.labels.length >= 13, `overview: ${s.labels.length} letters (${s.labels.join(" ")}); hint "${s.hint}"`);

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
  if (motion === "reduce") check(s.notice, "reduced motion notice shown after the first jump");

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
  check(s.labels.length >= 5 && asId(s.active) === blk, `letters after coming back: ${s.labels.length} (${s.labels.join(" ")}), active ${s.active}; hint "${s.hint}"`);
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
  if (device === "desktop" && motion !== "reduce") {
    await clickButton(page, "Başka koltuk");
    const b2 = (await state(page)).block;
    const la = await anyOnCanvas(page, b2);
    const pa = await pointOf(page, la, "head");
    let lb = null;
    m = await step(page, async () => {
      await page.mouse.click(pa[0], pa[1]);
      await sleep(500);
      // Second target picked mid-flight, where it is on screen right now.
      lb = await anyOnCanvas(page, b2, la);
      const pb = await pointOf(page, lb, "head");
      await page.mouse.click(pb[0], pb[1]);
    });
    s = await state(page);
    console.log(`  click during a move (${la}, then ${lb} after 0.5 s): ${fmt(m)}; seated in ${s.seat}`);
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

  if (motion === "reduce") {
    // Turning the motion on from the notice replays the last move once and is saved.
    const shown = (await state(page)).notice;
    m = await clickButton(page, "Kamera geçişini aç");
    const saved = await page.evaluate(() => localStorage.getItem("seatview.cameraMotion"));
    console.log(`  "Kamera geçişini aç": ${fmt(m)}; saved "${saved}"`);
    check(shown && m.length === 1 && m[0].kind !== "jump" && saved === "on", "replayed the move once and saved the choice");
    m = await clickButton(page, "Tüm bloklar");
    console.log(`  next move after turning it on: ${fmt(m)}`);
    check(m[0]?.kind === "orbit", "saved choice wins over the system setting");
  }
  await context.close();
}

for (const motion of ["reduce", "no-preference"]) {
  for (const device of ["desktop", "phone"]) await run(device, motion);
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
