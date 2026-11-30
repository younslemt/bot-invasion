// Public-beta readiness checks in a real browser (Chromium, mobile emulation) against the production bundle:
// first visit (beta badge, consent banner, PWA manifest + service worker, legal pages, CSP),
// opt-in analytics reaching the protected admin report, opt-out storing nothing,
// clear messages when the multiplayer server is full or unreachable, admin protection.
// Usage: npm run build && node scripts/e2e-beta.mjs
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const KEY = 'e2e-beta-key-0123456789abcdef';
const shots = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
function server(port, env = {}) {
  const p = spawn('node', ['dist/server.cjs'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', METRICS_KEY: KEY, ...env }, stdio: 'ignore' });
  return p;
}
const main = server(8094);
const tiny = server(8095, { MAX_CONNECTIONS: '1' });
await sleep(900);
const url = 'http://localhost:8094/';
const browser = await chromium.launch();
const ANDROID = { ...devices['Pixel 7 landscape'], locale: 'fr-FR' };
const IOS_UA = { ...devices['iPhone 13 landscape'], locale: 'fr-FR' };
try {
  // 1) First visit on an Android-like phone.
  const ctx = await browser.newContext(ANDROID);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' || /Content Security Policy/.test(m.text())) && errors.push(m.text()));
  await page.goto(`${url}?skipintro=1`);
  await page.waitForSelector('.beta-chip');
  ok('beta badge visible', await page.isVisible('.beta-chip'), (await page.textContent('.beta-chip')) ?? '');
  await page.waitForSelector('.consent', { timeout: 3000 });
  ok('first visit: statistics consent banner (opt-in)', true);
  const iidBefore = await page.evaluate(() => localStorage.getItem('botinvasion.iid'));
  ok('nothing stored before the choice', iidBefore === null);
  await page.screenshot({ path: `${shots}/beta-01-first-visit.png` });
  const sw = await page.evaluate(async () => {
    for (let i = 0; i < 30; i++) {
      const r = await navigator.serviceWorker.getRegistration();
      if (r?.active) return true;
      await new Promise((x) => setTimeout(x, 100));
    }
    return false;
  });
  ok('service worker active (offline solo fallback)', sw);
  const manifest = await (await page.request.get(`${url}manifest.webmanifest`)).json();
  ok('web app manifest (standalone, landscape, icons)', manifest.display === 'standalone' && manifest.orientation === 'landscape' && manifest.icons.length >= 3);
  const legal = await Promise.all(['privacy.html', 'terms.html', 'icon-512.png', 'apple-touch-icon.png'].map(async (f) => (await page.request.get(`${url}${f}`)).status()));
  ok('privacy, terms and icons served', legal.every((s) => s === 200), legal.join(','));
  await page.click('[data-c="yes"]');
  const iid = await page.evaluate(() => localStorage.getItem('botinvasion.iid'));
  ok('accept → random statistics id created', /^[a-f0-9]{32}$/.test(iid ?? ''));
  // Solo match start (counts as match_start) then leave → beacons flushed on pagehide.
  await page.click('[data-go="play"]');
  await page.waitForFunction(() => !!window.__BOT, null, { timeout: 15000 }).catch(() => undefined);
  await sleep(1500);
  await page.goto('about:blank');
  await sleep(800);
  const report = await (await fetch(`${url}admin.json`, { headers: { authorization: `Bearer ${KEY}` } })).json();
  ok('opt-in events reach the protected report', report.product.installs >= 1 && report.product.soloMatches >= 1, `installs ${report.product.installs}, solo ${report.product.soloMatches}`);
  ok('admin without key → 404', (await fetch(`${url}admin`)).status === 404 && (await fetch(`${url}metrics`)).status === 404);
  ok('no runtime or CSP errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();

  // 2) Refusal stores nothing (iPhone-sized viewport and UA; engine is still Chromium).
  const ctx2 = await browser.newContext(IOS_UA);
  const p2 = await ctx2.newPage();
  await p2.goto(`${url}?skipintro=1`);
  await p2.waitForSelector('.consent');
  await p2.click('[data-c="no"]');
  await p2.reload();
  await p2.waitForSelector('.beta-chip');
  const st = await p2.evaluate(() => ({ iid: localStorage.getItem('botinvasion.iid'), c: localStorage.getItem('botinvasion.consent'), banner: !!document.querySelector('.consent') }));
  ok('refuse → no identifier, banner not shown again', st.iid === null && st.c === 'no' && !st.banner);
  ok('iPhone (UA emulation): install help offered instead of a prompt', await p2.isVisible('[data-go="ios-install"]'));
  await p2.screenshot({ path: `${shots}/beta-02-iphone-menu.png` });
  await ctx2.close();

  // 3) Server full: the second player gets a clear message (and solo stays available).
  const busyCtx = await browser.newContext({ ...ANDROID });
  await busyCtx.addInitScript(() => localStorage.setItem('botinvasion.consent', 'no'));
  const b1 = await busyCtx.newPage();
  const b2 = await busyCtx.newPage();
  await b1.goto('http://localhost:8095/?skipintro=1');
  await b1.click('[data-go="online"]');
  await b1.click('[data-o="quick"]');
  await b1.waitForSelector('.lobby', { timeout: 5000 });
  await b2.goto('http://localhost:8095/?skipintro=1');
  await b2.click('[data-go="online"]');
  await b2.click('[data-o="quick"]');
  await b2.waitForSelector('.net-problem', { timeout: 6000 });
  const busyText = await b2.textContent('.net-problem');
  await b2.screenshot({ path: `${shots}/beta-03-server-full.png` });
  ok('server at capacity → clear "full" message', /complet/i.test(busyText ?? ''), busyText ?? '');
  await busyCtx.close();

  // 4) Server unreachable → clear message after a few automatic retries.
  const offCtx = await browser.newContext({ ...ANDROID });
  await offCtx.addInitScript(() => localStorage.setItem('botinvasion.consent', 'no'));
  const off = await offCtx.newPage();
  await off.goto(`${url}?skipintro=1`);
  await off.click('[data-go="online"]');
  main.kill('SIGTERM');
  await sleep(600);
  await off.click('[data-o="quick"]');
  await off.waitForSelector('.net-problem', { timeout: 15000 });
  const offText = await off.textContent('.net-problem');
  await off.screenshot({ path: `${shots}/beta-04-server-down.png` });
  ok('server down → "temporarily unavailable, solo still works"', /indisponible/i.test(offText ?? ''), offText ?? '');
  await offCtx.close();
} catch (e) {
  ok('unexpected failure', false, String(e));
} finally {
  await browser.close();
  main.kill();
  tiny.kill();
  writeFileSync('docs/e2e-report-beta.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
