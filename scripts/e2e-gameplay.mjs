// v0.4.2 gameplay e2e (real Chromium): difficulty picker (default RECRUIT, persisted),
// contextual onboarding (advances on real actions, skippable), starter robots,
// aim-assist setting (on for touch, off for mouse), private-room difficulty,
// hacking cues, results difficulty badge. Screenshots → docs/screenshots/v042-*.png
import { chromium } from 'playwright';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const root = process.cwd();
const url = pathToFileURL(join(root, 'dist/index.html')).href;
const out = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' };
const DESK = { viewport: { width: 1280, height: 720 }, locale: 'fr-FR' };
const browser = await chromium.launch();
const errors = [];
async function open(opts, q) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('vibrate') && errors.push(m.text()));
  await page.goto(`${url}?${q}`);
  return { ctx, page };
}
const bot = (page) => page.evaluate(() => window.__BOT);
async function waitPlaying(page) {
  for (let i = 0; i < 120; i++) {
    const b = await bot(page);
    if (b && b.phase === 'playing' && b.dbg) return b;
    await sleep(100);
  }
  return null;
}

try {
  // 1. Menu: four difficulties, RECRUIT by default, choice persisted.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1');
    await page.waitForSelector('.diff');
    const labels = await page.locator('.diff').allTextContents();
    const on = await page.locator('.diff.on').textContent();
    ok('menu: 4 difficulty levels, RECRUIT selected by default', labels.length === 4 && /RECRUE/.test(on ?? ''), labels.join(' · '));
    await page.screenshot({ path: join(out, 'v042-01-menu-difficulty.png') });
    await page.tap('[data-diff="titan"]');
    await page.reload();
    await page.waitForSelector('.diff');
    ok('difficulty choice persisted', /TITAN/.test((await page.locator('.diff.on').textContent()) ?? ''));
    await page.tap('[data-diff="recruit"]');
    await page.tap('[data-go="settings"]');
    await page.waitForSelector('[data-k="aimAssist"]', { state: 'attached' });
    ok('touch screen: aim assist available and ON by default', await page.isChecked('[data-k="aimAssist"]'));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(DESK, 'skipintro=1');
    await page.click('[data-go="settings"]');
    await page.waitForSelector('[data-k="aimAssist"]', { state: 'attached' });
    ok('mouse: aim assist OFF by default (optional for everyone)', !(await page.isChecked('[data-k="aimAssist"]')));
    await page.click('[data-go="back"]');
    await page.click('[data-go="online"]');
    await page.waitForSelector('.rdiff');
    const opts = await page.locator('.rdiff option').allTextContents();
    const sel = await page.locator('.rdiff').inputValue();
    ok('private room: host can pick the AI difficulty (COMMANDER by default)', opts.length === 4 && sel === 'commander', opts.join(' · '));
    await ctx.close();
  }

  // 2. First solo match on desktop: onboarding advances with real actions; starter robots nearby.
  {
    const { ctx, page } = await open(DESK, 'skipintro=1&debug=1&seed=42');
    await page.click('.play-btn');
    const b = await waitPlaying(page);
    ok('solo match uses the chosen difficulty (RECRUIT)', b?.dbg?.difficulty === 'recruit', b?.dbg?.difficulty);
    ok('robot availability: neutral robots near the player at the start', (b?.dbg?.neutralsNear ?? 0) >= 8, `${b?.dbg?.neutralsNear} within 330 px`);
    await page.waitForSelector('.coach:not(.hidden)');
    const c1 = await page.locator('.coach').textContent();
    ok('onboarding: step 1/7 MOVE shown without pausing the game', /1\/7/.test(c1 ?? '') && /DÉPLACE/.test(c1 ?? ''), c1 ?? '');
    await page.screenshot({ path: join(out, 'v042-02-onboarding-move.png') });
    // Head toward the starter robots (they are placed toward the map centre).
    const pos = b.dbg.pos;
    const keys = [pos[0] < 1800 ? 'KeyD' : 'KeyA', pos[1] < 1300 ? 'KeyS' : 'KeyW'];
    for (const k of keys) await page.keyboard.down(k);
    let army = 0;
    for (let i = 0; i < 40 && (army < 1 || i < 9); i++) {
      await sleep(150);
      army = (await bot(page)).dbg.others[0].army;
    }
    for (const k of keys) await page.keyboard.up(k);
    await sleep(400);
    const c2 = await page.locator('.coach').textContent();
    ok('onboarding: moving and recruiting advance the steps', !/1\/7/.test(c2 ?? '') && army >= 1, `army ${army} · ${c2}`);
    await page.screenshot({ path: join(out, 'v042-03-onboarding-progress.png') });
    await page.click('.coach [data-skip]');
    await sleep(200);
    ok('onboarding: SKIP hides it', await page.locator('.coach').evaluate((e) => e.classList.contains('hidden')));
    const step = await page.evaluate(() => JSON.parse(localStorage.getItem('botinvasion.settings.v2')).onboardStep);
    ok('onboarding: skip remembered for next matches', step === 7, `onboardStep ${step}`);
    await ctx.close();
  }

  // 3. Hacking cues (phone, QA scenario): circled hackable robot + HACK target reticle.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=7&scenario=hack');
    await page.tap('.play-btn');
    await waitPlaying(page);
    await sleep(600);
    await page.screenshot({ path: join(out, 'v042-04-hack-target.png') });
    await page.tap('.ab-hack');
    let d = (await bot(page)).dbg;
    for (let i = 0; i < 30 && d.stats.stolen < 1; i++) {
      await sleep(200);
      d = (await bot(page)).dbg;
    }
    ok('hack without aiming: the highlighted robot is stolen', d.stats.stolen >= 1, `stolen ${d.stats.stolen}`);
    await page.screenshot({ path: join(out, 'v042-05-hack-success.png') });
    await ctx.close();
  }

  // 4. Results show the difficulty (short autoplay match).
  {
    const { ctx, page } = await open(DESK, 'skipintro=1&autoplay=1&duration=12&difficulty=commander');
    await page.waitForSelector('.results', { timeout: 90_000 });
    const t = await page.locator('.res-diff').textContent();
    ok('results: difficulty shown', /COMMANDANT/.test(t ?? ''), t ?? '');
    await page.screenshot({ path: join(out, 'v042-06-results.png') });
    await ctx.close();
  }
  ok('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  writeFileSync('docs/e2e-report-v042.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
