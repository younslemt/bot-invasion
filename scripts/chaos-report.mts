/**
 * v0.4.3 chaos balancing + performance report. Full 3-minute matches, 5 AI
 * commanders (all personalities), every difficulty, N seeds — with the chaos
 * elements ON, and the same seeds with portals + pickups OFF for comparison.
 * These are SIMULATIONS (AI vs AI), not human playtests.
 *
 *   npx tsx scripts/chaos-report.mts [--seeds=6] [--out=docs/CHAOS_REPORT_v0.4.3.md]
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { DIFFICULTIES } from '../src/ai/difficulty.ts';
import { AI_ROSTER } from '../src/shared/roster.ts';
import { CONFIG } from '../src/shared/config.ts';
import type { Difficulty } from '../src/shared/types.ts';
import { World } from '../src/sim/world.ts';

const arg = (k: string, d: string): string => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1]!;
const SEEDS = Array.from({ length: Number(arg('seeds', '6')) }, (_, i) => 2003 + i * 6151);
const OUT = arg('out', 'docs/CHAOS_REPORT_v0.4.3.md');
const T = CONFIG.tickRate;

interface Run {
  diff: Difficulty;
  chaos: boolean;
  completed: boolean;
  violations: number;
  spawns: number;
  firstPickupSec: number;
  gaps: number[];
  rarity: number[];
  collected: number;
  expired: number;
  perPlayer: number[];
  finalArmy: number[];
  teleports: number;
  emps: number;
  empStunned: number;
  majorEvents: number;
  finalGoldenAt: number; // seconds left when the final objective was announced
  finalGoldenWinner: number;
  winner: number;
  leaderTook: number; // pickups taken by the player who was leading at that moment
  trailingTook: number; // by the bottom half
  msPerTick: number[];
}

function play(diff: Difficulty, seed: number, chaos: boolean): Run {
  const w = new World({
    seed,
    difficulty: diff,
    players: AI_ROSTER.slice(0, 5).map((r) => ({ name: r.name, isAI: true, personality: r.personality })),
    disablePortals: !chaos,
    disablePickups: !chaos,
  });
  const r: Run = { diff, chaos, completed: false, violations: 0, spawns: 0, firstPickupSec: -1, gaps: [], rarity: [0, 0, 0, 0], collected: 0, expired: 0, perPlayer: w.players.map(() => 0), finalArmy: [], teleports: 0, emps: 0, empStunned: 0, majorEvents: 0, finalGoldenAt: -1, finalGoldenWinner: -1, winner: -1, leaderTook: 0, trailingTook: 0, msPerTick: [] };
  let lastSpawn = -1;
  let finalEvent = -1;
  const maxTicks = (CONFIG.match.durationSec + 30) * T;
  for (let i = 0; i < maxTicks && w.phase !== 'ended'; i++) {
    const t0 = performance.now();
    w.step();
    r.msPerTick.push(performance.now() - t0);
    for (const e of w.events) {
      if (e.t === 'pickupSpawn') {
        r.spawns++;
        if (r.firstPickupSec < 0) r.firstPickupSec = w.playSec;
        if (lastSpawn >= 0 && e.kind !== 'capsule') r.gaps.push(w.playSec - lastSpawn);
        if (e.kind !== 'capsule') lastSpawn = w.playSec;
        if (e.kind === 'crate') r.rarity[e.rarity]!++;
      } else if (e.t === 'pickup') {
        r.collected++;
        r.perPlayer[e.player]!++;
        const order = [...w.players].sort((a, b) => w.score(b) - w.score(a)).map((p) => p.id);
        if (order[0] === e.player) r.leaderTook++;
        if (order.indexOf(e.player) >= 3) r.trailingTook++;
      } else if (e.t === 'teleport') r.teleports++;
      else if (e.t === 'emp') {
        r.emps++;
        r.empStunned += e.n;
      } else if (e.t === 'eventStart') {
        r.majorEvents++;
        if (e.type === 'goldenRobot' && w.timeLeftSec < CONFIG.chaos.finalObjectiveLeftSec + 5) finalEvent = e.event;
      } else if (e.t === 'eventAnnounce' && e.type === 'goldenRobot' && w.timeLeftSec <= CONFIG.chaos.finalObjectiveLeftSec + CONFIG.events.announceSec + 1) r.finalGoldenAt = w.timeLeftSec;
      else if (e.t === 'eventWon' && e.event === finalEvent) r.finalGoldenWinner = e.player;
    }
    if (w.tick % 300 === 0) r.violations += w.checkInvariants().length;
  }
  r.completed = w.phase === 'ended';
  r.finalArmy = w.players.map((p) => w.score(p));
  r.winner = r.finalArmy.indexOf(Math.max(...r.finalArmy));
  return r;
}

const pct = (a: number[], q: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};
const avg = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const f1 = (x: number): string => x.toFixed(1);

const runs: Run[] = [];
const t0 = Date.now();
for (const diff of DIFFICULTIES) for (const seed of SEEDS) for (const chaos of [true, false]) runs.push(play(diff, seed, chaos));
const wall = (Date.now() - t0) / 1000;

const on = runs.filter((r) => r.chaos);
const off = runs.filter((r) => !r.chaos);
const rar = [0, 1, 2, 3].map((i) => on.reduce((s, r) => s + r.rarity[i]!, 0));
const rarTot = rar.reduce((a, b) => a + b, 0);
// Luck: does the player who collected the most pickups win more often than chance (1/5)?
const topCollectorWins = on.filter((r) => {
  const m = Math.max(...r.perPlayer);
  return m > 0 && r.perPlayer.filter((x) => x === m).length === 1 && r.perPlayer.indexOf(m) === r.winner;
}).length;
const decided = on.filter((r) => {
  const m = Math.max(...r.perPlayer);
  return m > 0 && r.perPlayer.filter((x) => x === m).length === 1;
}).length;
// Pickups share vs final army share (Pearson over all player-match rows).
const xs: number[] = [];
const ys: number[] = [];
for (const r of on) {
  const tot = r.finalArmy.reduce((a, b) => a + b, 0) || 1;
  r.perPlayer.forEach((p, i) => {
    xs.push(p);
    ys.push(r.finalArmy[i]! / tot);
  });
}
const corr = (() => {
  const mx = avg(xs);
  const my = avg(ys);
  let n = 0;
  let dx = 0;
  let dy = 0;
  xs.forEach((x, i) => {
    n += (x - mx) * (ys[i]! - my);
    dx += (x - mx) ** 2;
    dy += (ys[i]! - my) ** 2;
  });
  return n / Math.sqrt(dx * dy || 1);
})();
const msOn = on.flatMap((r) => r.msPerTick);
const msOff = off.flatMap((r) => r.msPerTick);

const byDiff = DIFFICULTIES.map((d) => {
  const rs = on.filter((r) => r.diff === d);
  return `| ${d.toUpperCase()} | ${f1(avg(rs.map((r) => r.spawns)))} | ${f1(avg(rs.map((r) => r.collected)))} | ${f1(avg(rs.map((r) => r.expired || r.spawns - r.collected)))} | ${f1(avg(rs.map((r) => r.teleports)))} | ${f1(avg(rs.map((r) => r.emps)))} | ${f1(avg(rs.map((r) => r.majorEvents)))} |`;
});

const md = `# BOT INVASION v0.4.3 — Chaos balancing & performance report

Generated ${new Date().toISOString().slice(0, 16)} UTC by \`scripts/chaos-report.mts\` — **simulations** (5 AI commanders, full ${CONFIG.match.durationSec} s matches), not human playtests.
${DIFFICULTIES.length} difficulties × ${SEEDS.length} seeds × (chaos ON / OFF) = ${runs.length} matches, ${f1(wall)} s wall time.

## Integrity
- Matches completed: **${runs.filter((r) => r.completed).length}/${runs.length}**
- Invariant violations (ownership, duplicates, units inside buildings…), checked every 10 s: **${runs.reduce((s, r) => s + r.violations, 0)}**

## Pacing (chaos ON)
| Metric | Target (brief) | Measured |
|---|---|---|
| First collectible | 15–25 s | median ${f1(pct(on.map((r) => r.firstPickupSec), 0.5))} s (min ${f1(Math.min(...on.map((r) => r.firstPickupSec)))}, max ${f1(Math.max(...on.map((r) => r.firstPickupSec)))}) |
| Gap between crates/EMP | 20–35 s | median ${f1(pct(on.flatMap((r) => r.gaps), 0.5))} s (p10 ${f1(pct(on.flatMap((r) => r.gaps), 0.1))}, p90 ${f1(pct(on.flatMap((r) => r.gaps), 0.9))}) |
| Major arena events / match | one every 45–75 s | ${f1(avg(on.map((r) => r.majorEvents)))} (incl. the final objective) |
| Final objective (Golden Robot race) | last 30–45 s | announced in ${on.filter((r) => r.finalGoldenAt > 0).length}/${on.length} matches, at ${f1(avg(on.filter((r) => r.finalGoldenAt > 0).map((r) => r.finalGoldenAt)))} s left on average; captured in ${on.filter((r) => r.finalGoldenWinner >= 0).length} |

## Per difficulty (averages per match)
| Difficulty | Pickups spawned | Collected | Not collected | Teleports | EMP blasts | Major events |
|---|---|---|---|---|---|---|
${byDiff.join('\n')}

## Crate rarity (spawned crates, n=${rarTot})
| Common | Rare | Epic | Legendary |
|---|---|---|---|
| ${rar.map((c) => `${((c / (rarTot || 1)) * 100).toFixed(1)} %`).join(' | ')} |
Target 50 / 30 / 15 / 5 %.

## Luck vs skill
- Matches where one player collected strictly the most pickups: ${decided}; that player won **${topCollectorWins}** (${((topCollectorWins / (decided || 1)) * 100).toFixed(0)} %; chance level 20 %).
- Correlation pickups ↔ final army share (per player-match, n=${xs.length}): **r = ${corr.toFixed(2)}**.
- Pickups taken by the current leader: ${on.reduce((s, r) => s + r.leaderTook, 0)}; by the two trailing players: ${on.reduce((s, r) => s + r.trailingTook, 0)} (of ${on.reduce((s, r) => s + r.collected, 0)}).
- Winner's army, chaos ON vs OFF (same seeds): ${f1(avg(on.map((r) => Math.max(...r.finalArmy))))} vs ${f1(avg(off.map((r) => Math.max(...r.finalArmy))))} robots.

## Performance (server simulation, this machine, single thread)
| | chaos OFF | chaos ON |
|---|---|---|
| ms / tick (mean) | ${avg(msOff).toFixed(3)} | ${avg(msOn).toFixed(3)} |
| ms / tick (p99) | ${pct(msOff, 0.99).toFixed(3)} | ${pct(msOn, 0.99).toFixed(3)} |
| ms / tick (max) | ${msOff.reduce((a, b) => Math.max(a, b), 0).toFixed(2)} | ${msOn.reduce((a, b) => Math.max(a, b), 0).toFixed(2)} |
Budget at 30 Hz: 33.3 ms per tick per room. Client rendering FPS is not measured here (see e2e debug overlay; no physical phone tested).
`;
writeFileSync(OUT, md);
writeFileSync(OUT.replace(/\.md$/, '.json'), JSON.stringify({ date: new Date().toISOString(), seeds: SEEDS, runs: runs.map(({ msPerTick, ...r }) => ({ ...r, msMean: avg(msPerTick) })) }, null, 2));
console.log(md);
