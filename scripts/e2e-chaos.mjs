// v0.4.3 chaos map elements e2e (Chromium, landscape phone emulation + desktop):
// teleport portal with a 24-robot army, mystery crates of every rarity, capsule and
// EMP pickup collected by walking onto them, HUD boost chips, minimap markers.
// Screenshots → docs/screenshots/v043-1x-*.png
import { chromium } from 'playwright';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';

const url = pathToFileURL(join(process.cwd(), 'dist/index.html')).href;
const out = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' };
const browser = await chromium.launch();
const errors = [];
async function open(opts, q) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => localStorage.setItem('botinvasion.settings.v2', JSON.stringify({ onboardStep: 7, lang: 'fr' })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('vibrate') && errors.push(m.text()));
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

try {
  // 1. Portal: commander + 24 robots teleport together, nobody lost, cooldown set.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=7&scenario=portal');
    await page.tap('.play-btn');
    await waitPlaying(page);
    const d0 = await dbg(page);
    await sleep(450);
    await page.screenshot({ path: join(out, 'v043-10-portal-activation.png') });
    let d = d0;
    let toast = '';
    for (let i = 0; i < 40 && d.teleports < 1; i++) {
      await sleep(100);
      d = await dbg(page);
    }
    toast = await page.evaluate(() => [...document.querySelectorAll('.show')].map((e) => e.textContent).join(' | '));
    await sleep(500);
    d = await dbg(page);
    await page.screenshot({ path: join(out, 'v043-11-portal-arrival.png') });
    const exit = d.portals[d.portals[0][2]];
    const de = Math.hypot(d.pos[0] - exit[0], d.pos[1] - exit[1]);
    ok('portal: commander + army teleported to the linked portal', d.teleports >= 1 && de < 260, `${d.teleports} teleport(s), ${Math.round(de)} px from the exit`);
    ok('portal: army intact after teleport', d.followers >= d0.followers, `${d0.followers} → ${d.followers} robots`);
    ok('portal: arrival notification shown', /téléport/i.test(toast), toast);
    ok('portal: cooldown active after use', d.portalReadyIn > 0, `${(d.portalReadyIn / 30).toFixed(1)} s`);
    await ctx.close();
  }

  // 2. Crates of every rarity + capsule + EMP; walk onto them with the joystick.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=7&scenario=crates');
    await page.tap('.play-btn');
    await waitPlaying(page);
    await sleep(300);
    const d0 = await dbg(page);
    ok('crates: 4 rarities + capsule + EMP on the map', d0.pickups.length === 6 && new Set(d0.pickups.filter((p) => p.kind === 'crate').map((p) => p.rarity)).size === 4);
    await page.screenshot({ path: join(out, 'v043-12-crates-all-rarities.png') });
    const cdp = await ctx.newCDPSession(page);
    const pt = (type, list) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map(([x, y]) => ({ x, y, id: 1 })) });
    // Joystick: up-left, then sweep right along the crate row.
    await pt('touchStart', [[180, 290]]);
    const target = async (tx, ty, ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const d = await dbg(page);
        const a = Math.atan2(ty - d.pos[1], tx - d.pos[0]);
        if (Math.hypot(ty - d.pos[1], tx - d.pos[0]) < 12) break;
        await pt('touchMove', [[180 + Math.cos(a) * 45, 290 + Math.sin(a) * 45]]);
        await sleep(60);
      }
    };
    await target(1700, 330, 4000);
    await target(1780, 330, 2500);
    await target(1860, 330, 2500);
    const mid = await dbg(page);
    const chips = await page.locator('.buffs .buff').allTextContents();
    await page.screenshot({ path: join(out, 'v043-13-crate-reward.png') });
    await target(1940, 330, 2500);
    await target(1900, 560, 4000);
    await target(1700, 560, 4000);
    await pt('touchEnd', [[180, 290]]);
    await sleep(300);
    const d = await dbg(page);
    ok('crates: collected by walking onto them (move-only, no button)', d.pickupsTaken >= 5, `${d.pickupsTaken} pickups, ${d.pickups.length} left`);
    ok('crates: rewards applied (robots and/or boosts)', d.followers > d0.followers || d.buffs.some((b) => b > 0), `robots ${d0.followers} → ${d.followers}, boosts ${JSON.stringify(d.buffs)}`);
    ok('crates: boost chips with remaining seconds shown in the HUD', mid.buffs.some((b) => b > 0) && chips.length >= 1 && chips.every((c) => /\d+s$/.test(c.trim())), chips.join(' | '));
    await page.screenshot({ path: join(out, 'v043-14-after-pickups.png') });
    await ctx.close();
  }

  // 3. Desktop view of the same scene (minimap markers, mouse unchanged).
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 } }, 'skipintro=1&debug=1&seed=7&scenario=crates');
    await page.click('.play-btn');
    await waitPlaying(page);
    await sleep(400);
    await page.screenshot({ path: join(out, 'v043-15-desktop-crates.png') });
    const d = await dbg(page);
    ok('desktop: same pickups and portals rendered', d.pickups.length === 6 && d.portals.length === 4);
    await ctx.close();
  }

  // 4. Regular match: the event director spawns the first collectible in 15–25 s.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=4242');
    await page.tap('.play-btn');
    await waitPlaying(page);
    let first = -1;
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      const d = await dbg(page);
      if (d.pickups.length) {
        first = (Date.now() - t0) / 1000;
        break;
      }
      await sleep(250);
    }
    ok('director: first collectible appears within 15–25 s of play', first >= 13 && first <= 27, `${first.toFixed(1)} s (wall clock)`);
    await page.screenshot({ path: join(out, 'v043-16-first-crate-match.png') });
    await ctx.close();
  }
  ok('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  writeFileSync('docs/e2e-report-v043-chaos.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
