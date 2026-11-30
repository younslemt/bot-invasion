// Renders the original BOT INVASION app icons (SVG → PNG) with headless Chromium.
// Usage: node scripts/icons.mjs   (writes src/static/*.png; committed, so builds don't need a browser)
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>
  <radialGradient id="bg" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#13234a"/><stop offset="1" stop-color="#05070e"/></radialGradient>
  <linearGradient id="head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ff3ff"/><stop offset="1" stop-color="#1bb8d6"/></linearGradient>
</defs>
<rect width="512" height="512" fill="url(#bg)"/>
<g transform="translate(256 262) scale(${pad}) translate(-256 -262)">
  <g stroke="#ff4fd8" stroke-width="10" stroke-linecap="round" opacity="0.9">
    <line x1="256" y1="262" x2="92" y2="150"/><line x1="256" y1="262" x2="420" y2="150"/>
    <line x1="256" y1="262" x2="96" y2="400"/><line x1="256" y1="262" x2="416" y2="400"/>
  </g>
  <g fill="#ff4fd8"><circle cx="92" cy="150" r="26"/><circle cx="420" cy="150" r="26"/><circle cx="96" cy="400" r="22"/><circle cx="416" cy="400" r="22"/></g>
  <g fill="#0a4b63"><circle cx="92" cy="150" r="10"/><circle cx="420" cy="150" r="10"/><circle cx="96" cy="400" r="8"/><circle cx="416" cy="400" r="8"/></g>
  <line x1="256" y1="132" x2="256" y2="92" stroke="#7ff3ff" stroke-width="14" stroke-linecap="round"/>
  <circle cx="256" cy="84" r="18" fill="#ffb23e"/>
  <rect x="146" y="132" width="220" height="190" rx="52" fill="url(#head)" stroke="#063447" stroke-width="10"/>
  <rect x="176" y="178" width="160" height="78" rx="34" fill="#061322"/>
  <circle cx="218" cy="217" r="20" fill="#8cff5a"/><circle cx="294" cy="217" r="20" fill="#8cff5a"/>
  <rect x="210" y="282" width="92" height="14" rx="7" fill="#063447"/>
</g>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const shots = [
  ['icon-512.png', 512, 0.92],
  ['icon-192.png', 192, 0.92],
  ['icon-maskable-512.png', 512, 0.72],
  ['apple-touch-icon.png', 180, 0.86],
  ['favicon.png', 64, 1],
];
for (const [name, size, pad] of shots) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:#05070e">${svg(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await writeFile(`src/static/${name}`, await page.screenshot({ type: 'png', omitBackground: false }));
  console.log(name, size);
}
await browser.close();
