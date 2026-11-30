/** Entry point: `node dist/server.cjs` (PORT, HOST and CLIENT_HTML from the environment). */
import { dirname, join } from 'node:path';
import { startServer } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const clientHtml = process.env.CLIENT_HTML ?? join(typeof __dirname !== 'undefined' ? __dirname : dirname(process.argv[1] ?? '.'), 'index.html');

const env = (k: string): number | undefined => (process.env[k] ? Number(process.env[k]) : undefined);
const room = Object.fromEntries(
  Object.entries({ durationSec: env('MATCH_SECONDS'), quickWaitMs: env('QUICK_WAIT_MS'), capacity: env('ROOM_CAPACITY') }).filter(([, v]) => v !== undefined && Number.isFinite(v)),
);

void startServer({ port, host, clientHtml, room, trustProxy: process.env.TRUST_PROXY === '1' }).then((srv) => {
  const stop = (): void => {
    void srv.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
});
