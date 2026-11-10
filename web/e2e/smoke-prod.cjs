// A short, read-only look at the live site after a deployment: no sign-in, nothing is changed.
//   node e2e/smoke-prod.cjs            checks https://nabloki-agent.vercel.app
//   E2E_PROD_URL=https://… node e2e/smoke-prod.cjs
const P = (process.env.E2E_PROD_URL || 'https://nabloki-agent.vercel.app').replace(/\/$/, '');
const lines = [];
const ok = (cond, m) => { lines.push(cond); console.log(`${cond ? 'OK  ' : 'FAIL'} ${m}`); };
const get = (path, init = {}) => fetch(P + path, { redirect: 'manual', ...init, signal: AbortSignal.timeout(20_000) });

(async () => {
  for (const path of ['/pl', '/en', '/pl/login', '/en/login', '/pl/privacy', '/pl/terms', '/robots.txt', '/manifest.webmanifest']) {
    const r = await get(path); ok(r.status === 200, `${path} -> ${r.status}`);
  }
  ok((await get('/pl/nie-ma-takiej-strony')).status === 404, 'an unknown address answers 404');

  // The app area sends a visitor without a session to sign-in, remembering where they wanted to go.
  const app = await get('/pl/app');
  ok([302, 307].includes(app.status) && /\/pl\/login\?next=/.test(app.headers.get('location') || ''), `/pl/app without a session -> sign-in (${app.status} ${app.headers.get('location')})`);

  // The browser's language picks the page: Polish -> /pl, everything else -> /en.
  for (const [lang, want] of [['pl-PL,pl;q=0.9', '/pl'], ['en-US,en;q=0.9', '/en'], ['de-DE,de;q=0.9', '/en']]) {
    const r = await get('/', { headers: { 'Accept-Language': lang } });
    const to = new URL(r.headers.get('location') || '/', P).pathname;
    ok(to === want, `a browser in ${lang.split(',')[0]} lands on ${want} (${to})`);
  }

  const health = await (await get('/api/health')).json().catch(() => null);
  ok(health?.ok === true && health?.database === 'ok', `health: ${JSON.stringify(health)}`);

  const home = await (await get('/pl')).text();
  ok(/Umów rozmowę/.test(home), 'the Polish home page offers a call');
  ok(!/option value="en"/.test(home), 'no language menu on the home page');

  const sitemap = await (await get('/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  ok(urls.length > 0 && urls.every((u) => u.startsWith(P)), `the sitemap uses the live address (${urls.slice(0, 2)})`);

  ok((await get('/api/outreach/cron')).status === 401, 'the scheduled address refuses a call without the secret');

  const failed = lines.filter((x) => !x).length;
  console.log(`\n${lines.length - failed} OK, ${failed} FAIL on ${P}`);
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
