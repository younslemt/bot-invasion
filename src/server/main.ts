/** Entry point: `node dist/server.cjs`. Configuration comes from the environment (see src/server/config.ts). */
import { dirname, join } from 'node:path';
import { loadConfig } from './config.ts';
import { dropPrivileges } from './privileges.ts';
import { startServer } from './server.ts';

const log = (s: string): void => console.log(`[${new Date().toISOString()}] ${s}`);
const here = typeof __dirname !== 'undefined' ? __dirname : dirname(process.argv[1] ?? '.');
const clientHtml = process.env.CLIENT_HTML ?? join(here, 'index.html');

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  console.error(`Invalid configuration: ${(e as Error).message}`);
  process.exit(1);
}

// Root only to prepare the (root-owned) data volume, then run unprivileged — no RAILWAY_RUN_UID needed.
const runAs = process.env.RUN_AS?.trim();
if (runAs) {
  try {
    const dirs = cfg.analyticsFile ? [dirname(cfg.analyticsFile)] : [];
    const r = dropPrivileges(runAs, dirs, cfg.analyticsFile ? [cfg.analyticsFile] : []);
    log(r.dropped ? `running as "${runAs}" (uid ${r.uid}); data directory prepared` : `already unprivileged (uid ${r.uid})`);
  } catch (e) {
    console.error(`Refusing to start: cannot drop privileges to "${runAs}": ${(e as Error).message}`);
    process.exit(1);
  }
}

const env = (k: string): number | undefined => (process.env[k] ? Number(process.env[k]) : undefined);
const room = Object.fromEntries(
  Object.entries({ durationSec: env('MATCH_SECONDS'), quickWaitMs: env('QUICK_WAIT_MS'), capacity: env('ROOM_CAPACITY'), linger: env('ROOM_LINGER_SEC') !== undefined ? env('ROOM_LINGER_SEC')! * 1000 : undefined }).filter(([, v]) => v !== undefined && Number.isFinite(v)),
);

if (!cfg.metricsKey) log('METRICS_KEY not set: /metrics and /admin are disabled (404).');

void startServer({
  port: cfg.port,
  host: cfg.host,
  clientHtml,
  staticDir: dirname(clientHtml),
  room,
  trustProxy: cfg.trustProxy,
  allowedOrigins: cfg.allowedOrigins,
  metricsKey: cfg.metricsKey,
  maxConnections: cfg.maxConnections,
  maxPerIp: cfg.maxPerIp,
  maxRooms: cfg.maxRooms,
  roomCreatePerMin: cfg.roomCreatePerMin,
  lobbyMaxMs: cfg.lobbyMaxMs,
  analyticsFile: cfg.analyticsFile,
  analyticsRetentionDays: cfg.analyticsRetentionDays,
  analyticsMaxBytes: cfg.analyticsMaxBytes,
  beaconPerMin: cfg.beaconPerMin,
  release: cfg.release,
  log,
}).then((srv) => {
  log(`limits: ${cfg.maxConnections} connections, ${cfg.maxPerIp}/IP, ${cfg.maxRooms} rooms, release ${cfg.release}`);
  let stopping = false;
  const stop = (sig: string): void => {
    if (stopping) return;
    stopping = true;
    log(`${sig}: notifying players and shutting down`);
    void srv.shutdown().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
});

// Unknown state after an uncaught error: log it and exit so the platform restarts a clean process.
process.on('uncaughtException', (e) => {
  console.error(`[${new Date().toISOString()}] uncaught exception: ${e.stack ?? e}`);
  process.exit(1);
});
process.on('unhandledRejection', (e) => {
  console.error(`[${new Date().toISOString()}] unhandled rejection: ${String(e)}`);
});
