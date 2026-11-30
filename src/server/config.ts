/**
 * Production configuration from environment variables, with conservative
 * defaults for an inexpensive public beta (one small instance). Every limit
 * is configurable; see .env.example and DEPLOYMENT.md.
 */

export interface ServerConfig {
  port: number;
  host: string;
  /** Behind a trusted proxy (Railway, Caddy…): read the client IP from X-Real-IP / X-Forwarded-For. */
  trustProxy: boolean;
  /** Extra allowed WebSocket origins (the page's own origin is always allowed). */
  allowedOrigins: string[];
  /** Protects /metrics and /admin. Unset → those endpoints answer 404. */
  metricsKey: string | null;
  maxConnections: number;
  maxPerIp: number;
  maxRooms: number;
  /** Rooms one IP may create per minute (private rooms + rematches). */
  roomCreatePerMin: number;
  /** A private lobby that never starts is closed after this long. */
  lobbyMaxMs: number;
  analyticsFile: string | null;
  /** Raw analytics events older than this are deleted. */
  analyticsRetentionDays: number;
  /** Stop appending raw analytics events beyond this file size. */
  analyticsMaxBytes: number;
  /** Analytics beacons accepted per IP per minute. */
  beaconPerMin: number;
  /** Shown in /health and logs. */
  release: string;
}

function int(env: NodeJS.ProcessEnv, k: string, d: number, min: number, max: number): number {
  const raw = env[k];
  if (raw === undefined || raw === '') return d;
  const v = Number(raw);
  if (!Number.isFinite(v)) throw new Error(`${k} must be a number`);
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const key = env.METRICS_KEY?.trim() || null;
  if (key && key.length < 16) throw new Error('METRICS_KEY must be at least 16 characters');
  return {
    port: int(env, 'PORT', 8080, 1, 65535),
    host: env.HOST?.trim() || '0.0.0.0',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true' || !!env.RAILWAY_ENVIRONMENT,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
    metricsKey: key,
    maxConnections: int(env, 'MAX_CONNECTIONS', 100, 1, 100_000),
    maxPerIp: int(env, 'MAX_PER_IP', 6, 1, 1000),
    maxRooms: int(env, 'MAX_ROOMS', 12, 1, 10_000),
    roomCreatePerMin: int(env, 'ROOM_CREATE_PER_MIN', 6, 1, 1000),
    lobbyMaxMs: int(env, 'LOBBY_MAX_MIN', 15, 1, 24 * 60) * 60_000,
    analyticsFile: env.ANALYTICS_FILE?.trim() || null,
    analyticsRetentionDays: int(env, 'ANALYTICS_RETENTION_DAYS', 90, 1, 3650),
    analyticsMaxBytes: int(env, 'ANALYTICS_MAX_MB', 200, 1, 100_000) * 1024 * 1024,
    beaconPerMin: int(env, 'BEACON_PER_MIN', 30, 1, 10_000),
    release: env.RELEASE?.trim() || env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
  };
}
