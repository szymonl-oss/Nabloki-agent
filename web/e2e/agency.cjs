// An agency from sign-up to results in demo mode (no AI key): welcome, client, campaign, chat,
// decisions, creators answering, results and report; then every button on every screen is
// clicked on desktop and each screen is checked on a phone. Run through run.mjs.
const { chromium, devices } = require('playwright');
const { B, OUT, sleep, tally } = require('./lib.cjs');
const { ok, note, finish } = tally('agency');

function watch(p, tag, bag) {
  p.on('response', async (r) => { const u = r.url(); if (u.includes('/api/') && r.status() >= 500) bag.push(`[${tag}] ${r.request().method()} ${u.replace(B, '').slice(0, 80)} -> ${r.status()} ${(await r.text().catch(() => '')).slice(0, 100)}`); });
  p.on('pageerror', (e) => bag.push(`[${tag}] pageerror ${e.message.slice(0, 160)}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon|net::ERR/.test(m.text())) bag.push(`[${tag}] console ${m.text().slice(0, 160)}`); });
}
const text = async (p) => (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const BAD = /Coś poszło nie tak|Something went wrong|\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|MISSING_MESSAGE|\{"error"|"ok":/;

async function screenCheck(p, label) {
  const t = await text(p);
  const m = t.match(BAD);
  ok(!m, `${label}: no broken text${m ? ` (found "${t.slice(Math.max(0, m.index - 60), m.index + 40)}")` : ''}`);
  const over = await p.evaluate(() => {
    const w = document.documentElement.clientWidth; const bad = [];
    for (const el of document.querySelectorAll('main *, header *, aside *')) {
      const r = el.getBoundingClientRect(); if (!r.width) continue;
      const cs = getComputedStyle(el); if (cs.position === 'fixed' && cs.visibility === 'hidden') continue;
      let anc = el.parentElement, clipped = false; while (anc) { const o = getComputedStyle(anc).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { clipped = true; break; } anc = anc.parentElement; }
      if (!clipped && r.right > w + 2) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')} right=${Math.round(r.right)}`);
    }
    return { scroll: document.documentElement.scrollWidth > w + 1, bad: bad.slice(0, 3) };
  });
  ok(!over.scroll && !over.bad.length, `${label}: fits the screen width${over.scroll || over.bad.length ? ' ' + JSON.stringify(over) : ''}`);
}

async function clickAll(p, url, label, bag) {
  await p.goto(url, { waitUntil: 'networkidle' }).catch(() => {}); await sleep(1200);
  const n0 = bag.length;
  const names = await p.locator('main button:visible, main [role=tab]:visible').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50)));
  const seen = new Set(); let clicked = 0;
  for (const name of names) {
    if (!name || seen.has(name) || /Wyloguj|Usuń|usuń|Skasuj|Wymaż|Zawieś|Wstrzymaj|Zakończ|Odłącz|Zablokuj|Wyślij|Zatwierdź|Potwierdzam|Zapłacon|Oznacz/.test(name)) continue;
    seen.add(name);
    const btn = p.locator('main button:visible, main [role=tab]:visible').filter({ hasText: name }).first();
    if (!(await btn.count()) || !(await btn.isEnabled().catch(() => false))) continue;
    p.once('dialog', (d) => d.dismiss().catch(() => {}));
    await btn.click({ timeout: 3000 }).catch(() => {}); clicked++; await sleep(700);
    const t = await text(p);
    if (/Coś poszło nie tak|Something went wrong/.test(t)) { ok(false, `${label}: clicking "${name}" breaks the screen`); await p.screenshot({ path: `${OUT}/b-break-${label.replace(/\W+/g, '_')}.png` }); }
    await p.keyboard.press('Escape').catch(() => {});
    if (p.url().split('#')[0] !== url && !p.url().startsWith(url.split('?')[0])) { await p.goto(url, { waitUntil: 'networkidle' }).catch(() => {}); await sleep(800); }
  }
  ok(bag.length === n0, `${label}: clicked ${clicked} buttons, no crashes/server errors${bag.length > n0 ? '\n      ' + bag.slice(n0).join('\n      ') : ''}`);
}

(async () => {
  const b = await chromium.launch();
  const bag = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage(); watch(p, 'desk', bag);

  // --- setup: owner, agency, client, campaign
  await p.goto(`${B}/pl/register`, { waitUntil: 'networkidle' }); await sleep(1200);
  await p.fill('input[name=name]', 'Szef Agencji'); await p.fill('input[name=email]', 'szef@agencja-test.pl'); await p.fill('input[name=password]', 'bardzo tajne haslo 123');
  await p.locator('form button[type=submit]').first().click(); await p.waitForURL(/\/app/, { timeout: 15000 });
  await p.waitForURL(/\/welcome/, { timeout: 15000 }); await sleep(800); await p.locator('form:visible input').first().fill('Agencja Testowa'); await p.getByRole('button', { name: /^Dalej$/ }).click(); await sleep(1800);
  let ins = p.locator('form:visible input:visible'); await ins.nth(0).fill('Lumi Cosmetics'); await ins.nth(1).fill('lumicosmetics.pl');
  await p.locator('form:visible button[type=submit]').first().click(); await sleep(2200);
  await p.locator('textarea:visible').first().fill('Krem z filtrem SPF 50 na lato, Instagram i TikTok, mniejsi twórcy, budżet 5 tys. zł');
  await p.getByRole('button', { name: /Zbuduj/ }).first().click();
  await p.waitForURL(/\/pl\/app\/[A-Za-z0-9_-]{8,}/, { timeout: 20000 });
  const run = p.url().split('?')[0]; ok(true, `campaign ${run.replace(B, '')}`);
  let card; for (let i = 0; i < 60; i++) { card = p.getByRole('button', { name: /Wszystkie pasują/ }); if (await card.count()) break; await sleep(1000); }
  await card.first().click(); await sleep(2500);

  // chat command while the plan is being built
  const box = p.locator('textarea:visible').last();
  if (await box.count()) { await box.fill('Bardziej odważne kampanie, więcej TikToka'); await box.press('Enter'); await sleep(4000); ok(/odważ|TikTok/i.test(await text(p)), 'chat accepts a change request mid-plan'); }

  let start; for (let i = 0; i < 90; i++) { start = p.getByRole('button', { name: /Zacznij z najlepszymi twórcami/ }); if (await start.count() && await start.first().isEnabled()) break; await sleep(1000); }
  ok(await start.count() > 0, 'creators ready'); await start.first().click(); await sleep(2000);
  const confirm = p.getByRole('button', { name: /Potwierdzam/ }); if (await confirm.count()) { await confirm.first().click(); await sleep(400); }
  const when = p.locator('input[type=datetime-local]:visible'); if (await when.count()) { await when.first().fill('2026-11-25T19:00'); const add = p.getByRole('button', { name: /Dodaj termin/ }); if (await add.count()) await add.first().click(); await sleep(300); }
  await p.getByRole('button', { name: /Zacznij rozmowy/ }).first().click(); await sleep(3500);

  // --- decisions: edit one, reject one, approve the rest
  await p.goto(`${B}/pl/app/inbox`, { waitUntil: 'networkidle' }); await sleep(2500);
  await p.screenshot({ path: `${OUT}/b-inbox.png` });
  const edit = p.getByRole('button', { name: /Popraw|Edytuj|Zmień/ }).first();
  if (await edit.count()) {
    await edit.click(); await sleep(800);
    const ta = p.locator('textarea:visible').first();
    if (await ta.count()) { await ta.fill((await ta.inputValue()) + '\n\nPS. Testowa poprawka.'); const save = p.getByRole('button', { name: /Zapisz|Gotowe/ }).first(); if (await save.count()) { await save.click(); await sleep(1500); } ok(/Testowa poprawka/.test(await text(p)), 'edited email keeps the change'); }
    else note('edit button opened no text box');
  } else note('no edit button on the decision list');
  const reject = p.getByRole('button', { name: /Odrzuć|Pomiń|Nie wysyłaj/ }).first();
  if (await reject.count()) { const before = await p.locator('button:enabled').filter({ hasText: /^(Zatwierdź|Wyślij)/ }).count(); p.once('dialog', (d) => d.accept()); await reject.click(); await sleep(1800); const after = await p.locator('button:enabled').filter({ hasText: /^(Zatwierdź|Wyślij)/ }).count(); ok(after < before || /Cofnij/.test(await text(p)), `reject removes the decision (${before} -> ${after})`); }
  else note('no reject button on decisions');
  for (let i = 0; i < 25; i++) { const a = p.locator('main button:enabled').filter({ hasText: /^(Zatwierdź|Wyślij)/ }); if (!(await a.count())) break; await a.first().click(); await sleep(1200); }
  await screenCheck(p, 'inbox after approvals');

  // --- let the demo world move: tick + time
  const cron = () => p.request.get(`${B}/api/outreach/cron`, { headers: { Authorization: `Bearer ${process.env.E2E_CRON_SECRET || 'e2e-cron'}` } });
  ok((await cron()).status() === 200, 'the scheduled address accepts the secret and moves the agent on');
  ok((await p.request.get(`${B}/api/outreach/cron`)).status() === 401, 'the scheduled address refuses a call without the secret');
  for (let i = 0; i < 12; i++) { await cron(); await sleep(1500);
    await p.goto(`${B}/pl/app/inbox`, { waitUntil: 'networkidle' }); await sleep(800);
    for (let k = 0; k < 10; k++) { const a = p.locator('main button:enabled').filter({ hasText: /^(Zatwierdź|Wyślij|Akceptuj|Przyjmij|Potwierdź)/ }); if (!(await a.count())) break; await a.first().click(); await sleep(900); } }
  await p.goto(`${run}?tab=deals`, { waitUntil: 'networkidle' }); await sleep(2500);
  const board = await text(p); note(`negotiations board: ${(board.match(/(CZEKA NA WYSŁANIE|WYSŁANE DZIŚ|ODPOWIEDZI|DO DECYZJI|DOGADANI|OPUBLIKOWANE) [0-9/ ]+/gi) || []).join(' | ')}`);
  await p.screenshot({ path: `${OUT}/b-deals.png`, fullPage: true });

  // budget forecast
  await p.goto(`${run}`, { waitUntil: 'networkidle' }); await sleep(1500);
  const calc = p.getByRole('button', { name: /^Policz/ }).first();
  if (await calc.count()) { await calc.click(); await sleep(2000); ok(!/NaN|undefined/.test(await text(p)), 'budget forecast shows numbers'); } else note('no "Policz" button on the campaign page');

  // results + report
  await p.goto(`${run}?tab=results`, { waitUntil: 'networkidle' }); await sleep(2000); await screenCheck(p, 'results');
  const rep = p.locator('a[href*="/report"]').first();
  if (await rep.count()) { await rep.click(); await sleep(2500); ok(/\/report/.test(p.url()), 'report opens'); await screenCheck(p, 'report'); const back = p.locator('a').filter({ hasText: /Wróć|Powrót/ }).first(); if (await back.count()) { await back.click(); await sleep(1500); ok(/tab=results/.test(p.url()), `report back link returns to results (${p.url().replace(B, '')})`); } }
  else note('no report link on results');

  // creators: search, note, export
  await p.goto(`${B}/pl/app/creators`, { waitUntil: 'networkidle' }); await sleep(2000);
  const search = p.locator('main input[type=search], main input[placeholder*="Szukaj"]').first();
  if (await search.count()) { await search.fill('zzzz-nie-ma'); await sleep(800); ok(/Brak|Nie ma|Nic nie|Nikt nie pasuje/.test(await text(p)), 'search with no match says so'); await search.fill(''); await sleep(500); }
  const c1 = p.locator('main a[href*="/app/creators/"]').first();
  if (await c1.count()) {
    await c1.click(); await sleep(2000); await screenCheck(p, 'creator detail');
    const nt = p.locator('main textarea:visible').first();
    if (await nt.count()) { await nt.fill('Notatka testowa: szybko odpisuje'); const s = p.getByRole('button', { name: /Zapisz/ }).first(); if (await s.count()) await s.click(); await sleep(1200); await p.reload({ waitUntil: 'networkidle' }); await sleep(1500); ok(/Notatka testowa/.test(await text(p)), 'creator note survives reload'); }
  }

  // --- the menu: Settings by the account, the admin panel opens from Settings, no language menu
  await p.goto(`${B}/pl/app/creators`, { waitUntil: 'networkidle' }); await sleep(1200);
  const aside = p.locator('aside').first();
  const bottom = (await aside.locator('nav > div').last().innerText()).replace(/\s+/g, ' ').trim();
  ok(bottom === 'Ustawienia Wyloguj', `the bottom of the menu is Settings and Sign out ("${bottom}")`);
  ok(!(await p.locator('select:has(option[value=en])').count()), 'no language menu in the app');
  await aside.getByRole('link', { name: /Ustawienia/ }).click(); await sleep(1500);
  ok(/\/app\/team$/.test(p.url()) && /Ustawienia/.test(await p.locator('h1').first().innerText()), `Settings opens the page titled Settings (${p.url().replace(B, '')})`);
  const adminCard = p.locator('section[aria-labelledby=admin-title]');
  ok(await adminCard.count() === 1, 'the platform admin sees the admin panel card in Settings');
  await adminCard.getByRole('link', { name: /Otwórz panel/ }).click(); await sleep(2500);
  ok(/\/app\/admin$/.test(p.url()) && /Prośby o rozmowę/.test(await text(p)), 'the admin panel opens with call requests');
  ok(await aside.locator('a[aria-current=page]').filter({ hasText: 'Ustawienia' }).count() === 1, 'Settings stays highlighted inside the admin panel');
  await p.getByRole('link', { name: /← Ustawienia/ }).click(); await sleep(1500);
  ok(/\/app\/team$/.test(p.url()), 'the admin panel has a way back to Settings');

  // --- click-everything + layout on every screen, desktop
  const screens = ['/pl/app', '/pl/app/inbox', '/pl/app/creators', '/pl/app/collabs', '/pl/app/calendar', '/pl/app/payments', '/pl/app/rates', '/pl/app/team', '/pl/app/billing', '/pl/app/admin', run.replace(B, ''), `${run.replace(B, '')}?tab=deals`, `${run.replace(B, '')}?tab=client`, `${run.replace(B, '')}?tab=results`];
  const cl = await p.locator('aside a[href*="/app/c/"]').first().getAttribute('href').catch(() => null); if (cl) screens.push(cl);
  for (const s of screens) { await p.goto(B + s, { waitUntil: 'networkidle' }); await sleep(1500); await screenCheck(p, `desk ${s.replace(/\/pl\/app\/?/, '/')}`); }
  for (const s of screens) await clickAll(p, B + s, `click ${s.replace(/\/pl\/app\/?/, '/')}`, bag);

  // --- phone
  const st = await ctx.storageState();
  const pc = await b.newContext({ ...devices['iPhone 13'], storageState: st }); const q = await pc.newPage(); watch(q, 'phone', bag);
  for (const s of screens) { await q.goto(B + s, { waitUntil: 'networkidle' }); await sleep(1500); await screenCheck(q, `phone ${s.replace(/\/pl\/app\/?/, '/')}`); }
  await q.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(1200);
  const menu = q.getByRole('button', { name: /Menu|Otwórz menu/ }).first();
  if (await menu.count()) { await menu.click(); await sleep(600); const link = q.locator('a[href$="/app/creators"]:visible').first(); if (await link.count()) { await link.click(); await sleep(1500); ok(/creators/.test(q.url()) && !(await q.locator('aside:visible a[href$="/app/creators"]').count() && await q.locator('aside:visible').first().evaluate((e) => e.getBoundingClientRect().left >= 0)), 'phone menu navigates and closes'); } }
  else note('phone menu button not found');
  await q.screenshot({ path: `${OUT}/b-phone.png` });

  await b.close();
  finish(bag);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
