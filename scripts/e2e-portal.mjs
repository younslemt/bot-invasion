// v0.5 portal build + MEGA PULSE e2e (Chromium; phone landscape emulation + desktop).
// Checks the CrazyGames build is self-contained (no online mode, no service
// worker, no statistics, no external link), that MEGA PULSE works by touch and
// keyboard, and that the touch controls fit on CrazyGames' mobile size (800x450).
// Screenshots → docs/screenshots/v050-*.png
import { chromium } from 'playwright';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const portalUrl = pathToFileURL(join(process.cwd(), 'dist-portal/crazygames/index.html')).href;
const siteUrl = pathToFileURL(join(process.cwd(), 'dist/index.html')).href;
const out = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-BE' }; // French browser: the portal build must still start in English
const CG_MOBILE = { viewport: { width: 800, height: 450 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'en-US' };
const browser = await chromium.launch();
const errors = [];
const external = [];
async function open(opts, url, q, onboarded = true) {
  const ctx = await browser.newContext(opts);
  if (onboarded) await ctx.addInitScript(() => localStorage.setItem('botinvasion.settings.v2', JSON.stringify({ onboardStep: 7 })));
  await ctx.addInitScript(() => {
    window.__swCalls = 0;
    try {
      const sw = navigator.serviceWorker;
      if (sw) sw.register = () => { window.__swCalls++; return Promise.reject(new Error('blocked in test')); };
    } catch {}
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u);
  });
  await page.goto(`${url}?${q}`);
  return { ctx, page };
}
const dbg = async (page) => (await page.evaluate(() => window.__BOT)).dbg;
async function waitPlaying(page) {
  for (let i = 0; i < 150; i++) {
    const b = await page.evaluate(() => window.__BOT);
    if (b && b.phase === 'playing' && b.dbg) return;
    await sleep(100);
  }
}
const box = (page, sel) => page.locator(sel).boundingBox();
// Buttons are circles: they overlap when their centres are closer than the sum of their radii.
const overlap = (a, b) => a && b && Math.hypot(a.x + a.width / 2 - (b.x + b.width / 2), a.y + a.height / 2 - (b.y + b.height / 2)) < a.width / 2 + b.width / 2;

try {
  // 1. Portal menu: self-contained, English by default.
  {
    const { ctx, page } = await open(PHONE, portalUrl, 'skipintro=1', false);
    await sleep(600);
    await page.screenshot({ path: join(out, 'v050-01-portal-menu.png') });
    ok('portal: no online mode in the menu', (await page.locator('[data-go="online"]').count()) === 0);
    ok('portal: no install button nor link to our site', (await page.locator('[data-go="install"], a.legal').count()) === 0);
    ok('portal: no statistics consent banner', (await page.locator('.consent').count()) === 0);
    ok('portal: English by default', /PLAY/i.test(await page.locator('.play-btn').first().innerText()));
    const sw = await page.evaluate(() => window.__swCalls);
    ok('portal: no service worker registered', sw === 0, `${sw} call(s)`);
    await ctx.close();
  }

  // 2. MEGA PULSE by touch (phone landscape).
  {
    const { ctx, page } = await open(PHONE, portalUrl, 'skipintro=1&debug=1&seed=7&scenario=mega');
    await page.tap('.play-btn');
    await waitPlaying(page);
    await sleep(1300);
    ok('MEGA: button visible and glowing when charged', (await page.isVisible('.ab-mega')) && (await page.locator('.ab-mega.ready').count()) === 1);
    await page.screenshot({ path: join(out, 'v050-02-mega-ready.png') });
    const cdp = await ctx.newCDPSession(page);
    const b = await box(page, '.ab-mega');
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await sleep(80);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x, y, id: 1 }] });
    await sleep(160);
    await page.screenshot({ path: join(out, 'v050-03-mega-blast.png') });
    await sleep(400);
    const d = await dbg(page);
    ok('MEGA: tap releases the shockwave and empties the gauge', d.megaPulses === 1 && d.mega < 20, `pulses ${d.megaPulses}, charge ${d.mega}`);
    ok('MEGA: button no longer glows after use', (await page.locator('.ab-mega.ready').count()) === 0);
    // Move + MEGA at the same time: the joystick keeps moving the commander.
    await ctx.close();
  }

  // 3. CrazyGames mobile size 800x450: all controls on screen, none overlapping.
  {
    const { ctx, page } = await open(CG_MOBILE, portalUrl, 'skipintro=1&debug=1&seed=7');
    await page.tap('.play-btn');
    await waitPlaying(page);
    await sleep(800);
    const sels = ['.ab-fire', '.ab-hack', '.ab-shield', '.ab-dash', '.ab-mega'];
    const boxes = await Promise.all(sels.map((s) => box(page, s)));
    const inside = boxes.every((b) => b && b.x >= 0 && b.y >= 0 && b.x + b.width <= 800 && b.y + b.height <= 450);
    let clash = '';
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlap(boxes[i], boxes[j])) clash += `${sels[i]}×${sels[j]} `;
    ok('800x450: every button on screen', inside);
    ok('800x450: no buttons overlap', !clash, clash);
    await page.screenshot({ path: join(out, 'v050-04-crazygames-800x450.png') });
    await ctx.close();
  }

  // 4. Desktop: MEGA with the E key; no FIRE button.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 }, locale: 'en-US' }, portalUrl, 'skipintro=1&debug=1&seed=7&scenario=mega');
    await page.click('.play-btn');
    await waitPlaying(page);
    await sleep(1300);
    await page.keyboard.press('KeyE');
    await sleep(400);
    const d = await dbg(page);
    ok('desktop: E key releases MEGA PULSE', d.megaPulses === 1, `pulses ${d.megaPulses}`);
    await page.screenshot({ path: join(out, 'v050-05-desktop-mega.png') });
    await ctx.close();
  }

  // 5. Our own site keeps its online mode.
  {
    const { ctx, page } = await open(PHONE, siteUrl, 'skipintro=1');
    await sleep(500);
    ok('site build: online mode still present', (await page.locator('[data-go="online"]').count()) === 1);
    await ctx.close();
  }
  const ext = [...new Set(external)].filter((u) => !u.startsWith('https://sdk.crazygames.com/'));
  ok('portal: no request outside the page (except the CrazyGames SDK)', ext.length === 0, ext.slice(0, 3).join(' | '));
  ok('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  writeFileSync('docs/e2e-report-v050-portal.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
