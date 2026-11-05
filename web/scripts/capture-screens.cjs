/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script run outside the app */
// Takes the landing-page screenshots from a running app filled by scripts/seed-screens.ts.
//   node scripts/capture-screens.cjs <base url> <locale> <runId> <shareToken> <email> <out dir>
// Writes PNGs at 2x; convert them to WebP into public/screens/<locale>/ (see the README section).
const { chromium } = require("playwright");

const [, , base, locale, runId, shareToken, email, out] = process.argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: locale === "pl" ? "pl-PL" : "en-GB" });
  // The hero picture: a slightly smaller window, so its text stays readable on the landing page.
  const heroCtx = await browser.newContext({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 2, locale: locale === "pl" ? "pl-PL" : "en-GB" });
  const page = await ctx.newPage();
  const login = await page.request.post(`${base}/api/auth/login`, { data: { email, password: "screens only 123456" } });
  if (!login.ok()) throw new Error(`login ${login.status()}`);

  // Demo-only notes ("Demo mode…", "demo" badges, "fictional creator") are for people trying the
  // demo, not for a picture of the product: they're taken off the page before each shot.
  const tidyPage = () => {
      const leaves = [...document.querySelectorAll("body *")].filter((e) => e.children.length === 0 || e.tagName === "P");
      for (const e of leaves) {
        const text = (e.textContent ?? "").trim();
        if (/^(Tryb demo|Demo mode)/.test(text)) (e.closest("div[class*='border'], p") ?? e).remove();
        else if (/^demo$/i.test(text) || /\(demo\)$/.test(text) || /^Demo · /i.test(text)) e.remove();
      }
      // "Lumi Skin is a fictional demo brand: vegan…" reads as a product description without the note.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        n.textContent = n.textContent
          .replace(/ to fikcyjna marka demo: /g, " to ")
          .replace(/ is a fictional demo brand: /g, " makes ")
          .replace(/ to fikcyjna aplikacja demo z /g, " to aplikacja z ")
          .replace(/ is a fictional demo app with /g, " is an app with ");
      }
      // The guided demo card on Today.
      [...document.querySelectorAll("section, div.card")].filter((s) => /Tak działa Nabloki|How Nabloki works|Zobacz Nabloki w 5|See Nabloki in 5/.test(s.querySelector("h2, h3, p")?.textContent ?? "")).forEach((s) => s.remove());
  };
  const tidy = () => page.evaluate(tidyPage);
  const shot = async (name, clip) => {
    await tidy();
    await sleep(900);
    await page.screenshot({ path: `${out}/${name}.png`, clip });
    console.log("ok", name);
  };
  const scrollPreviewTo = (re) =>
    page.evaluate((src) => {
      const re = new RegExp(src, "i");
      const el = [...document.querySelectorAll("h2, h3, p.eyebrow")].find((e) => re.test(e.textContent ?? ""));
      el?.scrollIntoView({ block: "start" });
    }, re);

  // Hero: the agent at work — conversations with creators and the decisions waiting for a person.
  {
    const hero = await heroCtx.newPage();
    const res = await hero.request.post(`${base}/api/auth/login`, { data: { email, password: "screens only 123456" } });
    if (!res.ok()) throw new Error(`login ${res.status()}`);
    await hero.goto(`${base}/${locale}/app/${runId}?tab=deals`, { waitUntil: "networkidle" });
    await sleep(2500);
    await hero.evaluate(tidyPage);
    await sleep(600);
    await hero.screenshot({ path: `${out}/hero.png` });
    console.log("ok hero");
  }

  // The plan with the chat (for step 1).
  await page.goto(`${base}/${locale}/app/${runId}`, { waitUntil: "networkidle" });
  await sleep(2500);

  // 1. Describe: the chat with the agent's campaign proposals.
  // Steps: 4:3 pictures (960×720 at 2x).
  await shot("step-1", { x: 0, y: 64, width: 960, height: 720 });

  // 2. Plan: the creators the agent picked, next to the chat.
  await scrollPreviewTo("^(Twórcy|Polecani twórcy|Creators|Recommended creators)");
  await shot("step-2", { x: 320, y: 64, width: 960, height: 720 });

  // 3. Client approval: the client's page from the share link (centred).
  await page.goto(`${base}/${locale}/share/${shareToken}`, { waitUntil: "networkidle" });
  await sleep(2000);
  await page.evaluate(() => {
    const h = [...document.querySelectorAll("h2, h3")].find((e) => /^(Kampanie|Campaigns)/.test(e.textContent ?? ""));
    if (h) window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 120);
  });
  await shot("step-3", { x: 160, y: 0, width: 960, height: 720 });

  // 4. Conversations and results: the negotiations board.
  await page.goto(`${base}/${locale}/app/${runId}?tab=deals`, { waitUntil: "networkidle" });
  await sleep(2500);
  await scrollPreviewTo("^(Do decyzji|To decide)");
  await page.evaluate(() => document.querySelector("#preview-pane, main")?.scrollBy(0, -16));
  await shot("step-4", { x: 320, y: 64, width: 960, height: 720 });

  // Phone: Today on a phone (the hero shows a notification over it).
  {
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: locale === "pl" ? "pl-PL" : "en-GB" });
    const phone = await phoneCtx.newPage();
    const res = await phone.request.post(`${base}/api/auth/login`, { data: { email, password: "screens only 123456" } });
    if (!res.ok()) throw new Error(`login ${res.status()}`);
    await phone.goto(`${base}/${locale}/app`, { waitUntil: "networkidle" });
    await sleep(2500);
    await phone.evaluate(tidyPage);
    await sleep(600);
    await phone.screenshot({ path: `${out}/phone.png` });
    console.log("ok phone");
  }

  // Today: what waits for the person.
  await page.goto(`${base}/${locale}/app`, { waitUntil: "networkidle" });
  await sleep(2500);
  await shot("today");

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
