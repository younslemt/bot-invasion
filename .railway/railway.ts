/**
 * Railway Infrastructure as Code for the BOT INVASION public beta.
 * Preview: `railway config plan` · Apply (after review): `railway config apply`.
 * Not applied automatically. Requires an active Railway plan.
 *
 * One service only (game rooms live in memory → exactly 1 replica), built from the repository
 * Dockerfile (detected automatically), health-checked on /health, EU region, small volume for
 * the opt-in analytics file. METRICS_KEY is a secret: set it in the dashboard (preserved here).
 */
import { defineRailway, github, preserve, project, service, volume } from 'railway/iac';

// ⚠ Replace with your own GitHub "owner/bot-invasion" before running `railway config plan`.
const GITHUB_REPO = 'CHANGE-ME/bot-invasion';
// EU West Metal (Amsterdam) — identifier from docs.railway.com/reference/regions.
const REGION = 'europe-west4-drams3a';

export default defineRailway(() => {
  const data = volume('bot-invasion-data', { region: REGION, sizeMB: 1024 });
  const game = service('bot-invasion', {
    source: github(GITHUB_REPO, { branch: 'main' }),
    healthcheck: '/health',
    healthcheckTimeout: 60,
    replicas: { [REGION]: 1 },
    volumeMounts: { '/data': data },
    env: {
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      TRUST_PROXY: '1',
      // Volumes mount root-owned: the image starts as root, prepares /data, then drops to "node" (RUN_AS).
      ANALYTICS_FILE: '/data/analytics.jsonl',
      ANALYTICS_RETENTION_DAYS: '90',
      MAX_CONNECTIONS: '60',
      MAX_PER_IP: '6',
      MAX_ROOMS: '8',
      ROOM_CREATE_PER_MIN: '6',
      METRICS_KEY: preserve(),
    },
  });
  return project('bot-invasion', { resources: [game, data] });
});
