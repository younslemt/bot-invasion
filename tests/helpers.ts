import { World, type WorldOptions } from '../src/sim/world.ts';
import type { Player, Robot, RobotKind } from '../src/shared/types.ts';
import { AI_PERSONALITIES } from '../src/ai/bot-ai.ts';

/** Quiet sandbox: humans only (no AI), no random neutrals, no spawning, no events, no countdown. */
export function sandbox(players = 2, extra: Partial<WorldOptions> = {}): World {
  return new World({
    seed: 12345,
    players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, isAI: false })),
    countdownSec: 0,
    initialNeutrals: 0,
    disableSpawning: true,
    disableEvents: true,
    ...extra,
  });
}

export function aiMatch(seed: number, durationSec = 180, players = 4): World {
  return new World({
    seed,
    durationSec,
    players: Array.from({ length: players }, (_, i) => ({ name: `AI${i}`, isAI: true, personality: AI_PERSONALITIES[i % 4] })),
  });
}

export function place(w: World, p: Player, x: number, y: number): void {
  const c = w.core(p);
  c.x = c.px = x;
  c.y = c.py = y;
  c.vx = c.vy = 0;
}

/** Give a player n followers placed in formation around its core. */
export function grow(w: World, p: Player, n: number, kind: RobotKind = 'bot01'): Robot[] {
  const c = w.core(p);
  const out: Robot[] = [];
  for (let i = 0; i < n; i++) {
    const r = w.debug().spawnNeutral(kind, c.x, c.y);
    w.debug().addFollower(p, r);
    out.push(r);
  }
  // Let followers settle into their slots.
  for (let i = 0; i < 45; i++) w.step();
  return out;
}

export function steps(w: World, n: number): void {
  for (let i = 0; i < n; i++) w.step();
}

export function assertValid(w: World): void {
  const errors = w.checkInvariants();
  if (errors.length) throw new Error(`invariants violated at tick ${w.tick}: ${errors.slice(0, 5).join('; ')}`);
}
