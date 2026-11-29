import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng, deriveSeed } from '../src/shared/rng.ts';
import { SpatialGrid } from '../src/sim/spatial.ts';
import { resolveCircleRect, segmentCircle, segmentRect } from '../src/shared/math.ts';
import { getStatic } from '../src/sim/world.ts';
import type { Unit } from '../src/shared/types.ts';
import { sandbox, grow, place, AVENUE, input } from './helpers.ts';
import { layoutFormation } from '../src/sim/formation.ts';

test('rng: same seed → same sequence, different seeds differ, weights respected', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  const c = new Rng(43);
  const sa = Array.from({ length: 50 }, () => a.next());
  assert.deepEqual(sa, Array.from({ length: 50 }, () => b.next()));
  assert.notDeepEqual(sa, Array.from({ length: 50 }, () => c.next()));
  const r = new Rng(7);
  for (let i = 0; i < 2000; i++) assert.notEqual(r.weighted(['a', 'b', 'c'], [1, 0, 3]), 'b');
  assert.notEqual(deriveSeed(1, 1), deriveSeed(1, 2));
});

test('spatial grid: queries match brute force', () => {
  const rng = new Rng(9);
  const grid = new SpatialGrid(3600, 2600, 64);
  const units = Array.from({ length: 500 }, (_, i) => ({ id: i, x: rng.range(0, 3600), y: rng.range(0, 2600) }) as Unit);
  for (const u of units) grid.insert(u);
  for (let q = 0; q < 100; q++) {
    const x = rng.range(0, 3600);
    const y = rng.range(0, 2600);
    const rad = rng.range(10, 400);
    const found = new Set<number>();
    grid.query(x, y, rad, (u) => found.add(u.id));
    assert.deepEqual(found, new Set(units.filter((u) => (u.x - x) ** 2 + (u.y - y) ** 2 <= rad * rad).map((u) => u.id)));
  }
});

test('geometry: segment/rect, segment/circle and circle push-out', () => {
  const r = { x: 100, y: 100, w: 50, h: 50 };
  assert.ok(Math.abs(segmentRect(0, 125, 200, 125, r) - 0.5) < 1e-9);
  assert.equal(segmentRect(0, 0, 50, 50, r), -1);
  assert.ok(Math.abs(segmentCircle(0, 0, 10, 0, 8, 0, 2) - 0.6) < 1e-9);
  assert.equal(segmentCircle(0, 0, 10, 0, 5, 5, 2), -1);
  const p = { x: 105, y: 105 };
  resolveCircleRect(p, 10, r);
  assert.ok(p.x <= 90 || p.y <= 90);
});

test('city: buildings block movement and sight; low barriers block movement only', () => {
  const { map, world } = getStatic();
  const tall = map.solids.find((s) => s.tall)!;
  assert.equal(world.isFree(tall.x + tall.w / 2, tall.y + tall.h / 2, 5), false);
  assert.equal(world.lineOfSight(tall.x - 30, tall.y + tall.h / 2, tall.x + tall.w + 30, tall.y + tall.h / 2), false);
  const barrier = map.solids.find((s) => s.style === 'barrier')!;
  const horizontal = barrier.w >= barrier.h;
  const [x0, y0, x1, y1] = horizontal
    ? [barrier.x + barrier.w / 2, barrier.y - 40, barrier.x + barrier.w / 2, barrier.y + barrier.h + 40]
    : [barrier.x - 40, barrier.y + barrier.h / 2, barrier.x + barrier.w + 40, barrier.y + barrier.h / 2];
  assert.equal(world.lineOfSight(x0, y0, x1, y1), true, 'shots pass over barriers');
  assert.equal(world.walkable(x0, y0, x1, y1, 8), false, 'barriers block movement');
  assert.ok(map.sites.length >= 3, 'at least three strategic buildings');
  assert.ok(new Set(map.sites.map((s) => s.type)).size === 3);
});

test('navigation: every important location is reachable, paths avoid buildings', () => {
  const { map, world, nav } = getStatic();
  const important = [...map.playerSpawns, ...map.spawners, ...map.eventSpots, ...map.pads, ...map.sites.map((s) => ({ x: s.zx, y: s.zy })), map.terminal];
  for (const p of important) {
    const n = nav.nearest(p.x, p.y);
    assert.ok(n >= 0, `no nav node near ${p.x},${p.y}`);
    assert.ok(Math.hypot(nav.nx[n]! - p.x, nav.ny[n]! - p.y) < 60, `nav node too far from ${p.x},${p.y}`);
  }
  const field = nav.flowField(map.playerSpawns[0]!.x, map.playerSpawns[0]!.y);
  for (const p of important) assert.ok(Number.isFinite(field[nav.nearest(p.x, p.y)]!), `unreachable ${p.x},${p.y}`);
  for (const [a, b] of [
    [map.playerSpawns[0]!, map.playerSpawns[1]!],
    [map.playerSpawns[2]!, map.terminal],
    [{ x: map.sites[0]!.zx, y: map.sites[0]!.zy }, { x: map.sites[5]!.zx, y: map.sites[5]!.zy }],
  ] as const) {
    const path = nav.findPath(a.x, a.y, b.x, b.y, 12);
    let px = a.x;
    let py = a.y;
    for (const wp of path) {
      assert.ok(world.walkable(px, py, wp.x, wp.y, 6), `path segment crosses a solid at ${wp.x},${wp.y}`);
      px = wp.x;
      py = wp.y;
    }
  }
  assert.ok(nav.walkableCount > 3000);
});

test('formation: soldiers in front, medics behind, guardians close', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  place(w, p, AVENUE.x, AVENUE.y);
  grow(w, p, 6, 'soldier');
  grow(w, p, 4, 'medic');
  grow(w, p, 4, 'guardian');
  // Aim north and fire (offense mode).
  w.setInput(0, input({ ay: -1, fire: true }));
  for (let i = 0; i < 60; i++) w.step();
  layoutFormation(w, p);
  const c = w.core(p);
  const fwd = (u: Unit): number => -(u.ty - c.y); // north = forward
  const avg = (cls: string, f: (u: Unit) => number): number => {
    const us = w.units.filter((u) => u.owner === 0 && u.cls === cls);
    return us.reduce((s, u) => s + f(u), 0) / us.length;
  };
  assert.ok(avg('soldier', fwd) > 40, 'soldiers ahead');
  assert.ok(avg('medic', fwd) < -20, 'medics behind');
  const dist = (u: Unit): number => Math.hypot(u.tx - c.x, u.ty - c.y);
  assert.ok(avg('guardian', dist) < avg('soldier', dist), 'guardians closest');
  assert.equal(p.formMode, 'offense');
});
