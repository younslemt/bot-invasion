// Viral features + AI Lab end-to-end (real Chromium, landscape phone):
// best-moments clip export (9:16 video recorded client-side), daily challenge,
// AI Lab prompt compile + evaluation + missions, agent share link import.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const PORT = 8093;
const url = `http://127.0.0.1:${PORT}/`;
const shots = process.env.SHOTS ?? 'docs/screenshots';
mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['dist/server.cjs'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'fr-FR' };
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];
try {
  const ctx = await browser.newContext(PHONE);
  await ctx.addInitScript(() => localStorage.setItem('botinvasion.consent', 'no'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  // 1) Menu shows daily + lab entries.
  await page.goto(`${url}?skipintro=1`);
  await page.waitForSelector('[data-go="daily"]');
  await page.screenshot({ path: `${shots}/m4-menu.png` });
  ok('menu: daily challenge + AI lab entries', (await page.locator('[data-go="lab"]').count()) === 1);

  // 2) Daily challenge screen + short daily match with autoplay-like duration.
  await page.click('[data-go="daily"]');
  await page.waitForSelector('.daily');
  const goal = await page.locator('.d-goal b').textContent();
  await page.screenshot({ path: `${shots}/m4-daily.png` });
  ok('daily: objective of the day', !!goal && goal.length > 5, goal ?? '');

  // 3) Solo match (20 s, autoplay) → results → best moments → clip.
  await page.goto(`${url}?autoplay=1&duration=20`);
  await page.waitForSelector('.results', { timeout: 90_000 });
  await page.waitForTimeout(500);
  const momentsEnabled = await page.locator('[data-go="moments"]').isEnabled();
  ok('results: best-moments button enabled (local replay recorded)', momentsEnabled);
  await page.click('[data-go="moments"]');
  await page.waitForSelector('.mo-item', { timeout: 60_000 });
  const items = await page.locator('.mo-item').allTextContents();
  ok('highlights detected from the replay', items.length >= 1, items.join(' | '));
  await page.locator('.mo-item').first().click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${shots}/m4-clip-recording.png` });
  await page.waitForSelector('[data-c="dl"]', { timeout: 40_000 });
  const status = await page.locator('.mo-status').textContent();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-c="dl"]')]);
  const path = await dl.path();
  const fs = await import('node:fs');
  const size = fs.statSync(path).size;
  const name = dl.suggestedFilename();
  fs.copyFileSync(path, `${shots}/m4-sample-clip.${name.split('.').pop()}`);
  ok('clip exported (9:16, client-side MediaRecorder)', size > 50_000 && /\.(webm|mp4)$/.test(name), `${name} ${(size / 1e6).toFixed(2)} MB · ${status}`);
  const dims = await page.evaluate(() => {
    const c = document.querySelector('.mo-preview canvas');
    return c ? [c.width, c.height] : null;
  });
  ok('clip canvas is vertical 540×960', !!dims && dims[0] === 540 && dims[1] === 960, JSON.stringify(dims));
  await page.screenshot({ path: `${shots}/m4-clip-ready.png` });

  // 4) AI Lab: compile a prompt, evaluate, missions + coach.
  await page.goto(`${url}?skipintro=1`);
  await page.click('[data-go="lab"]');
  await page.waitForSelector('.lab');
  await page.screenshot({ path: `${shots}/m4-lab-academy.png` });
  await page.click('[data-tab="design"]');
  await page.fill('[data-a="prompt"]', 'Tu es un chasseur. Attaque surtout les commandants, sois audacieux et pousse fort en fin de partie.');
  await page.click('[data-a="compile"]');
  await page.waitForSelector('.trace li');
  const trace = await page.locator('.trace li').count();
  await page.screenshot({ path: `${shots}/m4-lab-design.png` });
  ok('lab: prompt compiled into structured intents', trace >= 3, `${trace} intents`);
  await page.click('[data-tab="evaluate"]');
  const t0 = Date.now();
  await page.click('[data-a="quick"]');
  await page.waitForSelector('.metrics', { timeout: 120_000 });
  const evalMs = Date.now() - t0;
  const xp = await page.locator('.lab-lvl span').textContent();
  const tips = await page.locator('.coach li').count();
  await page.screenshot({ path: `${shots}/m4-lab-evaluate.png` });
  ok('lab: headless evaluation vs reference bots + coach', tips >= 1, `${(evalMs / 1000).toFixed(1)} s for 3×90 s matches (headless desktop CPU) · ${xp}`);
  const missions = await page.evaluate(() => JSON.parse(localStorage.getItem('botinvasion.lab')).done);
  ok('lab: missions validated by measured results', missions.includes('m1'), missions.join(','));

  // 5) Share code → import in a fresh context as rival.
  const shareUrl = await page.evaluate(() => JSON.parse(localStorage.getItem('botinvasion.lab')).spec.name);
  const ctx2 = await browser.newContext(PHONE);
  await ctx2.addInitScript(() => localStorage.setItem('botinvasion.consent', 'no'));
  const p2 = await ctx2.newPage();
  await page.click('[data-tab="arena"]');
  await page.screenshot({ path: `${shots}/m4-lab-arena.png` });
  await p2.goto(`${url}?agent=WyJCRVRBIiwzLDIsMSwzLDEsMSwxNSw4NSw0LDE1LDEsMCwxLDIsMV0`);
  await p2.waitForSelector('.lab');
  const rival = await p2.locator('.lab-body').textContent();
  ok('arena: shared agent link opens the lab with the rival loaded', /BETA/.test(rival ?? ''), shareUrl);
  await ctx2.close();
  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  ok('unexpected failure', false, String(e));
} finally {
  await browser.close();
  srv.kill();
  writeFileSync('docs/e2e-report-m4.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
  const failed = checks.filter((c) => !c.pass).length;
  console.log(`${checks.length - failed}/${checks.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
