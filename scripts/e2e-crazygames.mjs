// CrazyGames SDK integration e2e on the CrazyGames build, with a local stand-in
// for window.CrazyGames.SDK (the real SDK script is not reachable from the test
// machine). Checks: gameplay start/stop events, device type and locale from
// system info, audio mute setting (initial + live change), progress saved in
// the Data module, cosmetic unlocks, instant rematch, no ads requested.
import { chromium } from 'playwright';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const url = pathToFileURL(join(process.cwd(), 'dist-portal/crazygames/index.html')).href;
const out = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch();
const errors = [];

/** Installs a stand-in SDK before the page scripts run. */
function mockSdk(opts) {
  return (o) => {
    const log = { start: 0, stop: 0, happy: 0, ads: 0, sets: {} };
    const store = { ...(o.data || {}) };
    const listeners = [];
    window.__cg = { log, store, listeners };
    window.CrazyGames = {
      SDK: {
        init: () => Promise.resolve(),
        game: {
          gameplayStart: () => log.start++,
          gameplayStop: () => log.stop++,
          happytime: () => log.happy++,
          settings: { muteAudio: !!o.muteAudio, disableChat: false },
          addSettingsChangeListener: (l) => listeners.push(l),
          removeSettingsChangeListener: () => {},
        },
        ad: { requestAd: () => log.ads++, hasAdblock: () => Promise.resolve(false) },
        user: { systemInfo: { device: { type: o.device }, locale: o.locale, countryCode: 'BE' } },
        data: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => {
            store[k] = String(v);
            log.sets[k] = (log.sets[k] || 0) + 1;
          },
          removeItem: (k) => delete store[k],
          clear: () => Object.keys(store).forEach((k) => delete store[k]),
        },
      },
    };
  };
}
async function open(ctxOpts, sdkOpts, q = 'debug=1&seed=7') {
  const ctx = await browser.newContext(ctxOpts);
  await ctx.addInitScript(mockSdk(sdkOpts), sdkOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}?${q}`);
  await sleep(700);
  return { ctx, page };
}
const cg = (page) => page.evaluate(() => ({ log: window.__cg.log, store: window.__cg.store }));
async function waitPlaying(page) {
  for (let i = 0; i < 150; i++) {
    const b = await page.evaluate(() => window.__BOT);
    if (b && b.phase === 'playing') return;
    await sleep(100);
  }
}
// A profile at level 11 (Lieutenant) already saved in the player's CrazyGames account.
const savedProfile = JSON.stringify({ name: 'Younes', xp: 3800, matches: 30, wins: 9, bestNetwork: 60, totalCaptured: 200, totalStolen: 40 });
const onboarded = JSON.stringify({ onboardStep: 7 });

try {
  // 1. Desktop browser, SDK says "mobile", French locale, saved progress in the Data module.
  {
    const { ctx, page } = await open({ viewport: { width: 844, height: 390 }, locale: 'en-US' }, { device: 'mobile', locale: 'fr-FR', data: { 'botinvasion.profile.v2': savedProfile, 'botinvasion.settings.v2': onboarded } });
    const chip = await page.locator('.menu-top .chip').innerText();
    ok('Data module: progress loaded from the CrazyGames account', /Younes/i.test(chip) && /11/.test(chip) && /lieutenant/i.test(chip), chip.replace(/\s+/g, ' '));
    ok('locale from SDK system info (fr-FR → French)', /JOUER/i.test(await page.locator('.play-btn').first().innerText()));
    await page.click('.play-btn');
    await waitPlaying(page);
    await sleep(400);
    ok('device type from SDK: mobile controls shown (FIRE) on a mouse browser', await page.isVisible('.ab-fire'));
    let l = (await cg(page)).log;
    ok('gameplayStart sent when the match starts', l.start === 1, JSON.stringify(l));
    await page.click('.hud .pause-btn, [aria-label="Pause"], .pause-btn');
    await sleep(300);
    l = (await cg(page)).log;
    ok('gameplayStop sent on the pause menu', l.stop === 1, JSON.stringify(l));
    await page.screenshot({ path: join(out, 'v051-01-cg-mobile-fr.png') });
    await ctx.close();
  }

  // 2. English locale, audio muted by the platform, then unmuted live.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 }, locale: 'fr-FR' }, { device: 'desktop', locale: 'en-US', muteAudio: true, data: { 'botinvasion.settings.v2': onboarded, 'botinvasion.profile.v2': savedProfile } });
    ok('locale en-US on a French browser → English', /PLAY/i.test(await page.locator('.play-btn').first().innerText()));
    await page.click('.play-btn');
    await waitPlaying(page);
    await sleep(300);
    ok('desktop device: no FIRE button', !(await page.isVisible('.ab-fire')));
    let b = await page.evaluate(() => window.__BOT);
    ok('muteAudio=true silences the game', b.soundOn === false);
    await page.evaluate(() => window.__cg.listeners.forEach((f) => f({ muteAudio: false, disableChat: false })));
    await sleep(200);
    b = await page.evaluate(() => window.__BOT);
    ok('live settings change: sound back when the platform unmutes', b.soundOn === true);
    await page.evaluate(() => window.__cg.listeners.forEach((f) => f({ muteAudio: true, disableChat: false })));
    await sleep(200);
    b = await page.evaluate(() => window.__BOT);
    ok('live settings change: muted again', b.soundOn === false);
    await ctx.close();
  }

  // 2b. Brand-new player: no splash, no menu — straight into a first RECRUIT match with the coach.
  {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, locale: 'en-US' });
    await ctx.addInitScript(mockSdk({ device: 'mobile', locale: 'en-US' }), { device: 'mobile', locale: 'en-US' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    const t0 = Date.now();
    await page.goto(`${url}?debug=1&seed=7`);
    await waitPlaying(page);
    const dt = (Date.now() - t0) / 1000;
    const d = (await page.evaluate(() => window.__BOT)).dbg;
    ok('new player lands in gameplay with zero clicks (RECRUIT)', dt < 8 && d.difficulty === 'recruit', `${dt.toFixed(1)} s incl. countdown, ${d.difficulty}`);
    await sleep(1500);
    ok('first match: onboarding coach shown', await page.isVisible('.coach'));
    await page.screenshot({ path: join(out, 'v051-00-first-launch.png') });
    await ctx.close();
  }

  // 3. A full (short) match: XP saved to the Data module, unlock + happytime, instant rematch, no ads.
  {
    const lvl1 = JSON.stringify({ name: 'Younes', xp: 90, matches: 1, wins: 0, bestNetwork: 5, totalCaptured: 3, totalStolen: 0 });
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 } }, { device: 'desktop', locale: 'en-US', data: { 'botinvasion.profile.v2': lvl1, 'botinvasion.settings.v2': onboarded } }, 'debug=1&seed=7&duration=10');
    await page.click('.play-btn');
    await waitPlaying(page);
    for (let i = 0; i < 200 && !(await page.locator('[data-go="again"]').count()); i++) await sleep(100);
    await sleep(400);
    const s = await cg(page);
    const prof = JSON.parse(s.store['botinvasion.profile.v2']);
    ok('match result: XP written to the Data module', prof.xp > 90 && prof.matches === 2, `xp ${prof.xp}`);
    const unl = await page.locator('.unlocks').count();
    ok('level up shows the new unlock and triggers happytime once', unl === 1 && s.log.happy === 1, `unlock block ${unl}, happytime ${s.log.happy}`);
    ok('gameplayStop sent on the results screen', s.log.stop >= 1, JSON.stringify(s.log));
    await page.screenshot({ path: join(out, 'v051-02-results-unlock.png') });
    const t0 = Date.now();
    await page.click('[data-go="again"]');
    await waitPlaying(page);
    const dt = (Date.now() - t0) / 1000;
    ok('instant rematch: back in play without the matchmaking screen', dt < 5, `${dt.toFixed(1)} s incl. the 3 s countdown`);
    ok('no ad requested (Basic Launch)', (await cg(page)).log.ads === 0);
    await ctx.close();
  }

  // 4. Garage: pick an unlocked army colour, saved in the account.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 } }, { device: 'desktop', locale: 'en-US', data: { 'botinvasion.profile.v2': savedProfile, 'botinvasion.settings.v2': onboarded } });
    await page.click('[data-go="profile"]');
    await sleep(300);
    const locked = await page.locator('.swatch.locked').count();
    await page.click('.swatch[data-kind="army"][data-id="crimson"]');
    await sleep(300);
    const prof = JSON.parse((await cg(page)).store['botinvasion.profile.v2']);
    ok('garage: unlocked colour selected and saved; higher ones locked', prof.armyColor === 'crimson' && locked > 0, `locked ${locked}`);
    await page.screenshot({ path: join(out, 'v051-03-garage.png') });
    await ctx.close();
  }
  ok('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  writeFileSync('docs/e2e-report-v051-crazygames.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
