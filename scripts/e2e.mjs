// Browser end-to-end smoke test (Playwright + Chromium).
// Plays a short match on a phone-sized viewport with real touch input and on
// a desktop viewport with the keyboard, checks for runtime errors, game-state
// invariants and screen flow, and saves screenshots to artifacts/.
// Usage: npm run build && node scripts/e2e.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'artifacts');
await mkdir(out, { recursive: true });
const url = pathToFileURL(join(root, 'dist/index.html')).href;
const failures = [];
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures.push(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();

// ---------------------------------------------------------------- mobile, touch
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(`${url}?duration=25&seed=4242&debug=1`);
  await sleep(700);
  await page.screenshot({ path: join(out, 'mobile-1-splash.png') });
  check(await page.isVisible('.splash-inner'), 'splash screen shown');
  await page.tap('.splash-inner');
  await sleep(600);
  check(await page.isVisible('.play-btn'), 'main menu shows PLAY');
  await page.screenshot({ path: join(out, 'mobile-2-menu.png') });

  await page.tap('.play-btn');
  await sleep(900);
  check(await page.isVisible('.mm'), 'matchmaking screen shown');
  await page.screenshot({ path: join(out, 'mobile-3-matchmaking.png') });
  await sleep(2600);
  check(await page.isVisible('.hud:not(.hidden)'), 'HUD visible in match');
  await sleep(3200); // countdown

  // Real touch joystick via CDP: drag from (120,600) in a slow circle.
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await touch('touchStart', 140, 560);
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < 9000) {
    const a = i * 0.05;
    await touch('touchMove', 140 + Math.cos(a) * 55, 560 + Math.sin(a) * 55);
    await sleep(33);
    i++;
  }
  const mid = await page.evaluate(() => window.__BOT);
  await page.screenshot({ path: join(out, 'mobile-4-gameplay.png') });
  await touch('touchEnd', 0, 0);
  check(mid && mid.phase === 'playing', `match running (phase=${mid?.phase})`);
  check(mid && mid.score >= 3, `touch-controlled player recruited robots (network=${mid?.score})`);
  check(mid && Array.isArray(mid.invariants) && mid.invariants.length === 0, `no invariant violations (${JSON.stringify(mid?.invariants?.slice(0, 3))})`);
  console.log(`      headless mobile fps ≈ ${mid?.fps?.toFixed(0)} (software rendering, NOT representative of a phone)`);

  // Shield button press.
  await page.tap('.ab-shield');
  await sleep(300);
  check(await page.evaluate(() => document.querySelector('.ab-shield')?.classList.contains('active') || document.querySelector('.ab-shield')?.classList.contains('cooling')), 'shield button activates ability');
  await page.screenshot({ path: join(out, 'mobile-5-shield.png') });

  // Wait for the end of the 25 s match + results.
  await page.waitForSelector('.results', { timeout: 30000 });
  await sleep(900);
  check(await page.isVisible('.podium li.me'), 'results screen lists the local player');
  await page.screenshot({ path: join(out, 'mobile-6-results.png') });

  await page.tap('[data-go="menu"]');
  await sleep(500);
  await page.tap('[data-go="collection"]');
  await sleep(500);
  check((await page.locator('.card').count()) === 10, 'collection shows 10 robot cards (4 playable + 6 roadmap)');
  await page.screenshot({ path: join(out, 'mobile-7-collection.png'), fullPage: true });
  await page.tap('[data-go="back"]');
  await sleep(400);
  await page.tap('.menu-bottom [data-go="settings"]');
  await sleep(400);
  await page.screenshot({ path: join(out, 'mobile-8-settings.png') });
  await page.tap('.menu-top [data-go="back"], header [data-go="back"]');
  await sleep(300);
  await page.tap('.menu-bottom [data-go="profile"]');
  await sleep(400);
  const matches = await page.evaluate(() => document.querySelector('.screen-profile .stat b')?.textContent);
  check(matches === '1', `profile records the finished match (matches=${matches})`);
  await page.screenshot({ path: join(out, 'mobile-9-profile.png') });

  check(errors.length === 0, `no runtime errors on mobile (${errors.slice(0, 3).join(' | ')})`);
  await ctx.close();
}

// ---------------------------------------------------------------- desktop, keyboard + pause
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}?skipintro=1&duration=40&seed=99&debug=1`);
  await sleep(500);
  await page.screenshot({ path: join(out, 'desktop-1-menu.png') });
  await page.click('.play-btn');
  await sleep(2600 + 3300);
  // Drive with the keyboard toward the nearest neutral robot (debug helper).
  const held = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    const v = await page.evaluate(() => window.__BOT.toNeutral);
    const want = new Set();
    if (v) {
      if (v[0] > 12) want.add('d');
      if (v[0] < -12) want.add('a');
      if (v[1] > 12) want.add('s');
      if (v[1] < -12) want.add('w');
    }
    for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    await sleep(80);
  }
  for (const k of held) await page.keyboard.up(k);
  const s = await page.evaluate(() => window.__BOT);
  check(s && s.score >= 3, `keyboard-controlled player recruited robots (network=${s?.score})`);
  await page.keyboard.press('Shift');
  await page.screenshot({ path: join(out, 'desktop-2-gameplay.png') });
  await page.keyboard.press('Escape');
  await sleep(300);
  check(await page.isVisible('.pause-overlay:not(.hidden)'), 'Escape opens pause');
  const tickA = await page.evaluate(() => window.__BOT.tick);
  await sleep(500);
  const tickB = await page.evaluate(() => window.__BOT.tick);
  check(tickA === tickB, 'simulation frozen while paused');
  await page.screenshot({ path: join(out, 'desktop-3-pause.png') });
  await page.click('[data-p="resume"]');
  await sleep(300);
  check(errors.length === 0, `no runtime errors on desktop (${errors.slice(0, 3).join(' | ')})`);
  console.log(`      headless desktop fps ≈ ${(await page.evaluate(() => window.__BOT.fps)).toFixed(0)}`);
  await ctx.close();
}

// ---------------------------------------------------------------- autoplay (AI drives player 0) full match
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}?autoplay=1&duration=60&seed=7&debug=1`);
  await sleep(30000);
  const s = await page.evaluate(() => window.__BOT);
  await page.screenshot({ path: join(out, 'landscape-1-autoplay.png') });
  check(s && s.invariants.length === 0, 'landscape autoplay: invariants hold mid-match');
  await page.waitForSelector('.results', { timeout: 45000 });
  check(true, 'landscape autoplay: match completed and results shown');
  await page.screenshot({ path: join(out, 'landscape-2-results.png') });
  check(errors.length === 0, `no runtime errors in autoplay (${errors.slice(0, 3).join(' | ')})`);
  await ctx.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} FAILURE(S)` : '\nALL E2E CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
