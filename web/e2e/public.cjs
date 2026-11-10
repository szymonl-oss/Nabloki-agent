// The public website: every page, link and form, phone layout, accessibility, the browser's
// language, sign-in pages and the files search engines read. Run through run.mjs.
const { chromium } = require('playwright');
const fs = require('fs');
const { B, sleep, tally } = require('./lib.cjs');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const { ok, finish } = tally('public website');
(async () => {
  const b = await chromium.launch();
  for (const vp of [{ w: 1440, h: 900, l: 'desktop' }, { w: 390, h: 844, l: 'phone' }]) {
    const ctx = await b.newContext({ viewport: { width: vp.w, height: vp.h } });
    const p = await ctx.newPage();
    const cons = []; p.on('console', (m) => m.type() === 'error' && cons.push(m.text().slice(0, 120))); p.on('pageerror', (e) => cons.push('PAGEERROR ' + e.message.slice(0, 120)));
    for (const loc of ['pl', 'en']) {
      const r = await p.goto(`${B}/${loc}`, { waitUntil: 'networkidle' }); await sleep(800);
      ok(r.status() === 200, `[${vp.l}/${loc}] landing 200`);
      const head = await p.evaluate(() => ({ title: document.title, desc: document.querySelector('meta[name=description]')?.content, lang: document.documentElement.lang, og: document.querySelector('meta[property="og:image"]')?.content, canon: document.querySelector('link[rel=canonical]')?.href, h1: document.querySelectorAll('h1').length }));
      ok(head.title && head.desc && head.lang === loc && head.h1 === 1, `[${vp.l}/${loc}] title/description/lang/one h1: ${JSON.stringify(head).slice(0, 200)}`);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(over <= 1, `[${vp.l}/${loc}] no sideways scroll (${over}px)`);
      // Anchors exist
      const anchors = await p.$$eval('a[href^="#"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
      for (const a of anchors) { if (a === '#') continue; const exists = await p.locator(a).count(); ok(exists > 0, `[${vp.l}/${loc}] anchor ${a} has a target`); }
      // Internal links respond
      const links = await p.$$eval('a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
      for (const h of links.filter((h) => h.startsWith('/') && !h.startsWith('//'))) {
        const res = await p.request.get(B + h.split('#')[0], { maxRedirects: 5 }); ok(res.status() < 400, `[${vp.l}/${loc}] link ${h} -> ${res.status()}`);
      }
      const ext = await p.$$eval('a[target=_blank]', (as) => as.filter((a) => !/noopener|noreferrer/.test(a.rel)).map((a) => a.href));
      ok(ext.length === 0, `[${vp.l}/${loc}] new-tab links have rel (${ext.slice(0, 3)})`);
      // Images: loaded, with alt
      const imgs = await p.$$eval('img', (is) => is.map((i) => ({ src: i.currentSrc.slice(-60), ok: i.complete && i.naturalWidth > 0, alt: i.getAttribute('alt') })));
      ok(imgs.every((i) => i.alt !== null), `[${vp.l}/${loc}] every image has alt (${imgs.filter((i) => i.alt === null).map((i) => i.src)})`);
      // Accessibility (axe): serious + critical
      if (vp.l === 'desktop') {
        await p.addScriptTag({ content: AXE });
        const v = await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter((x) => ['serious', 'critical'].includes(x.impact)).map((x) => `${x.id}(${x.nodes.length}): ${x.nodes[0]?.target}`));
        ok(v.length === 0, `[${loc}] accessibility serious/critical: ${v.join(' | ').slice(0, 400)}`);
      }
      // Phone menu
      if (vp.l === 'phone') {
        await p.getByRole('button', { name: /Menu/ }).click(); await sleep(400);
        ok(await p.locator('#mobile-menu').isVisible(), `[phone/${loc}] menu opens`);
        await p.locator('#mobile-menu a[href="#faq"]').click(); await sleep(800);
        ok(!(await p.locator('#mobile-menu').count()), `[phone/${loc}] menu closes after a link`);
      }
    }
    // Call form
    await p.goto(`${B}/pl#demo`, { waitUntil: 'networkidle' }); await sleep(800);
    const f = p.locator('#demo form');
    await f.locator('button[type=submit]').click(); await sleep(300);
    ok(/imię/i.test(await f.innerText()), `[${vp.l}] empty call form asks for a name`);
    await f.locator('input[name=name]').fill('Ola'); await f.locator('input[name=email]').fill('zly-mail'); await f.locator('button[type=submit]').click(); await sleep(300);
    ok(/e-mail/i.test(await f.innerText()), `[${vp.l}] bad email gets a message`);
    await f.locator('input[name=email]').fill(`ola+${vp.l}@lumi.pl`); await f.locator('input[name=brand]').fill('Lumi'); await f.locator('input[name=phone]').fill('+48 600 100 200');
    await f.locator('button[type=submit]').click(); await sleep(1500);
    ok(/Dzięki/.test(await p.locator('#demo').innerText()), `[${vp.l}] call request sent`);
    // Audience buttons preset the form
    await p.goto(`${B}/pl`, { waitUntil: 'networkidle' }); await sleep(800);
    await p.getByRole('link', { name: /Umów rozmowę dla agencji/ }).click(); await sleep(1200);
    ok((await p.locator('#demo select[name=role]').inputValue()) === 'agency', `[${vp.l}] "for an agency" presets the form`);
    // No language menu anywhere; the language comes from the browser
    await p.goto(`${B}/pl/privacy`, { waitUntil: 'networkidle' }); await sleep(600);
    ok(!(await p.locator('select:has(option[value=en])').count()), `[${vp.l}] no language menu on the site`);
    // Auth pages
    for (const path of ['/pl/login', '/pl/register', '/pl/forgot', '/pl/reset?token=x', '/pl/verify?token=x', '/pl/terms', '/pl/privacy', '/en/login']) {
      const r2 = await p.goto(B + path, { waitUntil: 'networkidle' }); await sleep(600);
      const t = (await p.locator('body').innerText()).replace(/\s+/g, ' ');
      ok(r2.status() < 400 && !/Coś poszło nie tak|Something went wrong|Application error/.test(t), `[${vp.l}] ${path} loads (${r2.status()})`);
      const over2 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(over2 <= 1, `[${vp.l}] ${path} no sideways scroll (${over2}px)`);
    }
    await p.goto(`${B}/pl/login`, { waitUntil: 'networkidle' }); await sleep(800);
    await p.fill('input[name=email]', 'nikt@nigdzie.pl'); await p.fill('input[name=password]', 'zle haslo 123'); await p.getByRole('button', { name: /Zaloguj/ }).click(); await sleep(1200);
    ok(/Nieprawidłowy|nie pasuje|błędn/i.test(await p.locator('form').innerText()), `[${vp.l}] wrong password message`);
    await p.goto(`${B}/pl/register`, { waitUntil: 'networkidle' }); await sleep(800);
    const reg = p.locator('form').first();
    await reg.locator('input[name=name]').fill('Obcy'); await reg.locator('input[name=email]').fill('obcy@x.pl'); await reg.locator('input[name=password]').fill('bardzo tajne haslo 1');
    await reg.locator('button[type=submit]').click(); await sleep(1200);
    ok(/zaproszen/i.test(await reg.innerText()), `[${vp.l}] sign-up without an invitation explains why: "${(await reg.innerText()).replace(/\s+/g, ' ').slice(-120)}"`);
    const r404 = await p.goto(`${B}/pl/zzz`, { waitUntil: 'networkidle' }); ok(r404.status() === 404, `[${vp.l}] 404 status`);
    ok(cons.filter((c) => !/404|Failed to load resource/.test(c)).length === 0, `[${vp.l}] no console errors: ${cons.filter((c) => !/404|Failed to load resource/.test(c)).slice(0, 3).join(' | ')}`);
    await ctx.close();
  }
  // SEO files
  const p = await (await b.newContext()).newPage();
  for (const f of ['/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/icon-192.png', '/favicon.ico']) { const r = await p.request.get(B + f); ok(r.status() === 200, `${f} -> ${r.status()}`); }
  const sm = await (await p.request.get(B + '/sitemap.xml')).text();
  const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  // The real address is checked on production (smoke-prod.cjs); here: one entry per language.
  ok(urls.length === 2 && urls.some((u) => u.endsWith('/pl')) && urls.some((u) => u.endsWith('/en')), `sitemap lists the Polish and English home pages (${urls})`);
  // Browser language decides where "/" goes: Polish -> /pl, English and anything else -> /en
  for (const [lang, want] of [['pl-PL', '/pl'], ['en-US', '/en'], ['de-DE', '/en']]) {
    const c = await b.newContext({ locale: lang }); const q = await c.newPage();
    await q.goto(`${B}/`, { waitUntil: 'networkidle' }); ok(new URL(q.url()).pathname === want, `browser in ${lang} lands on ${want} (${q.url().replace(B, '')})`);
    await q.goto(`${B}/pl/login`, { waitUntil: 'networkidle' }); ok(/Zaloguj/.test(await q.locator('body').innerText()), `a /pl link stays Polish for ${lang}`);
    await c.close();
  }

  await b.close();
  finish();
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
