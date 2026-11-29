/**
 * Dynamic, class-aware army formations.
 *
 * Each follower gets a target point expressed in the commander's frame
 * (heading = aim when fighting, movement direction when exploring):
 *  - Guardians ring the commander closely.
 *  - Soldiers take a front arc (pushed further out in offense).
 *  - Hackers hold the flanks within hacking support range.
 *  - Medics stay behind, protected.
 *  - Workers (and the golden elite) trail in a wedge.
 * Modes change automatically: explore / offense / defense / retreat.
 */
import { CONFIG, DT } from '../shared/config.ts';
import { turnToward } from '../shared/math.ts';
import type { FormationMode, Player, Unit } from '../shared/types.ts';
import type { World } from './world.ts';

const GOLD = Math.PI * (3 - Math.sqrt(5));

export function decideMode(w: World, p: Player): FormationMode {
  const c = w.core(p);
  const hpFrac = c.hp / c.maxHp;
  const moving = Math.hypot(p.input.mx, p.input.my) > 0.3;
  const recentlyHit = w.tick - p.lastDamageTick < 45;
  const fighting = w.tick - p.lastFireTick < 45 || p.hackTarget >= 0;
  if (moving && hpFrac < 0.45 && recentlyHit) {
    const moveA = Math.atan2(p.input.my, p.input.mx);
    const diff = Math.abs(((moveA - p.aimAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (diff < Math.PI / 2) return 'retreat';
  }
  if (w.isShielded(p) || (hpFrac < 0.35 && recentlyHit)) return 'defense';
  if (fighting) return 'offense';
  return 'explore';
}

export function layoutFormation(w: World, p: Player): void {
  if (!p.alive || p.followerCount === 0) return;
  const c = w.core(p);
  const mode = decideMode(w, p);
  p.formMode = mode;
  const moving = Math.hypot(c.vx, c.vy) > 20;
  const desired = mode === 'offense' || mode === 'retreat' ? p.aimAngle : moving ? Math.atan2(c.vy, c.vx) : p.formAngle;
  p.formAngle = turnToward(p.formAngle, desired, CONFIG.formation.turnRatePerSec * DT);
  const h = p.formAngle;
  const cr = c.radius;
  const tight = mode === 'defense' ? 0.72 : 1;

  // Count per class first, then assign in follower order (stable positions).
  const n: Record<string, number> = { worker: 0, soldier: 0, hacker: 0, guardian: 0, medic: 0, golden: 0 };
  for (let i = 0; i < p.followerCount; i++) n[w.unit(p.followers[i]!)!.cls]!++;
  const idx: Record<string, number> = { worker: 0, soldier: 0, hacker: 0, guardian: 0, medic: 0, golden: 0 };
  const workerAndGolden = n.worker! + n.golden!;

  for (let s = 0; s < p.followerCount; s++) {
    const u = w.unit(p.followers[s]!)!;
    const cls = u.cls;
    const i = idx[cls === 'golden' ? 'worker' : cls]!++;
    let ang: number;
    let rad: number;
    switch (cls) {
      case 'guardian': {
        const perRing = 6;
        const ring = Math.floor(i / perRing);
        const inRing = Math.min(perRing, n.guardian! - ring * perRing);
        ang = h + ((i % perRing) / inRing) * Math.PI * 2 + ring * 0.5;
        rad = cr + 26 + ring * 22;
        break;
      }
      case 'soldier': {
        const perRow = 7;
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, n.soldier! - row * perRow);
        const arc = mode === 'offense' ? 1.3 : 2.0;
        const t = inRow <= 1 ? 0 : (i % perRow) / (inRow - 1) - 0.5;
        const front = mode === 'retreat' ? 0 : 0;
        ang = h + front + t * arc;
        rad = cr + (mode === 'offense' ? 95 : 62) + row * 24;
        break;
      }
      case 'hacker': {
        const side = i % 2 === 0 ? 1 : -1;
        const k = Math.floor(i / 2);
        ang = h + side * (Math.PI / 2 + k * 0.18);
        rad = cr + 50 + k * 16;
        break;
      }
      case 'medic': {
        const perRow = 5;
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, n.medic! - row * perRow);
        const t = inRow <= 1 ? 0 : (i % perRow) / (inRow - 1) - 0.5;
        ang = h + Math.PI + t * 1.4;
        rad = cr + 46 + row * 20;
        break;
      }
      default: {
        // Workers + golden: a sunflower clipped to the rear 220°, elongated into a wedge when exploring.
        const k = i;
        const spiralA = k * GOLD;
        const local = ((spiralA % (Math.PI * 2)) / (Math.PI * 2) - 0.5) * (Math.PI * 1.25);
        ang = h + Math.PI + local;
        rad = cr + 70 + 15 * Math.sqrt(k + 1) * (mode === 'explore' && moving ? 1.25 : 1);
        if (mode === 'retreat') ang = h + Math.PI + local * 0.6;
        void workerAndGolden;
      }
    }
    if (mode === 'retreat' && cls !== 'soldier' && cls !== 'guardian') {
      // Non-combatants run ahead (opposite to the enemy).
      ang = ang + 0;
    }
    rad *= tight;
    u.tx = c.x + Math.cos(ang) * rad;
    u.ty = c.y + Math.sin(ang) * rad;
  }
}

/**
 * Network links (energy lines + chain-hack paths): each follower relays to
 * the nearest friendly unit that is closer to the commander, or the
 * commander itself.
 */
export function updateLinks(w: World, p: Player): void {
  if (!p.alive || p.followerCount === 0) return;
  const c = w.core(p);
  const list: { u: Unit; d: number }[] = [];
  for (let s = 0; s < p.followerCount; s++) {
    const u = w.unit(p.followers[s]!)!;
    list.push({ u, d: (u.x - c.x) ** 2 + (u.y - c.y) ** 2 });
  }
  list.sort((a, b) => a.d - b.d || a.u.id - b.u.id);
  const maxD2 = CONFIG.formation.linkMaxDist ** 2;
  for (let i = 0; i < list.length; i++) {
    const u = list[i]!.u;
    let best = c.id;
    let bd = list[i]!.d;
    if (bd > maxD2 * 0.6) {
      for (let j = Math.max(0, i - 10); j < i; j++) {
        const v = list[j]!.u;
        const d = (u.x - v.x) ** 2 + (u.y - v.y) ** 2;
        if (d < bd && d < maxD2) {
          bd = d;
          best = v.id;
        }
      }
    }
    u.link = best;
  }
}
