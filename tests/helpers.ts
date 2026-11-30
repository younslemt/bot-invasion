import { World, type WorldOptions } from '../src/sim/world.ts';
import { CONFIG } from '../src/shared/config.ts';
import type { PlayerInput, Player, Unit, UnitClass } from '../src/shared/types.ts';
import type { PersonalityKind } from '../src/shared/types.ts';

/** Quiet sandbox: humans only, no neutrals, spawning, events or buildings; no countdown. */
export function sandbox(players = 2, extra: Partial<WorldOptions> = {}): World {
  return new World({
    seed: 12345,
    players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, isAI: false })),
    countdownSec: 0,
    initialNeutrals: 0,
    disableSpawning: true,
    disableEvents: true,
    disableBuildings: true,
    ...extra,
  });
}

const KINDS: PersonalityKind[] = ['aggressive', 'expansionist', 'hacker', 'defender', 'opportunist'];

export function aiMatch(seed: number, durationSec: number = CONFIG.match.durationSec, players = 5): World {
  return new World({
    seed,
    durationSec,
    players: Array.from({ length: players }, (_, i) => ({ name: `AI${i}`, isAI: true, personality: KINDS[i % KINDS.length] })),
  });
}

export function place(w: World, p: Player, x: number, y: number): void {
  const c = w.core(p);
  c.x = c.px = x;
  c.y = c.py = y;
  c.vx = c.vy = 0;
  w.rebuildGrid();
}

/** Give a player n followers created right next to its commander. */
export function grow(w: World, p: Player, n: number, cls: UnitClass = 'worker', settle = 0): Unit[] {
  const c = w.core(p);
  const out: Unit[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2;
    const u = w.createUnit(cls, c.x + Math.cos(a) * 30, c.y + Math.sin(a) * 30);
    w.addFollower(p, u);
    out.push(u);
  }
  w.rebuildGrid();
  for (let i = 0; i < settle; i++) w.step();
  return out;
}

/** A unit owned by p, frozen in place (stunned) at (x, y). */
export function frozenUnit(w: World, p: Player, x: number, y: number, cls: UnitClass = 'worker'): Unit {
  const u = w.createUnit(cls, x, y);
  w.addFollower(p, u);
  u.stunUntil = 1e9;
  w.rebuildGrid();
  return u;
}

export function input(over: Partial<PlayerInput> = {}): PlayerInput {
  return { mx: 0, my: 0, ax: 0, ay: 0, fire: false, hack: false, shield: false, dash: false, ...over };
}

export function steps(w: World, n: number, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    each?.();
    w.step();
  }
}

export function assertValid(w: World): void {
  const errors = w.checkInvariants();
  if (errors.length) throw new Error(`invariants violated at tick ${w.tick}: ${errors.slice(0, 5).join('; ')}`);
}

/** Open stretch of the main avenue, clear of props. */
export const AVENUE = { x: 1800, y: 450 };
