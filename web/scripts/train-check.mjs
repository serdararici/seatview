// Train page check in a real browser: screenshots of all cars and of the main
// states, sideways overflow, touch targets, direction, filters, search, links,
// keyboard, and that nothing is requested from other sites. The parts run at
// the same time. Needs a running server.
//
//   node scripts/train-check.mjs [origin]

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const origin = process.argv[2] ?? "http://localhost:3123";
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
mkdirSync(out, { recursive: true });
let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}`);
};

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new" });
const sizes = {
  desktop: { width: 1440, height: 900 },
  laptop: { width: 1366, height: 768 },
  tablet: { width: 820, height: 1180, isMobile: true, hasTouch: true },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  small: { width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const foreign = new Set();

async function open(size, query = "") {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(sizes[size]);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  page.on("request", (r) => {
    if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) foreign.add(r.url());
  });
  page.on("pageerror", (e) => check(false, `page error: ${e}`));
  await page.goto(`${origin}/tren/yht${query}`, { waitUntil: "load" });
  await page.waitForSelector("main button");
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const button = (page, text, scope = "main") =>
  page.evaluateHandle((t, s) => [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent.trim().startsWith(t)), text, scope);
const click = async (page, text, scope) => (await button(page, text, scope)).evaluate((b) => b.click());
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));
const search = (page) => new URL(page.url()).search;
const facts = (page) => page.$$eval("dl div", (d) => Object.fromEntries(d.map((e) => [e.children[0].textContent, e.children[1].textContent])));

/** Sideways scrolling and small targets on the page as it is now. */
async function layout(page, label) {
  const r = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small: [...document.querySelectorAll("main button, main select, main input, header a:not([href^='#'])")]
      .map((e) => [e.textContent.slice(0, 12), e.getBoundingClientRect()])
      .filter(([, b]) => b.width > 0 && (b.width < 43.5 || b.height < 43.5))
      .map(([t, b]) => `${t} ${b.width.toFixed(1)}x${b.height.toFixed(1)}`),
  }));
  check(r.over <= 0, `${label}: no sideways scrolling (${r.over})`);
  check(r.small.length === 0, `${label}: targets >= 44 px ${r.small.slice(0, 3)}`);
}

async function cars(train, count, size) {
  const page = await open(size, `?tren=${train}&yon=sag&vagon=1`);
  for (let n = 1; n <= count; n++) {
    await page.evaluate((k) => document.querySelectorAll("[role=tab]")[k].click(), n - 1);
    await page.waitForFunction((k) => document.querySelector("h2").textContent.startsWith(`${k}.`), {}, n);
    const plan = await page.$('[role=group][aria-label$="koltukları"]');
    await plan.screenshot({ path: path.join(out, `train-${size}-${train}-car${n}.png`) });
    if (n === 1 || n === 2 || n === 5) await layout(page, `${size}, ${train} cars, car ${n}`);
  }
  await page.close();
}

async function states(size) {
  const shot = (page, name, fullPage = false) => page.screenshot({ path: path.join(out, `train-${size}-${name}.png`), fullPage });
  const a = await open(size);
  await layout(a, `${size}, questions`);
  await shot(a, "questions", true);
  await a.close();
  const b = await open(size, "?tren=8&yon=sag&vagon=5&koltuk=13a");
  await settle(b);
  await layout(b, `${size}, seat`);
  const free = await b.evaluate(() => {
    const s = document.querySelector("#koltuk-5-13a").getBoundingClientRect();
    return document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)?.closest("button")?.id;
  });
  check(free === "koltuk-5-13a", `${size}: the seat of the link is in view and not covered (${free})`);
  await shot(b, "seat");
  if (sizes[size].width < 720) {
    // Phones: a slim strip first, all facts on tap; Escape closes the facts, then the seat.
    const strip = () =>
      b.evaluate(() => {
        const e = document.querySelector("section[aria-labelledby=koltuk-baslik]");
        const t = e.querySelector("button");
        return { height: e.getBoundingClientRect().height, text: t.innerText.replace(/\s+/g, " ").trim(), open: t.getAttribute("aria-expanded"), facts: e.querySelector("dl").checkVisibility() };
      });
    let s = await strip();
    check(s.height <= 100 && !s.facts && s.open === "false", `${size}: slim card, ${s.height} px`);
    check(/^5\. vagon, 13a Camı tam, doğrulanmadı Ters gidiş$/.test(s.text), `${size}: slim card says "${s.text}"`);
    await b.tap("section[aria-labelledby=koltuk-baslik] button");
    await settle(b);
    s = await strip();
    check(s.facts && s.open === "true" && (await facts(b))["Yeri"] === "Cam tarafı", `${size}: a tap opens all facts (${Math.round(s.height)} px)`);
    await layout(b, `${size}, open card`);
    await shot(b, "seat-open");
    await b.keyboard.press("Escape");
    await settle(b);
    check((await strip()).open === "false" && search(b).includes("koltuk=13a"), `${size}: Escape closes the facts, the seat stays`);
    await b.tap("section[aria-labelledby=koltuk-baslik] button");
    await settle(b);
  }
  await b.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await click(b, "Kapat");
  await click(b, "Camı tam");
  await settle(b);
  await shot(b, "filter", true);
  await b.close();
  const l = await open(size, "?tren=8&yon=sag&vagon=2&koltuk=1a");
  await settle(l);
  await layout(l, `${size}, loca seat`);
  await shot(l, "loca");
  await l.close();
  const c = await open(size, "?tren=6&yon=bilinmiyor&vagon=1");
  await shot(c, "six", true);
  await c.close();
}

async function questions() {
  const page = await open("desktop");
  await click(page, "Sağda");
  await settle(page);
  check(search(page) === "?yon=sag" && !(await page.$("[role=tab]")), "one answer does not open the plan");
  await click(page, "8");
  await page.waitForSelector("[role=tab]");
  await settle(page);
  check(search(page) === "?tren=8&yon=sag&vagon=1", `both answers open the plan (${search(page)})`);
  check(await page.evaluate(() => document.activeElement.getAttribute("aria-label") === "Vagon planı"), "focus goes to the plan");
  await page.goBack();
  await settle(page);
  check(!(await page.$("[role=tab]")), "back returns to the questions");
  await page.close();
}

async function seats() {
  const page = await open("desktop", "?tren=8&yon=sag&vagon=5&koltuk=13a");
  let f = await facts(page);
  check(f.Cam === "Cam tam (yolcu bildirimi, doğrulanmadı)" && f["Yön"] === "Ters gidiş" && f["Yeri"] === "Cam tarafı", `5/13a, label right: ${JSON.stringify(f)}`);
  await click(page, "Solda");
  await settle(page);
  f = await facts(page);
  check(f["Yön"] === "Düz gidiş" && search(page).includes("yon=sol"), `5/13a, label left: ${f["Yön"]}`);
  await click(page, "Bilmiyorum");
  await settle(page);
  f = await facts(page);
  check(!("Yön" in f) && (await (await button(page, "Düz gidiş")).evaluate((b) => !b)), "unknown side: no direction, no filter for it");
  check(!(await page.$eval("#koltuk-5-13a", (b) => b.ariaLabel)).includes("gidiş"), "unknown side: no direction in the seat label");
  await click(page, "14b", "[role=group]");
  await settle(page);
  f = await facts(page);
  check(f["Sıranın camı"] === "Bilmiyoruz" && f["Yeri"] === "Koridor tarafı", `aisle seat in an unlisted row: ${JSON.stringify(f)}`);

  // Compartments: the window is only drawn on the ticket screen, so it is no "clear" one.
  const loca = await open("desktop", "?tren=8&yon=sag&vagon=2&koltuk=1a");
  check((await facts(loca)).Cam === "Çizimde pencere var, trende doğrulanmadı", `loca: ${(await facts(loca)).Cam}`);
  check((await loca.$$eval('[role=group] [data-state="drawn"]', (e) => e.length)) === 3, "loca: one drawn window per compartment");
  await click(loca, "Camı tam");
  await settle(loca);
  check((await loca.$eval("#koltuk-2-1a", (b) => b.dataset.match)) === "false", "loca: not in the filter for clear windows");
  await loca.close();

  // Search: "4" and "9H", "2A", "1a".
  const find = async (car, seat) => {
    await page.select("form select", String(car));
    await page.$eval("form input", (i) => i.select());
    await page.type("form input", seat);
    await page.keyboard.press("Enter");
    await settle(page);
    return page.$eval("form [role=alert]", (e) => e.textContent);
  };
  check(/kafeterya/.test(await find(3, "1a")), "search: car without seats");
  check(/tekerlekli/.test(await find(4, "9H")), "search: wheelchair space");
  check((await find(4, "1a")) === "4. vagonda 1a koltuğu yok.", "search: missing seat");
  check((await find(2, "7A")) === "" && search(page).endsWith("vagon=2&koltuk=7a") && (await page.evaluate(() => document.activeElement.id)) === "koltuk-2-7a", `search opens and focuses the seat (${search(page)})`);

  // Keyboard: one Tab stop, arrows walk, Enter picks, Escape closes.
  check((await page.$$eval('[id^="koltuk-2-"]', (b) => b.filter((e) => e.tabIndex === 0).length)) === 1, "one Tab stop in the plan");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  check((await page.evaluate(() => document.activeElement.id)) === "koltuk-2-8b", "arrow keys walk through the plan");
  await page.keyboard.press("Enter");
  await settle(page);
  check(search(page).endsWith("koltuk=8b"), "Enter picks the seat");
  await page.keyboard.press("Escape");
  await settle(page);
  check(!search(page).includes("koltuk") && (await page.evaluate(() => document.activeElement.id)) === "koltuk-2-8b", "Escape closes the card, focus stays at the seat");
  await page.close();

  const six = await open("desktop", "?tren=6&yon=sag&vagon=2&koltuk=99z");
  check(/hiç cam bilgimiz yok/.test(await six.$eval("main", (m) => m.textContent)) && (await (await button(six, "Camı tam")).evaluate((b) => !b)), "6 cars: says that there is no window data");
  check((await six.$eval("form [role=alert]", (e) => e.textContent)) === "2. vagonda 99z koltuğu yok.", "a link to a missing seat says so");
  await six.close();
}

const started = Date.now();
const results = await Promise.allSettled([cars(6, 6, "desktop"), cars(8, 8, "desktop"), cars(6, 6, "small"), cars(8, 8, "small"), cars(8, 8, "laptop"), ...["desktop", "tablet", "phone", "small"].map(states), questions(), seats()]);
for (const r of results) if (r.status === "rejected") check(false, `stopped: ${r.reason}`);
check(foreign.size === 0, `no request to other sites ${[...foreign]}`);
await browser.close();
console.log(failures ? `${failures} FAILED` : "all ok", `(${Math.round((Date.now() - started) / 1000)} s)`);
process.exit(failures ? 1 : 0);
