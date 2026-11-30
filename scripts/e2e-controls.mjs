// v0.4.3 mobile combat controls e2e (Chromium, landscape phone emulation with real
// multi-touch via CDP): FIRE button (tap, hold = auto-aim, drag = manual aim), move
// while firing in the opposite direction, move while pressing HACK/SHIELD, touch
// cancel and focus loss recovery, desktop unchanged. Screenshots → docs/screenshots/v043-*.png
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
  for (let i = 0; i < 120; i++) {
    const b = await page.evaluate(() => window.__BOT);
    if (b && b.phase === 'playing' && b.dbg) return;
    await sleep(100);
  }
}
function touchApi(cdp) {
  const pts = new Map();
  // CDP: touchStart/touchMove list the active points; touchEnd lists the points that end; touchCancel cancels all.
  const send = (type, list = [...pts.entries()]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map(([id, [x, y]]) => ({ x, y, id })) });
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
      const p = pts.get(id);
      pts.delete(id);
      await send('touchEnd', [[id, p]]);
    },
    cancel: async () => {
      pts.clear();
      await send('touchCancel', []);
    },
  };
}
const center = async (page, sel) => {
  const b = await page.locator(sel).boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};

try {
  // 1. Layout: FIRE is the biggest control, on the right; abilities around it.
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=4242');
    await page.tap('.play-btn');
    await waitPlaying(page);
    const fire = await page.locator('.ab-fire').boundingBox();
    const hack = await page.locator('.ab-hack').boundingBox();
    ok('FIRE button visible bottom-right, larger than HACK', fire && fire.x > 844 / 2 && fire.width > hack.width * 1.3, `FIRE ${Math.round(fire.width)} px, HACK ${Math.round(hack.width)} px`);
    const cdp = await ctx.newCDPSession(page);
    const touch = touchApi(cdp);
    const [fx, fy] = await center(page, '.ab-fire');
    const before = await dbg(page);

    // 2. Move LEFT while dragging FIRE to the RIGHT (manual aim east).
    await touch.down(1, 200, 290);
    await touch.down(2, fx, fy);
    for (let i = 1; i <= 6; i++) {
      await touch.move(1, 200 - i * 9, 290);
      await touch.move(2, fx + i * 7, fy);
      await sleep(30);
    }
    await sleep(1400);
    const mid = await dbg(page);
    await page.screenshot({ path: join(out, 'v043-01-move-left-fire-right.png') });
    ok('moves west while firing east (independent pointers)', mid.pos[0] < before.pos[0] - 80 && Math.abs(mid.aim) < 0.3 && mid.shotsFired > before.shotsFired + 2, `dx ${Math.round(mid.pos[0] - before.pos[0])}, aim ${mid.aim.toFixed(2)}, shots +${mid.shotsFired - before.shotsFired}`);
    ok('manual drag disables auto-aim', mid.inp.fire && !mid.inp.autoAim);
    // 3. Diagonal movement + firing.
    await touch.move(1, 140, 240);
    await sleep(600);
    const dg = await dbg(page);
    ok('diagonal movement keeps firing', Math.abs(dg.inp.mx) > 0.3 && Math.abs(dg.inp.my) > 0.3 && dg.inp.fire, JSON.stringify(dg.inp));
    // 4. HACK and SHIELD presses never interrupt movement.
    const [hx, hy] = await center(page, '.ab-hack');
    await touch.down(3, hx, hy);
    await sleep(150);
    const hk = await dbg(page);
    await touch.up(3);
    const [sx, sy] = await center(page, '.ab-shield');
    await touch.down(3, sx, sy);
    await sleep(150);
    const sh = await dbg(page);
    await touch.up(3);
    ok('pressing HACK/SHIELD keeps moving and firing', Math.hypot(hk.inp.mx, hk.inp.my) > 0.5 && Math.hypot(sh.inp.mx, sh.inp.my) > 0.5 && hk.inp.fire && sh.inp.fire, JSON.stringify([hk.inp, sh.inp]));
    await touch.up(2);
    await sleep(250);
    const rel = await dbg(page);
    ok('releasing FIRE stops firing; movement continues', !rel.inp.fire && Math.hypot(rel.inp.mx, rel.inp.my) > 0.5, JSON.stringify(rel.inp));
    // 5. Touch cancellation: nothing stays stuck; controls work again afterwards.
    await touch.cancel();
    await sleep(200);
    const cc = await dbg(page);
    ok('touch cancel releases movement and fire', cc.inp.mx === 0 && cc.inp.my === 0 && !cc.inp.fire);
    await touch.down(4, 200, 290);
    await touch.move(4, 250, 290);
    await sleep(200);
    ok('controls work again after a cancel', (await dbg(page)).inp.mx > 0.5);
    // 6. Focus loss releases everything.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(150);
    const bl = await dbg(page);
    ok('focus loss releases movement (no stuck stick)', bl.inp.mx === 0 && bl.inp.my === 0);
    await touch.up(4);
    // 7. Quick tap fires.
    const s0 = (await dbg(page)).shotsFired;
    await touch.down(5, fx, fy);
    await sleep(40);
    await touch.up(5);
    await sleep(400);
    ok('a quick tap on FIRE shoots', (await dbg(page)).shotsFired > s0, `+${(await dbg(page)).shotsFired - s0}`);
    ok('no browser scroll during play', (await page.evaluate(() => [window.scrollX, window.scrollY])).every((v) => v === 0));
    await ctx.close();
  }

  // 8. Hold FIRE without dragging: server-side auto-aim at the visible enemy (QA scenario).
  {
    const { ctx, page } = await open(PHONE, 'skipintro=1&debug=1&seed=7&scenario=hack');
    await page.tap('.play-btn');
    await waitPlaying(page);
    await sleep(300);
    const cdp = await ctx.newCDPSession(page);
    const touch = touchApi(cdp);
    const [fx, fy] = await center(page, '.ab-fire');
    const s0 = (await dbg(page)).shotsFired;
    await touch.down(1, fx, fy);
    await sleep(900);
    const d = await dbg(page);
    await page.screenshot({ path: join(out, 'v043-02-auto-aim.png') });
    await touch.up(1);
    const want = d.autoTargetPos ? Math.atan2(d.autoTargetPos[1] - d.pos[1], d.autoTargetPos[0] - d.pos[0]) : NaN;
    ok('hold FIRE = auto-aim on a visible enemy, turret on it', d.inp.autoAim && d.autoTarget >= 0 && Math.abs(Math.atan2(Math.sin(d.aim - want), Math.cos(d.aim - want))) < 0.3 && d.shotsFired > s0, `aim ${d.aim.toFixed(2)} vs target ${want.toFixed(2)}, shots +${d.shotsFired - s0}`);
    await ctx.close();
  }

  // 9. Desktop: FIRE button hidden, mouse fire unchanged.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 } }, 'skipintro=1&debug=1&seed=4242');
    await page.click('.play-btn');
    await waitPlaying(page);
    ok('desktop: FIRE button hidden (mouse keeps click-to-fire)', !(await page.isVisible('.ab-fire')));
    const s0 = (await dbg(page)).shotsFired;
    await page.mouse.move(900, 200);
    await page.mouse.down();
    await sleep(600);
    await page.mouse.up();
    ok('desktop: click fires toward the mouse', (await dbg(page)).shotsFired > s0);
    await ctx.close();
  }
  // 10. Touchscreen laptop / tablet with a mouse (pointer: fine + hover): FIRE appears at the first touch.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 } }, 'skipintro=1&debug=1&seed=4242');
    await page.click('.play-btn');
    await waitPlaying(page);
    const fine = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches);
    const before = await page.isVisible('.ab-fire');
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 640, y: 200, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: 640, y: 200, id: 1 }] });
    await sleep(150);
    const after = await page.isVisible('.ab-fire');
    const s0 = (await dbg(page)).shotsFired;
    const [fx, fy] = await center(page, '.ab-fire');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fx, y: fy, id: 2 }] });
    await sleep(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: fx, y: fy, id: 2 }] });
    await sleep(200);
    ok('mouse-pointer device: FIRE appears at the first touch and fires', fine && !before && after && (await dbg(page)).shotsFired > s0, `pointer fine=${fine}, hidden before=${!before}, visible after=${after}`);
    await ctx.close();
  }
  // 11. Touch-capable device reporting a mouse-like pointer: FIRE shown from the start.
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 720 }, hasTouch: true }, 'skipintro=1&debug=1&seed=4242');
    await page.click('.play-btn');
    await waitPlaying(page);
    ok('touch-capable device: FIRE visible from the start', await page.isVisible('.ab-fire'));
    await ctx.close();
  }
  ok('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  writeFileSync('docs/e2e-report-v043-controls.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
