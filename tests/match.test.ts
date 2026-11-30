import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, secToTicks } from '../src/shared/config.ts';
import { aiMatch, assertValid } from './helpers.ts';

test('determinism: same seed → identical state; different seed → different', () => {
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

test('full AI matches (3 min): valid every tick, every strategic mechanic used', () => {
  const totals: Record<string, number> = {};
  let ticks = 0;
  let ms = 0;
  let worst = 0;
  for (const seed of [1, 2, 3]) {
    const w = aiMatch(seed);
    const t0 = performance.now();
    while (w.phase !== 'ended') {
      const s = performance.now();
      w.step();
      worst = Math.max(worst, performance.now() - s);
      ticks++;
      for (const e of w.events) totals[e.t] = (totals[e.t] ?? 0) + 1;
      if (w.tick % 5 === 0) assertValid(w);
    }
    ms += performance.now() - t0;
    assertValid(w);
    assert.equal(w.getRanking().length, 5);
    assert.ok(w.players.every((p) => p.stats.recruited > 0), 'every AI recruits');
  }
  for (const k of ['shot', 'destroyed', 'hackSuccess', 'capture', 'produce', 'evolve', 'eventWon', 'shield', 'dash', 'commanderDown', 'finalAssault']) {
    assert.ok((totals[k] ?? 0) > 0, `AI never triggered ${k}`);
  }
  const per = ms / ticks;
  console.log(`      sim: ${per.toFixed(3)} ms/tick avg (incl. invariant checks every 5 ticks), worst ${worst.toFixed(1)} ms; events ${JSON.stringify(totals)}`);
  assert.ok(per < 5, `simulation too slow: ${per} ms/tick`);
});

test('architecture scales to 8 commanders', () => {
  const w = aiMatch(31, 90, 8);
  while (w.phase !== 'ended') {
    w.step();
    if (w.tick % 10 === 0) assertValid(w);
  }
  assert.equal(w.getRanking().length, 8);
});

test('arena events: seeded, announced before activation, none in the last seconds', () => {
  const run = (seed: number): string[] => {
    const w = aiMatch(seed);
    const log: string[] = [];
    const announced = new Map<number, number>();
    while (w.phase !== 'ended') {
      w.step();
      for (const e of w.events) {
        if (e.t === 'eventAnnounce') {
          announced.set(e.event, w.tick);
          log.push(`A:${e.type}@${w.tick}`);
          assert.ok(w.endTick - w.tick >= secToTicks(CONFIG.events.noEventLastSec), 'no late events');
        }
        if (e.t === 'eventStart') {
          log.push(`S:${e.type}@${w.tick}`);
          assert.equal(w.tick - announced.get(e.event)!, secToTicks(CONFIG.events.announceSec));
        }
      }
    }
    return log;
  };
  const l1 = run(5);
  assert.deepEqual(l1, run(5));
  assert.ok(l1.filter((s) => s.startsWith('S:')).length >= 3, l1.join(','));
  void 0;
});

test('stress: large armies and crossfire stay valid and affordable', () => {
  const w = aiMatch(9, 120, 5);
  // Pre-grow two big armies next to each other on the main avenue.
  const [a, b] = w.players;
  for (const [p, x] of [
    [a!, 1760],
    [b!, 1840],
  ] as const) {
    const c = w.core(p);
    c.x = c.px = x;
    c.y = c.py = 600;
    for (let i = 0; i < 120; i++) {
      const u = w.createUnit(i % 3 === 0 ? 'soldier' : 'worker', x + (i % 10) * 6 - 30, 500 + Math.floor(i / 10) * 8);
      w.addFollower(p, u);
    }
  }
  let ms = 0;
  let worst = 0;
  let maxProj = 0;
  for (let i = 0; i < 600; i++) {
    const s = performance.now();
    w.step();
    const d = performance.now() - s;
    ms += d;
    worst = Math.max(worst, d);
    maxProj = Math.max(maxProj, w.projectiles.filter((p) => p.active).length);
    if (i % 10 === 0) assertValid(w);
  }
  console.log(`      stress (${w.units.length} units, up to ${maxProj} projectiles): ${(ms / 600).toFixed(2)} ms/tick avg, worst ${worst.toFixed(1)} ms`);
  assert.ok(ms / 600 < 12);
});
