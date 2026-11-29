import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, secToTicks } from '../src/shared/config.ts';
import { aiMatch, assertValid } from './helpers.ts';

test('determinism: same seed → identical state, different seed → different state', () => {
  const a = aiMatch(77);
  const b = aiMatch(77);
  const c = aiMatch(78);
  for (let i = 0; i < 1800; i++) {
    a.step();
    b.step();
    c.step();
  }
  assert.equal(a.hash(), b.hash());
  assert.notEqual(a.hash(), c.hash());
});

test('arena events: seeded, announced before they start, never in the last seconds', () => {
  const run = (seed: number) => {
    const w = aiMatch(seed);
    const log: string[] = [];
    const warnAt = new Map<string, number>();
    while (w.phase !== 'ended') {
      w.step();
      for (const e of w.events) {
        if (e.t === 'arenaWarn') {
          log.push(`warn:${e.type}@${w.tick}`);
          warnAt.set(e.type, w.tick);
        }
        if (e.t === 'arenaStart') {
          log.push(`start:${e.type}@${w.tick}`);
          assert.equal(w.tick - warnAt.get(e.type)!, secToTicks(CONFIG.events.warningSec));
          assert.ok(w.endTick - w.tick > secToTicks(5));
        }
      }
    }
    return log;
  };
  const l1 = run(5);
  const l2 = run(5);
  assert.deepEqual(l1, l2);
  assert.ok(l1.filter((s) => s.startsWith('start')).length >= 3, `events: ${l1.join(',')}`);
});

test('full AI matches complete with valid state every tick (6 seeds)', () => {
  let totalTicks = 0;
  let totalMs = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = aiMatch(seed);
    let conversions = 0;
    const t0 = performance.now();
    while (w.phase !== 'ended') {
      w.step();
      totalTicks++;
      for (const e of w.events) if (e.t === 'convert') conversions++;
      if (w.tick % 5 === 0) assertValid(w);
    }
    totalMs += performance.now() - t0;
    assertValid(w);
    assert.ok(w.robots.length <= CONFIG.neutrals.maxRobots);
    assert.equal(w.getRanking().length, 4);
    assert.ok(conversions > 0, 'players interact (conversions happen)');
    assert.ok(w.players.every((p) => p.stats.captured > 0), 'every AI recruits');
  }
  const perTick = totalMs / totalTicks;
  console.log(`      sim cost (incl. invariant checks): ${perTick.toFixed(3)} ms/tick`);
  assert.ok(perTick < 4, `simulation too slow: ${perTick} ms/tick`);
});

test('architecture scales to 8 players', () => {
  const w = aiMatch(31, 60, 8);
  while (w.phase !== 'ended') {
    w.step();
    if (w.tick % 10 === 0) assertValid(w);
  }
  assert.equal(w.getRanking().length, 8);
});

test('comeback: a crashed player respawns and can still finish the match', () => {
  for (const seed of [2, 3, 11, 12]) {
    const w = aiMatch(seed);
    let crashedSomeone = -1;
    while (w.phase !== 'ended') {
      w.step();
      for (const e of w.events) if (e.t === 'crash' && crashedSomeone < 0) crashedSomeone = e.victim;
    }
    if (crashedSomeone >= 0) {
      const p = w.players[crashedSomeone]!;
      assert.ok(p.alive || w.tick - p.respawnAtTick < 0, 'victim back in play (or respawning)');
      assert.ok(w.score(p) >= 0);
      return;
    }
  }
  assert.fail('no crash observed in sampled seeds');
});
