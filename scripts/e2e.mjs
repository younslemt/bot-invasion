// Browser end-to-end tests (Playwright + Chromium), Milestone 2.
// Real multi-touch twin-stick input on a landscape phone viewport (CDP touch
// events), keyboard + mouse on desktop, QA scenarios for hacking, evolution,
// building capture and event countdowns, a full match to the results screen,
// portrait handling, and frame-rate sampling. Screenshots → artifacts/.
// Usage: npm run build && node scripts/e2e.mjs
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'artifacts');
await mkdir(out, { recursive: true });
const url = pathToFileURL(join(root, 'dist/index.html')).href;
const failures = [];
const report = { checks: [], perf: {} };
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  report.checks.push({ ok: !!cond, msg });
  if (!cond) failures.push(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' };

async function open(ctxOpts, query) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('vibrate') && errors.push(m.text()));
  await page.goto(`${url}?${query}`);
  return { ctx, page, errors };
}
const bot = (page) => page.evaluate(() => window.__BOT);
async function waitPlaying(page) {
  for (let i = 0; i < 100; i++) {
    const b = await bot(page);
    if (b && b.phase === 'playing' && b.dbg) return;
    await sleep(100);
  }
}
function touchApi(cdp) {
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, [x, y]]) => ({ x, y, id })) });
  return {
    down: async (id, x, y) => {
      pts.set(id, [x, y]);
      await send('touchStart');
    },
    move: async (id, x, y) => {
      pts.set(id, [x, y]);
      await send('touchMove');
    },
    up: async (id) => {
      pts.delete(id);
      await send('touchEnd');
    },
  };
}

// ---------------------------------------------------------------- 1. flow + multi-touch twin stick
{
  const { ctx, page, errors } = await open(PHONE, 'seed=4242&debug=1');
  await sleep(800);
  await page.screenshot({ path: join(out, 'm2-01-splash.png') });
  check(await page.isVisible('.splash-inner'), 'splash screen');
  await page.tap('.splash-inner');
  await sleep(700);
  check(await page.isVisible('.play-btn'), 'menu with PLAY');
  await page.screenshot({ path: join(out, 'm2-02-menu.png') });
  await page.tap('.play-btn');
  await sleep(700);
  check(await page.isVisible('.mm'), 'matchmaking (local mode badge)');
  await page.screenshot({ path: join(out, 'm2-03-matchmaking.png') });
  await waitPlaying(page);
  check(await page.isVisible('.hud:not(.hidden)'), 'HUD in match');
  const before = (await bot(page)).dbg;
  const cdp = await ctx.newCDPSession(page);
  const touch = touchApi(cdp);
  await touch.down(1, 150, 290);
  await touch.down(2, 560, 300);
  for (let i = 1; i <= 6; i++) {
    await touch.move(1, 150 + i * 9, 290);
    await touch.move(2, 560, 300 - i * 9);
    await sleep(30);
  }
  await sleep(1600);
  const mid = (await bot(page)).dbg;
  await page.screenshot({ path: join(out, 'm2-04-twinstick.png') });
  await touch.up(2);
  await touch.up(1);
  const moved = mid.pos[0] - before.pos[0];
  check(moved > 120, `left stick moves the commander east (dx=${moved.toFixed(0)})`);
  check(Math.abs(mid.aim + Math.PI / 2) < 0.25, `right stick aims north independently (aim=${mid.aim.toFixed(2)})`);
  check(mid.shotsFired > 3, `auto-fire while aiming and moving (${mid.shotsFired} shots)`);
  const st = await bot(page);
  check(st.invariants.length === 0, 'state invariants hold');
  check(errors.length === 0, `no runtime errors (${errors.slice(0, 2).join(' | ')})`);
  await ctx.close();
}

// ---------------------------------------------------------------- 2. hacking (button)
{
  const { ctx, page, errors } = await open(PHONE, 'skipintro=1&debug=1&seed=7&scenario=hack');
  await page.tap('.play-btn');
  await waitPlaying(page);
  await sleep(200);
  await page.tap('.ab-hack');
  await sleep(500);
  const mid = (await bot(page)).dbg;
  await page.screenshot({ path: join(out, 'm2-05-hacking.png') });
  // Poll (headless CPU timing varies) instead of a fixed wait.
  let d = (await bot(page)).dbg;
  for (let i = 0; i < 40 && d.stats.stolen < 1; i++) {
    await sleep(200);
    d = (await bot(page)).dbg;
    // An AI may pull its robot out of range and break the hack: like a player, tap HACK again.
    if (i % 8 === 7 && !d.hacking && d.stats.stolen < 1) await page.tap('.ab-hack');
  }
  check(mid.hacking || d.stats.stolen >= 1, 'HACK button starts a visible hack');
  check(d.stats.stolen >= 1, `enemy robot stolen (stolen=${d.stats.stolen})`);
  check(errors.length === 0, 'no runtime errors (hack)');
  await ctx.close();
}

// ---------------------------------------------------------------- scenario helper
async function scenario(name, query = '') {
  const r = await open(PHONE, `autoplay=0&skipintro=1&debug=1&seed=11&scenario=${name}${query}`);
  await r.page.tap('.play-btn');
  await waitPlaying(r.page);
  return r;
}

// ---------------------------------------------------------------- 3. evolution
{
  const { ctx, page, errors } = await scenario('evolve');
  let tier = 0;
  let shot = false;
  for (let i = 0; i < 40 && tier < 2; i++) {
    await sleep(100);
    tier = (await bot(page)).tier;
    if (tier >= 2 && !shot) {
      await sleep(250);
      await page.screenshot({ path: join(out, 'm2-06-evolution.png') });
      shot = true;
    }
  }
  check(tier === 2, `commander evolves to COMMANDER at 10 robots (tier index ${tier})`);
  const txt = await page.textContent('.tier');
  check(/COMMANDER/.test(txt ?? ''), `HUD shows the new tier (${txt})`);
  check(errors.length === 0, 'no runtime errors (evolution)');
  await ctx.close();
}

// ---------------------------------------------------------------- 4. building capture
{
  const { ctx, page, errors } = await scenario('capture');
  await sleep(2200);
  await page.screenshot({ path: join(out, 'm2-07-capturing.png') });
  await sleep(3000);
  const d = (await bot(page)).dbg;
  check(d.buildingsOwned >= 1, `factory captured by standing in its zone (${d.buildingsOwned})`);
  await page.screenshot({ path: join(out, 'm2-08-captured.png') });
  check(errors.length === 0, 'no runtime errors (capture)');
  await ctx.close();
}

// ---------------------------------------------------------------- 5. event countdown + pickup
{
  const { ctx, page, errors } = await scenario('event');
  await sleep(300);
  const t1 = await page.textContent('.evbox .when');
  await sleep(2100);
  const t2 = await page.textContent('.evbox .when');
  await page.screenshot({ path: join(out, 'm2-09-event-countdown.png') });
  const n1 = Number((t1 ?? '').replace(/\D/g, ''));
  const n2 = Number((t2 ?? '').replace(/\D/g, ''));
  check(n1 > n2 && n2 >= 1, `event countdown visible and decreasing (${t1} → ${t2})`);
  await sleep((n2 + 0.3) * 1000);
  const cdp = await ctx.newCDPSession(page);
  const touch = touchApi(cdp);
  await touch.down(1, 150, 290);
  await touch.move(1, 150, 230);
  await sleep(900);
  await touch.up(1);
  await sleep(300);
  const d = (await bot(page)).dbg;
  check(d.stats.eventsWon >= 1 && d.weapon, `supply drop collected → special weapon (${d.weapon})`);
  await page.screenshot({ path: join(out, 'm2-10-event-won.png') });
  check(errors.length === 0, 'no runtime errors (event)');
  await ctx.close();
}

// ---------------------------------------------------------------- 6. desktop keyboard + mouse
{
  const { ctx, page, errors } = await open({ viewport: { width: 1280, height: 720 }, locale: 'en-US' }, 'skipintro=1&debug=1&seed=99');
  await page.click('.play-btn');
  await waitPlaying(page);
  const held = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 7000) {
    const v = (await bot(page)).dbg.neutralPath;
    const want = new Set();
    if (v) {
      if (v[0] > 10) want.add('d');
      if (v[0] < -10) want.add('a');
      if (v[1] > 10) want.add('s');
      if (v[1] < -10) want.add('w');
    }
    for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    await sleep(70);
  }
  for (const k of held) await page.keyboard.up(k);
  const d1 = (await bot(page)).dbg;
  check(d1.stats.recruited >= 2, `keyboard movement recruits neutrals (${d1.stats.recruited})`);
  await page.mouse.move(1100, 200);
  await page.mouse.down();
  await sleep(800);
  await page.mouse.up();
  const d2 = (await bot(page)).dbg;
  check(d2.shotsFired > d1.shotsFired, `mouse aim + left click fires (${d2.shotsFired - d1.shotsFired} shots)`);
  check(d2.aim < 0 && d2.aim > -Math.PI / 2, `mouse aims up-right (aim=${d2.aim.toFixed(2)})`);
  await page.screenshot({ path: join(out, 'm2-11-desktop.png') });
  await page.keyboard.press('Escape');
  await sleep(300);
  check(await page.isVisible('.pause-overlay:not(.hidden)'), 'Esc pauses');
  const a = (await bot(page)).tick;
  await sleep(400);
  check(a === (await bot(page)).tick, 'simulation frozen in pause');
  check(errors.length === 0, 'no runtime errors (desktop)');
  await ctx.close();
}

// ---------------------------------------------------------------- 7. performance sampling
async function sampleFps(page, ms) {
  const vals = [];
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await sleep(500);
    const b = await bot(page);
    vals.push({ fps: b.fps, sim: b.sim, units: b.units, proj: b.projectiles, q: b.quality });
  }
  const avg = (k) => vals.reduce((s, v) => s + v[k], 0) / vals.length;
  return { fps: +avg('fps').toFixed(1), minFps: +Math.min(...vals.map((v) => v.fps)).toFixed(1), simMs: +avg('sim').toFixed(2), units: Math.max(...vals.map((v) => v.units)), projectiles: Math.max(...vals.map((v) => v.proj)), quality: vals.at(-1).q };
}
{
  const { ctx, page } = await open(PHONE, 'autoplay=1&debug=1&seed=21');
  await sleep(25000);
  report.perf.normal = await sampleFps(page, 10000);
  await page.screenshot({ path: join(out, 'm2-12-battle.png') });
  await ctx.close();
  const s = await scenario('stress');
  await sleep(1500);
  report.perf.stress = await sampleFps(s.page, 10000);
  await s.page.screenshot({ path: join(out, 'm2-13-stress.png') });
  await s.ctx.close();
  console.log(`      perf (headless Chromium, software rendering, 844×390 @2x): ${JSON.stringify(report.perf)}`);
}

// ---------------------------------------------------------------- 8. full match → results
{
  const { ctx, page, errors } = await open(PHONE, 'autoplay=1&duration=40&debug=1&seed=5');
  await page.waitForSelector('.results', { timeout: 70000 });
  await sleep(800);
  check(await page.isVisible('.podium li.me'), 'match completes → results with final ranking');
  const stats = await page.$$eval('.results .stat', (els) => els.length);
  check(stats === 8, `results show 8 statistics (${stats})`);
  await page.screenshot({ path: join(out, 'm2-14-results.png') });
  await page.tap('[data-go="menu"]');
  await sleep(400);
  await page.tap('[data-go="collection"]');
  await sleep(500);
  await page.screenshot({ path: join(out, 'm2-15-collection.png'), fullPage: true });
  check((await page.$$('.card')).length === 20, 'collection: 12 class cards + 8 tier cards');
  await page.tap('[data-go="back"]');
  await sleep(300);
  await page.tap('.menu-bottom [data-go="settings"]');
  await sleep(300);
  await page.screenshot({ path: join(out, 'm2-16-settings.png') });
  check(errors.length === 0, 'no runtime errors (full match)');
  await ctx.close();
}

// ---------------------------------------------------------------- 9. portrait guard
{
  const { ctx, page } = await open({ ...PHONE, viewport: { width: 390, height: 844 } }, 'skipintro=1&debug=1');
  await page.tap('.play-btn');
  await sleep(600);
  check(await page.isVisible('.rotate:not(.hidden)'), 'portrait: rotate-to-landscape prompt');
  await page.screenshot({ path: join(out, 'm2-17-portrait.png') });
  await page.tap('.rotate button');
  await sleep(300);
  check(await page.isHidden('.rotate'), 'portrait: can continue anyway');
  await ctx.close();
}

await browser.close();
await writeFile(join(out, 'e2e-report.json'), JSON.stringify(report, null, 2));
console.log(failures.length ? `\n${failures.length} FAILURE(S)` : '\nALL E2E CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
