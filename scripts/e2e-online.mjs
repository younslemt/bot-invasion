// Online end-to-end test: the real server bundle + two real browsers.
// Usage: npm run build && node scripts/e2e-online.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'artifacts');
await mkdir(out, { recursive: true });
const PORT = 18000 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, [join(root, 'dist/server.cjs')], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', MATCH_SECONDS: '45', QUICK_WAIT_MS: '3000' }, stdio: ['ignore', 'pipe', 'pipe'] });
const serverLog = [];
srv.stdout.on('data', (d) => serverLog.push(String(d).trim()));
srv.stderr.on('data', (d) => serverLog.push('ERR ' + String(d).trim()));
await new Promise((r) => setTimeout(r, 1200));
const base = `http://127.0.0.1:${PORT}/`;
const failures = [];
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures.push(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bot = (p) => p.evaluate(() => window.__BOT);
const browser = await chromium.launch();
try {
  const ctxA = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
  for (const c of [ctxA, ctxB]) await c.addInitScript(() => localStorage.setItem('botinvasion.consent', 'no'));
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  const errs = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errs.push(String(e)));
  await A.goto(`${base}?skipintro=1&debug=1`);
  await A.tap('.online-btn');
  await sleep(300);
  await A.tap('[data-o="create"]');
  await A.waitForSelector('.codebox b', { timeout: 5000 });
  const code = (await A.textContent('.codebox b')).trim();
  check(/^[A-Z0-9]{4}$/.test(code), `private room created (${code})`);
  // Instant Challenge: the friend opens the invite link and lands in the room.
  await B.goto(`${base}?join=${code}&debug=1`);
  await A.waitForFunction(() => document.querySelectorAll('.lobby li:not(.ai)').length === 2, null, { timeout: 5000 });
  check(true, 'invite link joins the same room (2 humans in lobby)');
  await A.screenshot({ path: join(out, 'm3-01-lobby-host.png') });
  await B.screenshot({ path: join(out, 'm3-02-lobby-guest.png') });
  await A.tap('[data-l="start"]');
  for (const p of [A, B]) await p.waitForFunction(() => window.__BOT && window.__BOT.dbg && window.__BOT.dbg.online && window.__BOT.phase === 'playing', null, { timeout: 10000 });
  check(true, 'both browsers in the same online match');
  const a0 = (await bot(A)).dbg;
  const b0 = (await bot(B)).dbg;
  check(a0.others.length === 5 && a0.others.filter((o) => o.ai).length === 3, 'room = 2 humans + 3 flagged AI');
  const aId = a0.others.find((o) => !o.ai && Math.abs(o.x - a0.pos[0]) < 1 && Math.abs(o.y - a0.pos[1]) < 1)?.id ?? 0;
  const seenBefore = b0.others[aId].x;
  // Player A moves with the touch stick while B watches.
  const cdp = await ctxA.newCDPSession(A);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  await touch('touchStart', [{ x: 150, y: 290, id: 1 }]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: 150 + i * 9, y: 290 - i * 4, id: 1 }]); await sleep(30); }
  await sleep(1500);
  await touch('touchEnd', []);
  await sleep(300);
  const seenAfter = (await bot(B)).dbg.others[aId].x;
  check(Math.abs(seenAfter - seenBefore) > 100, `B sees A move in real time (Δx=${(seenAfter - seenBefore).toFixed(0)})`);
  const aState = await bot(A);
  check(aState.dbg.correction < 60, `client prediction stays close to the server (avg correction ${aState.dbg.correction.toFixed(1)} px)`);
  // B fires with the mouse.
  await B.mouse.move(900, 200);
  await B.mouse.down();
  await sleep(700);
  await B.mouse.up();
  await sleep(200);
  check((await bot(B)).dbg.shotsFired > 0, 'desktop player fires through the server');
  await A.screenshot({ path: join(out, 'm3-03-online-phone.png') });
  await B.screenshot({ path: join(out, 'm3-04-online-desktop.png') });
  // Reload B: reconnects to the same seat.
  const bId = (await bot(B)).dbg.others.findIndex((o, i) => i !== aId && !o.ai);
  await B.reload();
  await B.waitForFunction(() => window.__BOT && window.__BOT.dbg && window.__BOT.dbg.online && window.__BOT.phase === 'playing', null, { timeout: 10000 });
  check(true, 'page reload → automatic resume of the same match');
  // Close B: A sees the AI take over B's commander.
  await ctxB.close();
  await sleep(1200);
  const others = (await bot(A)).dbg.others;
  check(others[bId]?.ai === true, `disconnected player replaced by the AI (player ${bId})`);
  await A.waitForSelector('.results', { timeout: 60000 });
  check(await A.isVisible('.podium li.me'), 'online match ends with server ranking on the results screen');
  await A.screenshot({ path: join(out, 'm3-05-online-results.png') });
  check(errs.length === 0, `no runtime errors (${errs.slice(0, 2).join(' | ')})`);
} finally {
  await browser.close();
  srv.kill();
  await writeFile(join(out, 'server-log.txt'), serverLog.join('\n'));
}
console.log(failures.length ? `\n${failures.length} FAILURE(S)` : '\nALL ONLINE E2E CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
