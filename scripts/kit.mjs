// Submission kit generator (CrazyGames, itch.io, licensing buyers).
// Covers: 1920x1080, 800x1200, 800x800 (title only, no border, no "play" text).
// Preview videos: 16-18 s, no sound, landscape 1920x1080 + portrait 1080x1620,
// first frame = the cover. Real gameplay captured from the portal build (the
// player's commander is driven by the game AI, `autoplay=1`).
// Usage: npm run build:portal && node scripts/kit.mjs   → kit/
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const out = join(root, 'kit');
const tmp = join(out, '.tmp');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = pathToFileURL(join(root, 'dist-portal/crazygames/index.html')).href + '?skipintro=1&debug=1&seed=7&scenario=showcase&lang=en';
const game = base + '&autoplay=1';
const CLEAN = '.hud,.fps,.touch-layer,.sticks,.stick,.coach,.toast,.feed{display:none!important}';
const browser = await chromium.launch();

async function startGame(page) {
  await page.addStyleTag({ content: CLEAN });
  // autoplay=1 skips the menu; click PLAY only if it is there.
  await sleep(400);
  if (await page.locator('.play-btn').count()) await page.click('.play-btn');
  for (let i = 0; i < 150; i++) {
    const b = await page.evaluate(() => window.__BOT);
    if (b && b.phase === 'playing') break;
    await sleep(100);
  }
  await page.addStyleTag({ content: CLEAN });
}

// 1. Background frames for the covers.
{
  // 960x540 at 2x = a sharp 1920x1080 frame (software rendering stays fluid at this size).
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => localStorage.setItem('botinvasion.settings.v2', JSON.stringify({ onboardStep: 7, lang: 'en' })));
  const page = await ctx.newPage();
  await page.goto(base);
  await startGame(page);
  await sleep(4600);
  await page.screenshot({ path: join(tmp, 'bg.png') });
  await ctx.close();
}

// 2. Covers: the gameplay frame, a dark vignette and the title.
const bg = 'data:image/png;base64,' + readFileSync(join(tmp, 'bg.png')).toString('base64');
const coverHtml = (w, h) => `<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#050812">
<div style="position:absolute;inset:0;background:url(${bg}) 50% 62%/cover;filter:saturate(1.25) contrast(1.08)"></div>
<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 40%,rgba(5,8,18,0) 35%,rgba(5,8,18,.75) 100%),linear-gradient(180deg,rgba(5,8,18,0) 45%,rgba(5,8,18,.7) 100%)"></div>
<div style="position:absolute;left:0;right:0;bottom:${h > w ? 7 : 6}%;text-align:center;font:900 ${Math.round(Math.min(w * 0.16, h * 0.17))}px/0.9 Impact,'Arial Black',system-ui,sans-serif;letter-spacing:.02em">
<div style="color:#fff;text-shadow:0 0 ${Math.round(w * 0.02)}px rgba(53,232,255,.95),0 ${Math.max(3, Math.round(w * 0.004))}px 0 #0a1a3a">BOT</div>
<div style="color:#FFC93C;text-shadow:0 0 ${Math.round(w * 0.02)}px rgba(255,140,60,.9),0 ${Math.max(3, Math.round(w * 0.004))}px 0 #4a1a00">INVASION</div></div>
</body></html>`;
const sizes = [['cover-landscape-1920x1080.png', 1920, 1080], ['cover-portrait-800x1200.png', 800, 1200], ['cover-square-800x800.png', 800, 800]];
{
  for (const [name, w, h] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await page.setContent(coverHtml(w, h));
    await sleep(200);
    await page.screenshot({ path: join(out, name) });
    await ctx.close();
  }
}

// 3. Gameplay recording (no cursor, no sound), 1920x1080.
{
  // Recorded at 1280x720 (fluid without a GPU), upscaled to 1080p when encoding.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
  await ctx.addInitScript(() => localStorage.setItem('botinvasion.settings.v2', JSON.stringify({ onboardStep: 7, lang: 'en' })));
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(game);
  await startGame(page);
  const startedAt = (Date.now() - t0) / 1000;
  await sleep(21500);
  await ctx.close();
  writeFileSync(join(tmp, 'start.txt'), String(startedAt));
}
await browser.close();

// 4. Encode: 1 s cover still, then 16 s of play. H.264, no audio.
const webm = readdirSync(tmp).find((f) => f.endsWith('.webm'));
const start = Number(readFileSync(join(tmp, 'start.txt'), 'utf8')) + 3.2; // after the 3-2-1 countdown
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-r', '30', '-an'];
ff(['-loop', '1', '-t', '1', '-i', join(out, 'cover-landscape-1920x1080.png'), '-ss', String(start), '-t', '16', '-i', join(tmp, webm),
  '-filter_complex', '[0:v]scale=1920:1080,setsar=1,fps=30[a];[1:v]scale=1920:1080:flags=lanczos,setsar=1,fps=30[b];[a][b]concat=n=2:v=1:a=0[v]', '-map', '[v]', ...enc, join(out, 'preview-landscape-1920x1080.mp4')]);
ff(['-loop', '1', '-t', '1', '-i', join(out, 'cover-portrait-800x1200.png'), '-ss', String(start), '-t', '16', '-i', join(tmp, webm),
  '-filter_complex', '[0:v]scale=1080:1620,setsar=1,fps=30[a];[1:v]crop=480:720:400:0,scale=1080:1620:flags=lanczos,setsar=1,fps=30[b];[a][b]concat=n=2:v=1:a=0[v]', '-map', '[v]', ...enc, join(out, 'preview-portrait-1080x1620.mp4')]);
// A few stills for store pages.
for (const [i, t] of [[1, 3], [2, 8], [3, 13]]) ff(['-ss', String(start + t), '-i', join(tmp, webm), '-frames:v', '1', '-vf', 'scale=1920:1080:flags=lanczos', join(out, `screenshot-${i}.png`)]);
copyFileSync(join(root, 'dist-portal/crazygames/index.html'), join(tmp, 'index.html'));
rmSync(tmp, { recursive: true, force: true });
console.log('kit ready:', readdirSync(out).join(', '));
