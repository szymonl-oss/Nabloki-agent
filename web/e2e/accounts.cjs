// Accounts with open sign-up and working email: a brand signs up and confirms its address,
// password reset, team invitations and what a teammate may do, removing a teammate, and
// robustness (hostile input, triple clicks, back/forward, no internet, expired session,
// too many wrong passwords). Run through run.mjs, which also starts the mail catcher.
const { chromium } = require('playwright');
const fs = require('fs');
const { B, OUT, MAIL, sleep, tally } = require('./lib.cjs');
const { ok, note, finish } = tally('accounts');
const bag = [];
function watch(p, tag) {
  p.on('response', async (r) => { const u = r.url(); if (u.includes('/api/') && r.status() >= 500) bag.push(`[${tag}] ${r.request().method()} ${u.replace(B, '').slice(0, 80)} -> ${r.status()} ${(await r.text().catch(() => '')).slice(0, 100)}`); });
  p.on('pageerror', (e) => bag.push(`[${tag}] pageerror ${e.message.slice(0, 160)}`));
  p.on('dialog', (d) => { bag.push(`[${tag}] DIALOG ${d.message().slice(0, 80)}`); d.dismiss().catch(() => {}); });
}
const text = async (p) => (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const mails = () => fs.readdirSync(MAIL).sort().map((f) => fs.readFileSync(`${MAIL}/${f}`, 'utf8'));
const decodeQP = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const linkIn = (raw, re) => { const body = decodeQP(raw); const m = body.match(re); return m ? m[0].replace(/&amp;/g, '&') : null; };
async function waitMail(to, n0, ms = 8000) { for (let i = 0; i < ms / 250; i++) { const all = mails(); const mine = all.slice(n0).filter((m) => m.toLowerCase().includes(to.toLowerCase())); if (mine.length) return mine[mine.length - 1]; await sleep(250); } return null; }
const local = (u) => u.replace(/^https?:\/\/[^/]+/, B);

(async () => {
  const b = await chromium.launch();

  // ---------- D: brand signs up on its own
  const bc = await b.newContext({ viewport: { width: 1280, height: 860 } }); const p = await bc.newPage(); watch(p, 'brand');
  await p.goto(`${B}/pl/register`, { waitUntil: 'networkidle' }); await sleep(1200);
  ok(await p.locator('input[name=company]').count() > 0, 'open sign-up asks for the company');
  // double submit + weak password
  await p.fill('input[name=name]', 'Ania'); await p.fill('input[name=company]', 'Herbaciarnia <img src=x onerror=alert(1)>'); await p.fill('input[name=url]', 'herbaciarnia.pl');
  await p.fill('input[name=email]', 'ania@herbaciarnia.pl'); await p.fill('input[name=password]', 'krotkie');
  await p.locator('form button[type=submit]').first().click(); await sleep(800);
  ok(/\/register/.test(p.url()), 'too short password is stopped on the form');
  await p.fill('input[name=password]', 'dlugie haslo marki 2026');
  let n0 = mails().length;
  const btn = p.locator('form button[type=submit]').first();
  await Promise.all([btn.click(), btn.click({ timeout: 1500 }).catch(() => {}), btn.click({ timeout: 1500 }).catch(() => {})]);
  await p.waitForURL(/\/app/, { timeout: 15000 }).catch(() => {});
  ok(/\/pl\/app/.test(p.url()), `brand signed up -> ${p.url().replace(B, '')}`);
  await sleep(2500);
  const t1 = await text(p);
  ok(/potwierd|Potwierd|skrzynk/i.test(t1), 'unverified brand is told to confirm the email');
  const verify = await waitMail('ania@herbaciarnia.pl', n0);
  ok(Boolean(verify), 'a verification email arrives');
  const sends = mails().slice(n0).filter((m) => /ania@herbaciarnia/i.test(m)).length; ok(sends <= 1, `triple click sends one verification email (sent ${sends})`);
  const vlink = verify && linkIn(verify, /https?:\/\/[^\s"'<>]+verify[^\s"'<>]*/);
  ok(Boolean(vlink), `verification link found ${vlink ? vlink.slice(0, 70) : ''}`);
  if (vlink) { await p.goto(local(vlink), { waitUntil: 'networkidle' }); await sleep(2500); ok(!/potwierdź adres|Potwierdź swój/i.test(await text(p)), `after the link the account is confirmed (${p.url().replace(B, '')})`); await p.screenshot({ path: `${OUT}/d-verified.png` });
    await p.goto(local(vlink), { waitUntil: 'networkidle' }); await sleep(1500); ok(!/Coś poszło nie tak|\{"error/.test(await text(p)), 'opening the link a second time is calm'); }
  // XSS: company name should show as text, no dialog
  await p.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(2500);
  ok(!bag.some((x) => x.includes('DIALOG')), 'html in the company name is shown as text, never run');
  await p.screenshot({ path: `${OUT}/d-brand-today.png` });
  // brand: try to add a second brand (should be allowed without billing) / check sidebar
  // long inputs in the campaign box
  const ta = p.locator('textarea:visible').first();
  if (await ta.count()) { await ta.fill('x'.repeat(6000)); const go = p.getByRole('button', { name: /Zbuduj|Start|Zacznij/ }).first(); if (await go.count()) { await go.click(); await sleep(2500); const t = await text(p); ok(!/Coś poszło nie tak|\{"error/.test(t), 'a 6000-character campaign brief gets a calm answer'); note(`after a very long brief: url=${p.url().replace(B, '')}`); } }

  // ---------- D: forgot / reset password
  const fc = await b.newContext(); const f = await fc.newPage(); watch(f, 'reset');
  n0 = mails().length;
  await f.goto(`${B}/pl/forgot`, { waitUntil: 'networkidle' }); await f.fill('input[type=email]', 'ania@herbaciarnia.pl'); await f.locator('button[type=submit]').click(); await sleep(1500);
  const rm = await waitMail('ania@herbaciarnia.pl', n0);
  const rlink = rm && linkIn(rm, /https?:\/\/[^\s"'<>]+reset[^\s"'<>]*/);
  ok(Boolean(rlink), `password reset email with a link ${rlink ? rlink.slice(0, 70) : ''}`);
  await f.goto(`${B}/pl/forgot`, { waitUntil: 'networkidle' }); await f.fill('input[type=email]', 'nikt@nie-istnieje.pl'); await f.locator('button[type=submit]').click(); await sleep(1500);
  const tf = await text(f); ok(!/nie istnieje|nie ma konta|not found/i.test(tf), 'forgot password does not reveal whether an account exists');
  if (rlink) {
    await f.goto(local(rlink), { waitUntil: 'networkidle' }); await sleep(1200);
    const pw = f.locator('input[type=password]'); await pw.first().fill('nowe haslo marki 2027'); if (await pw.count() > 1) await pw.nth(1).fill('nowe haslo marki 2027');
    await f.locator('button[type=submit]').click(); await sleep(2500);
    note(`after reset: ${f.url().replace(B, '')} "${(await text(f)).slice(0, 120)}"`);
    await f.goto(local(rlink), { waitUntil: 'networkidle' }); await sleep(1000); const pw2 = f.locator('input[type=password]'); if (await pw2.count()) { await pw2.first().fill('jeszcze inne haslo 99'); if (await pw2.count() > 1) await pw2.nth(1).fill('jeszcze inne haslo 99'); await f.locator('button[type=submit]').click(); await sleep(2000); }
    const t2 = await text(f); ok(/wygasł|nieważny|użyty|expired|ponownie/i.test(t2), `a used reset link is refused with words: "${t2.slice(0, 140)}"`);
    const lc = await b.newContext(); const l = await lc.newPage();
    await l.goto(`${B}/pl/login`, { waitUntil: 'networkidle' }); await l.fill('input[name=email]', 'ania@herbaciarnia.pl'); await l.fill('input[name=password]', 'nowe haslo marki 2027'); await l.getByRole('button', { name: /Zaloguj/ }).click(); await sleep(2500);
    ok(/\/app/.test(l.url()), 'sign-in with the new password works');
    // old session should be gone after reset (security)
    await p.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(2000);
    note(`old browser after password reset: ${p.url().replace(B, '')}`);
    await lc.close();
  }

  // ---------- C: agency owner + teammate permissions
  const oc = await b.newContext({ viewport: { width: 1280, height: 860 } }); const o = await oc.newPage(); watch(o, 'owner');
  await o.goto(`${B}/pl/register?kind=agency`, { waitUntil: 'networkidle' }); await sleep(1000);
  await o.fill('input[name=name]', 'Ola'); await o.fill('input[name=company]', 'Agencja Ola'); await o.fill('input[name=email]', 'ola@agencja-ola.pl'); await o.fill('input[name=password]', 'haslo agencji ola 1');
  await o.locator('form button[type=submit]').first().click(); await o.waitForURL(/\/app/, { timeout: 15000 }).catch(() => {}); await sleep(2000);
  ok(/\/app/.test(o.url()), `agency signed up -> ${o.url().replace(B, '')}`);
  await o.goto(`${B}/pl/app/team`, { waitUntil: 'networkidle' }); await sleep(1500);
  n0 = mails().length;
  const em = o.locator('input[type=email]:visible').first();
  let invite = null;
  if (await em.count()) { await em.fill('kuba@agencja-ola.pl'); await o.getByRole('button', { name: /Zaproś|Wyślij zaproszenie|Utwórz link/ }).first().click(); await sleep(2000);
    invite = await o.locator('input[readonly], code').evaluateAll((els) => els.map((e) => e.value || e.textContent || '').find((v) => /invite=/.test(v)) || null);
    const im = await waitMail('kuba@agencja-ola.pl', n0, 4000); ok(Boolean(im), 'invite is also emailed when mail works'); }
  ok(Boolean(invite), 'teammate invite link shown');
  if (invite) {
    const kc = await b.newContext({ viewport: { width: 1280, height: 860 } }); const k = await kc.newPage(); watch(k, 'member');
    await k.goto(local(invite), { waitUntil: 'networkidle' }); await sleep(1200);
    await k.fill('input[name=name]', 'Kuba'); const kem = k.locator('input[name=email]'); if (await kem.isEditable()) await kem.fill('kuba@agencja-ola.pl'); await k.fill('input[name=password]', 'haslo kuby 12345');
    await k.locator('form button[type=submit]').first().click(); await k.waitForURL(/\/app/, { timeout: 15000 }).catch(() => {}); await sleep(2000);
    ok(/\/app/.test(k.url()), `teammate joined -> ${k.url().replace(B, '')}`);
    ok(!/\/welcome/.test(k.url()), 'teammate is not sent through the owner welcome steps');
    for (const path of ['/pl/app/admin', '/pl/app/billing', '/pl/app/team']) {
      await k.goto(B + path, { waitUntil: 'networkidle' }); await sleep(1500); const t = await text(k);
      ok(!/Coś poszło nie tak|\{"error|forbidden/.test(t), `teammate on ${path}: calm screen ("${t.replace(/^.*?Wyloguj/, '').slice(0, 90)}")`);
    }
    const r = await k.request.patch(`${B}/api/workspaces/current`, { data: { name: 'Przejęta' } }); ok(r.status() === 403, `teammate cannot rename the agency (${r.status()})`);
    const ar = await k.request.get(`${B}/api/admin/invites`).catch(() => null); ok(!ar || ar.status() >= 400, `teammate cannot use admin APIs (${ar && ar.status()})`);
    // owner removes teammate -> teammate is signed out on next action
    await o.goto(`${B}/pl/app/team`, { waitUntil: 'networkidle' }); await sleep(1500);
    o.removeAllListeners('dialog'); o.on('dialog', (d) => d.accept());
    const rm = o.getByRole('button', { name: /^Usuń z zespołu$/ }).first();
    if (await rm.count()) { await rm.click(); await sleep(2000); await k.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(2500); ok(/\/login/.test(k.url()) || /nie masz dostępu|usunięt/i.test(await text(k)), `removed teammate loses access (${k.url().replace(B, '')})`); }
    else note('no remove-teammate button on the team page');
    await kc.close();
  }

  // ---------- E: robustness
  const ec = await b.newContext({ viewport: { width: 1280, height: 860 } }); const e = await ec.newPage(); watch(e, 'robust');
  await e.goto(`${B}/pl/login`, { waitUntil: 'networkidle' }); await e.fill('input[name=email]', 'ola@agencja-ola.pl'); await e.fill('input[name=password]', 'haslo agencji ola 1'); await e.getByRole('button', { name: /Zaloguj/ }).click(); await sleep(2500);
  // unverified agency: adding a client asks to confirm the email (not to pick a plan)
  await e.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(1500);
  { const pl0 = e.locator('aside button[aria-label="Nowy klient"]').first(); await pl0.click(); await sleep(600); const d0 = e.getByRole('dialog'); const i0 = d0.locator('input:visible'); await i0.nth(0).fill('Przed potwierdzeniem'); await i0.nth(1).fill('przed.pl'); await d0.locator('button[type=submit]').click(); await sleep(1500);
    const msg = (await d0.innerText()).replace(/\s+/g, ' '); ok(/potwierdź adres/i.test(msg) && !/Wybierz plan/.test(msg), `unverified agency is asked to confirm the email: "${msg.slice(-80)}"`); await e.keyboard.press('Escape'); }
  const ov = await waitMail('ola@agencja-ola.pl', 0, 2000); const ovl = ov && linkIn(ov, /https?:\/\/[^\s"'<>]+verify[^\s"'<>]*/); if (ovl) { await e.goto(local(ovl), { waitUntil: 'networkidle' }); await sleep(1500); }
  // add client with nasty input, twice quickly
  await e.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(1500);
  const plus = e.locator('aside button[aria-label="Nowy klient"]').first();
  if (await plus.count()) {
    await plus.click(); await sleep(600);
    const dlg = e.getByRole('dialog'); const ins = dlg.locator('input:visible');
    await ins.nth(0).fill('"><script>alert(1)</script> Klient'); await ins.nth(1).fill('javascript:alert(1)');
    await dlg.locator('button[type=submit]').click(); await sleep(1200);
    ok(/\/pl\/app$|\/pl\/app\?/.test(e.url()) && (await dlg.count()) > 0, `javascript: link refused in the dialog ("${(await dlg.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(-90)}")`);
    await ins.nth(0).fill('Klient Podwójny'); await ins.nth(1).fill('podwojny.pl');
    const sb = dlg.locator('button[type=submit]'); await Promise.all([sb.click(), sb.click({ timeout: 1000 }).catch(() => {}), sb.click({ timeout: 1000 }).catch(() => {})]); await sleep(2500);
    const count = await e.locator('aside a').filter({ hasText: 'Klient Podwójny' }).count(); ok(count === 1, `triple click adds the client once (${count})`);
  }
  // back/forward through tabs
  const clientHref = await e.locator('aside a[href*="/app/c/"]').first().getAttribute('href').catch(() => null);
  if (clientHref) { await e.goto(B + clientHref, { waitUntil: 'networkidle' }); await sleep(1200); await e.goto(`${B}/pl/app/creators`, { waitUntil: 'networkidle' }); await sleep(800); await e.goBack(); await sleep(1500); ok(e.url().includes(clientHref) && !/Coś poszło nie tak/.test(await text(e)), 'back button returns to the client page'); await e.goForward(); await sleep(1200); ok(/creators/.test(e.url()), 'forward works'); }
  // offline bar
  await e.goto(`${B}/pl/app`, { waitUntil: 'networkidle' }); await sleep(1200);
  await ec.setOffline(true); await e.locator('aside a[href$="/app/creators"]').first().click().catch(() => {}); await sleep(2500);
  const off = await text(e); ok(/offline|internet|połączeni/i.test(off), 'without internet the app says so');
  await e.screenshot({ path: `${OUT}/e-offline.png` });
  await ec.setOffline(false); await sleep(3000); await e.reload({ waitUntil: 'networkidle' }).catch(() => {}); await sleep(1500); ok(!/offline|Brak internetu/i.test(await text(e)), 'back online the bar goes away');
  // session expiry: delete cookie, click something
  await ec.clearCookies(); await e.locator('aside a[href$="/app/inbox"], aside a[href$="/app"]').first().click().catch(() => {}); await sleep(3000);
  ok(/\/login/.test(e.url()), `expired session goes to sign-in (${e.url().replace(B, '')})`);
  ok(/next=/.test(e.url()), 'and remembers where to come back');
  // 2nd tab: logged out elsewhere
  // rate limit on login
  const lc2 = await b.newContext(); const l2 = await lc2.newPage(); let last = '';
  for (let i = 0; i < 12; i++) { const r = await l2.request.post(`${B}/api/auth/login`, { data: { email: 'ola@agencja-ola.pl', password: 'zle' + i } }); last = `${r.status()} ${(await r.text()).slice(0, 60)}`; }
  ok(/429/.test(last), `many wrong passwords get slowed down (${last})`);
  await l2.goto(`${B}/pl/login`, { waitUntil: 'networkidle' }); await l2.fill('input[name=email]', 'ola@agencja-ola.pl'); await l2.fill('input[name=password]', 'zle'); await l2.getByRole('button', { name: /Zaloguj/ }).click(); await sleep(1500);
  const lt = await text(l2); ok(/spróbuj|za dużo|chwil/i.test(lt), `the sign-in form explains the slow-down: "${lt.match(/[^.]*(spróbuj|za dużo|chwil)[^.]*/i)?.[0]?.slice(0, 100)}"`);

  await b.close();
  finish(bag);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
