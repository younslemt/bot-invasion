// Build: bundle the client with esbuild and inline JS + CSS into a single
// self-contained dist/index.html (easy to host, share, or wrap with Capacitor).
// Usage: node scripts/build.mjs [--serve] [--port=5173]
import { build, context } from 'esbuild';
import { createServer } from 'node:http';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const serve = process.argv.includes('--serve');
const portal = (process.argv.find((a) => a.startsWith('--portal=')) ?? '--portal=').split('=')[1];
if (portal && !['crazygames', 'itch'].includes(portal)) throw new Error(`unknown portal ${portal}`);
const port = Number((process.argv.find((a) => a.startsWith('--port=')) ?? '--port=5173').split('=')[1]);

const options = {
  entryPoints: [join(root, 'src/client/main.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: !serve,
  sourcemap: false,
  write: false,
  legalComments: 'none',
  // Optional default game server for builds not served by it (Capacitor apps): BOT_SERVER_URL=https://jeu.example.com
  define: { __SERVER_URL__: JSON.stringify(process.env.BOT_SERVER_URL ?? ''), __PORTAL__: JSON.stringify(portal) },
};

const STATIC = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png', 'privacy.html', 'terms.html'];

async function assemble(js) {
  const [html, css] = await Promise.all([
    readFile(join(root, 'src/client/index.html'), 'utf8'),
    readFile(join(root, 'src/client/styles.css'), 'utf8'),
  ]);
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  let out = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => safeJs);
  if (portal) {
    // Portal build: one self-contained page, no PWA files, no links to our own server.
    out = out.replace(/<link rel="manifest"[^>]*>\s*/g, '').replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>\s*/g, '');
    const dir = join(root, 'dist-portal', portal);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), out);
    return out.length;
  }
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, 'dist/index.html'), out);
  // PWA + legal pages served by the game server next to index.html. The service worker cache is keyed by the build hash.
  const build = createHash('sha256').update(out).digest('hex').slice(0, 12);
  for (const f of STATIC) await copyFile(join(root, 'src/static', f), join(root, 'dist', f));
  const sw = await readFile(join(root, 'src/static/sw.js'), 'utf8');
  await writeFile(join(root, 'dist/sw.js'), sw.replace('__BUILD__', build));
  return out.length;
}

async function buildServer() {
  // Authoritative game server bundled into one CommonJS file (ws included): `node dist/server.cjs`.
  await build({
    entryPoints: [join(root, 'src/server/main.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: join(root, 'dist/server.cjs'),
    external: ['bufferutil', 'utf-8-validate'],
    legalComments: 'none',
    logLevel: 'error',
  });
  const { stat } = await import('node:fs/promises');
  return (await stat(join(root, 'dist/server.cjs'))).size;
}

if (!serve) {
  const t0 = Date.now();
  const res = await build(options);
  const size = await assemble(res.outputFiles[0].text);
  if (portal) {
    console.log(`dist-portal/${portal}/index.html  ${(size / 1024).toFixed(1)} KiB  (${Date.now() - t0} ms)`);
    process.exit(0);
  }
  const ssize = await buildServer();
  console.log(`dist/index.html  ${(size / 1024).toFixed(1)} KiB · dist/server.cjs ${(ssize / 1024).toFixed(1)} KiB  (${Date.now() - t0} ms)`);
} else {
  const ctx = await context({
    ...options,
    plugins: [
      {
        name: 'inline',
        setup(b) {
          b.onEnd(async (r) => {
            if (r.errors.length) return;
            const size = await assemble(r.outputFiles[0].text);
            console.log(`rebuilt dist/index.html ${(size / 1024).toFixed(1)} KiB`);
          });
        },
      },
    ],
  });
  await ctx.watch();
  createServer(async (req, res) => {
    try {
      const body = await readFile(join(root, 'dist/index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(503);
      res.end('building…');
    }
  }).listen(port, '0.0.0.0', () => console.log(`BOT INVASION dev server: http://localhost:${port}/  (same Wi-Fi: http://<your-ip>:${port}/)`));
}
