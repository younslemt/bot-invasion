// Reproducible multiplayer load test against the real production bundle (dist/server.cjs).
//
// For each scenario it starts a FRESH server process, connects N simulated human
// clients (WebSocket, same protocol as the browser), groups them into private rooms
// of up to 5 players, plays a full match with 30 Hz inputs (move, aim, fire, hack),
// and measures: server CPU and memory (from /proc), game-loop timing (protected
// /admin.json), snapshot cadence and jitter, ping RTT, unexpected disconnections,
// match completion and room cleanup.
//
// Usage: npm run build && node scripts/loadtest.mjs [--players=2,8,20,50,100] [--duration=60] [--out=docs/loadtest-report.md]
// Note: clients and server share the same machine; results are LOCAL benchmarks, not production figures.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import WebSocket from 'ws';

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1];
const scenarios = arg('players', '2,8,20,50,100').split(',').map(Number);
const duration = Number(arg('duration', '60'));
const out = arg('out', 'docs/loadtest-report.md');
// Humans per room (rooms always have 5 seats; empty seats are filled by server-side AIs, the costlier case).
const humansPerRoom = Number(arg('humans', '5'));
const KEY = 'loadtest-key-0123456789abcdef';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((a.length * p) / 100))] : 0);
const TICK = 100; // Linux USER_HZ (clock ticks per second in /proc stat)

function procStat(pid) {
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  const ticks = Number(f[11]) + Number(f[12]);
  const rss = Number(readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024;
  return { cpuSec: ticks / TICK, rssMb: rss };
}

async function runScenario(n, port) {
  const srv = spawn('node', ['dist/server.cjs'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', METRICS_KEY: KEY, MAX_CONNECTIONS: '2000', MAX_PER_IP: '2000', MAX_ROOMS: '1000', ROOM_CREATE_PER_MIN: '1000', MATCH_SECONDS: String(duration), ROOM_LINGER_SEC: '3', RELEASE: 'loadtest' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await sleep(700);
  const base = `http://127.0.0.1:${port}`;
  const roomSize = Math.min(humansPerRoom, n);
  const clients = [];
  let unexpectedCloses = 0;
  const rtts = [];
  const gaps = [];
  const ticksPerSec = [];

  function makeClient(i) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const c = { i, ws, code: null, started: false, ended: false, seq: 0, lastSnapAt: 0, firstTick: null, firstAt: 0, lastTick: 0, lastAt: 0, inputTimer: null, pingTimer: null, finished: false };
      ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, name: `LOAD${i}` })));
      ws.on('message', (d) => {
        const s = d.toString();
        if (s.startsWith('{"t":"s"')) {
          const now = performance.now();
          if (c.lastSnapAt) gaps.push(now - c.lastSnapAt);
          c.lastSnapAt = now;
          const k = Number(s.slice(s.indexOf('"k":') + 4, s.indexOf(',', s.indexOf('"k":'))));
          if (Number.isFinite(k)) {
            if (c.firstTick === null) {
              c.firstTick = k;
              c.firstAt = now;
            }
            c.lastTick = k;
            c.lastAt = now;
          }
          return;
        }
        const m = JSON.parse(s);
        if (m.t === 'welcome') resolve(c);
        else if (m.t === 'lobby') c.code = m.code;
        else if (m.t === 'start') c.started = true;
        else if (m.t === 'end') c.ended = true;
        else if (m.t === 'pong') rtts.push(performance.now() - m.c);
      });
      ws.on('close', () => {
        if (!c.finished) unexpectedCloses++;
      });
      ws.on('error', reject);
      clients.push(c);
    });
  }

  for (let i = 0; i < n; i++) await makeClient(i);
  // Form private rooms: first client of each group creates, the others join with the code.
  const groups = [];
  for (let i = 0; i < n; i += roomSize) groups.push(clients.slice(i, i + roomSize));
  for (const g of groups) {
    g[0].ws.send(JSON.stringify({ t: 'create', cap: Math.max(roomSize, humansPerRoom < 5 ? 5 : roomSize) }));
    while (!g[0].code) await sleep(10);
    for (const c of g.slice(1)) c.ws.send(JSON.stringify({ t: 'join', code: g[0].code }));
  }
  await sleep(300);
  for (const g of groups) g[0].ws.send(JSON.stringify({ t: 'start' }));
  const t0 = Date.now();
  while (clients.some((c) => !c.started) && Date.now() - t0 < 15000) await sleep(50);
  const startedOk = clients.filter((c) => c.started).length;

  // Play: 30 Hz inputs, ping every 2 s.
  for (const c of clients) {
    let a = Math.random() * 6.28;
    c.inputTimer = setInterval(() => {
      if (c.ws.readyState !== 1) return;
      a += (Math.random() - 0.5) * 0.4;
      const b = (Math.random() < 0.7 ? 1 : 0) | (Math.random() < 0.03 ? 2 : 0) | (Math.random() < 0.005 ? 8 : 0);
      c.ws.send(JSON.stringify({ t: 'i', s: ++c.seq, mx: +Math.cos(a).toFixed(2), my: +Math.sin(a).toFixed(2), ax: +Math.cos(a + 1).toFixed(2), ay: +Math.sin(a + 1).toFixed(2), b }));
    }, 33);
    c.pingTimer = setInterval(() => c.ws.readyState === 1 && c.ws.send(JSON.stringify({ t: 'ping', c: performance.now() })), 2000);
  }

  const samples = [];
  const genStart = process.cpuUsage();
  let prev = procStat(srv.pid);
  let prevAt = Date.now();
  const deadline = Date.now() + (duration + 15) * 1000;
  while (clients.some((c) => !c.ended) && Date.now() < deadline) {
    await sleep(1000);
    const cur = procStat(srv.pid);
    const now = Date.now();
    samples.push({ cpu: ((cur.cpuSec - prev.cpuSec) / ((now - prevAt) / 1000)) * 100, rss: cur.rssMb });
    prev = cur;
    prevAt = now;
  }
  const gen = process.cpuUsage(genStart);
  const ended = clients.filter((c) => c.ended).length;
  for (const c of clients) {
    clearInterval(c.inputTimer);
    clearInterval(c.pingTimer);
    if (c.firstTick !== null && c.lastAt > c.firstAt) ticksPerSec.push((c.lastTick - c.firstTick) / ((c.lastAt - c.firstAt) / 1000));
  }
  const admin = await (await fetch(`${base}/admin.json`, { headers: { authorization: `Bearer ${KEY}` } })).json();
  for (const c of clients) {
    c.finished = true;
    c.ws.close();
  }
  // Room cleanup: rooms linger after the end (60 s in production, 3 s here) and must then disappear.
  await sleep(5000);
  const roomsAfterClose = (await (await fetch(`${base}/admin.json`, { headers: { authorization: `Bearer ${KEY}` } })).json()).server.rooms;
  srv.kill('SIGTERM');
  await sleep(500);
  const playing = samples.slice(2, -1);
  return {
    players: n,
    rooms: groups.length,
    startedOk,
    ended,
    unexpectedCloses,
    cpuAvg: playing.reduce((s, x) => s + x.cpu, 0) / Math.max(1, playing.length),
    cpuMax: Math.max(0, ...playing.map((x) => x.cpu)),
    rssMax: Math.max(0, ...samples.map((x) => x.rss)),
    loopAvgMs: admin.server.loopAvgMs,
    loopMaxMs: admin.server.loopMaxMs,
    lagMaxMs: admin.server.lagMaxMs,
    serverErrors: admin.server.serverErrors,
    ticksPerSec: ticksPerSec.reduce((s, x) => s + x, 0) / Math.max(1, ticksPerSec.length),
    snapGapP50: pct(gaps, 50),
    snapGapP95: pct(gaps, 95),
    snapGapP99: pct(gaps, 99),
    rttP50: pct(rtts, 50),
    rttP95: pct(rtts, 95),
    rttMax: Math.max(0, ...rtts),
    roomsAfterClose,
    loadGenCpuSec: (gen.user + gen.system) / 1e6,
  };
}

const results = [];
let port = 8400;
for (const n of scenarios) {
  process.stdout.write(`scenario ${n} players… `);
  const r = await runScenario(n, port++);
  results.push(r);
  console.log(`CPU avg ${r.cpuAvg.toFixed(1)}% max ${r.cpuMax.toFixed(0)}% · RSS ${r.rssMax.toFixed(0)} MB · ticks/s ${r.ticksPerSec.toFixed(1)} · snapshot p95 ${r.snapGapP95.toFixed(0)} ms · RTT p95 ${r.rttP95.toFixed(1)} ms · ended ${r.ended}/${n} · drops ${r.unexpectedCloses} · errors ${r.serverErrors}`);
}

const f = (v, d = 1) => (typeof v === 'number' ? v.toFixed(d) : String(v));
const md = `# Test de charge multijoueur — résultats LOCAUX

Généré par \`node scripts/loadtest.mjs\` le ${new Date().toISOString()} · matchs de ${duration} s · ${humansPerRoom} humain(s) par salle de 5 places (places vides = IA serveur) · entrées à 30 Hz par client.

Machine : ${cpus().length} vCPU (${cpus()[0]?.model ?? '?'}), Node ${process.version}. **Les clients simulés tournent sur la même machine que le serveur** : ils consomment eux-mêmes du CPU (colonne « CPU générateur »), donc ces chiffres ne sont **pas** des mesures de production.

| Joueurs | Salles | Démarrés | Matchs finis | Déconnexions imprévues | CPU serveur moy / max | RAM max | Boucle moy / max | Retard timer max | Ticks/s vus | Intervalle snapshots p50 / p95 / p99 | RTT p50 / p95 / max | Erreurs | Salles restantes après fermeture | CPU générateur |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${results.map((r) => `| ${r.players} | ${r.rooms} | ${r.startedOk}/${r.players} | ${r.ended}/${r.players} | ${r.unexpectedCloses} | ${f(r.cpuAvg)} % / ${f(r.cpuMax, 0)} % | ${f(r.rssMax, 0)} Mo | ${f(r.loopAvgMs, 2)} / ${f(r.loopMaxMs, 1)} ms | ${f(r.lagMaxMs, 0)} ms | ${f(r.ticksPerSec)} | ${f(r.snapGapP50, 0)} / ${f(r.snapGapP95, 0)} / ${f(r.snapGapP99, 0)} ms | ${f(r.rttP50, 1)} / ${f(r.rttP95, 1)} / ${f(r.rttMax, 0)} ms | ${r.serverErrors} | ${r.roomsAfterClose} | ${f(r.loadGenCpuSec, 0)} s |`).join('\n')}

Lecture : 30 ticks/s et des snapshots toutes les ~67 ms = simulation stable. CPU en % d'un cœur (Node.js exécute la simulation sur un seul cœur : 100 % = plafond). « Salles restantes » : vérifié 5 s après la fin (durée de maintien réduite à 3 s pour le test ; 60 s en production pour la revanche et le replay).
`;
writeFileSync(out, md);
writeFileSync(out.replace(/\.md$/, '.json'), JSON.stringify({ date: new Date().toISOString(), duration, machine: { cpus: cpus().length, model: cpus()[0]?.model, node: process.version }, results }, null, 2));
console.log(`report → ${out}`);
