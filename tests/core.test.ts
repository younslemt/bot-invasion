import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng, deriveSeed } from '../src/shared/rng.ts';
import { SpatialGrid } from '../src/sim/spatial.ts';
import { SLOT_PARENT, MAX_SLOTS, SLOT_X, SLOT_Y } from '../src/sim/formation.ts';
import { resolveCircleRect } from '../src/shared/math.ts';
import type { Robot } from '../src/shared/types.ts';

test('rng: same seed gives the same sequence, different seeds differ', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  const c = new Rng(43);
  const sa = Array.from({ length: 50 }, () => a.next());
  const sb = Array.from({ length: 50 }, () => b.next());
  const sc = Array.from({ length: 50 }, () => c.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  for (const v of sa) assert.ok(v >= 0 && v < 1);
});

test('rng: weighted pick never returns a zero-weight item', () => {
  const r = new Rng(7);
  for (let i = 0; i < 2000; i++) assert.notEqual(r.weighted(['a', 'b', 'c'], [1, 0, 3]), 'b');
  assert.notEqual(deriveSeed(1, 1), deriveSeed(1, 2));
});

test('spatial grid: queries match brute force', () => {
  const rng = new Rng(9);
  const grid = new SpatialGrid(2200, 2200, 64);
  const robots = Array.from({ length: 400 }, (_, i) => ({ id: i, x: rng.range(0, 2200), y: rng.range(0, 2200) }) as Robot);
  for (const r of robots) grid.insert(r);
  for (let q = 0; q < 100; q++) {
    const x = rng.range(0, 2200);
    const y = rng.range(0, 2200);
    const rad = rng.range(10, 300);
    const found = new Set<number>();
    grid.query(x, y, rad, (r) => found.add(r.id));
    const expected = new Set(robots.filter((r) => (r.x - x) ** 2 + (r.y - y) ** 2 <= rad * rad).map((r) => r.id));
    assert.deepEqual(found, expected);
  }
});

test('formation: every slot has a valid parent closer to the core (tree, no cycles)', () => {
  for (let i = 0; i < MAX_SLOTS; i++) {
    const p = SLOT_PARENT[i]!;
    assert.ok(p >= -1 && p < i, `slot ${i} parent ${p}`);
    if (p >= 0) assert.ok(Math.hypot(SLOT_X[p]!, SLOT_Y[p]!) < Math.hypot(SLOT_X[i]!, SLOT_Y[i]!));
  }
});

test('collision: circle is pushed out of a rectangle', () => {
  const p = { x: 105, y: 105 };
  resolveCircleRect(p, 10, { x: 100, y: 100, w: 50, h: 50 });
  assert.ok(p.x <= 90 || p.y <= 90);
  const q = { x: 80, y: 120 };
  assert.equal(resolveCircleRect(q, 10, { x: 100, y: 100, w: 50, h: 50 }), false);
});
