// Build: bundle the client with esbuild and inline JS + CSS into a single
// self-contained dist/index.html (easy to host, share, or wrap with Capacitor).
// Usage: node scripts/build.mjs [--serve] [--port=5173]
import { build, context } from 'esbuild';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const serve = process.argv.includes('--serve');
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
};

async function assemble(js) {
  const [html, css] = await Promise.all([
    readFile(join(root, 'src/client/index.html'), 'utf8'),
    readFile(join(root, 'src/client/styles.css'), 'utf8'),
  ]);
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  const out = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => safeJs);
  await mkdir(join(root, 'dist'), { recursive: true });
  await writeFile(join(root, 'dist/index.html'), out);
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
