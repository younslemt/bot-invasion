/**
 * MEGA PULSE — the rechargeable special attack.
 *
 * Every commander charges it by fighting (damage dealt to enemy units),
 * hacking, collecting pickups and, slowly, over time. When the charge is
 * full, one press releases a shockwave around the commander: damage, a push
 * and a short stun on enemy robots, reduced damage + push on enemy
 * commanders. Shields block it like any damage; early protection
 * (easier levels) is respected. Deterministic, server-authoritative.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import { dist2 } from '../shared/math.ts';
import { NEUTRAL, type Player, type Unit } from '../shared/types.ts';
import type { World } from './world.ts';
import { damageUnit } from './combat.ts';

export function megaFull(p: Player): boolean {
  return p.megaCharge >= CONFIG.mega.max;
}

/** Add charge; announces `megaReady` once when the gauge fills up. */
export function addMega(w: World, p: Player, amount: number): void {
  if (!p.alive || amount <= 0 || w.phase !== 'playing') return;
  const before = p.megaCharge;
  p.megaCharge = Math.min(CONFIG.mega.max, before + amount);
  if (before < CONFIG.mega.max && p.megaCharge >= CONFIG.mega.max) w.events.push({ t: 'megaReady', player: p.id });
}

/** Release the pulse. Returns false (and emits `denied`) when it is not charged. */
export function megaPulse(w: World, p: Player): boolean {
  const M = CONFIG.mega;
  const c = w.core(p);
  if (!p.alive || !megaFull(p) || w.isStunned(c)) {
    if (p.alive) w.events.push({ t: 'denied', player: p.id, what: 'mega', reason: megaFull(p) ? 'stunned' : 'charge' });
    return false;
  }
  p.megaCharge = 0;
  p.stats.megaPulses++;
  const r2 = M.radius * M.radius;
  const hits: { u: Unit; d: number }[] = [];
  w.grid.query(c.x, c.y, M.radius, (u) => {
    if (!u.active || u.role === 'dead' || u.owner === NEUTRAL || u.owner === p.id || !w.players[u.owner]) return;
    if (w.graceProtects(p, u.owner)) return;
    const d2 = dist2(c.x, c.y, u.x, u.y);
    if (d2 > r2) return;
    hits.push({ u, d: Math.sqrt(d2) });
  });
  // Deterministic order (grid iteration order is already deterministic, but be explicit).
  hits.sort((a, b) => a.u.id - b.u.id);
  let n = 0;
  for (const h of hits) {
    const u = h.u;
    if (!u.active || !w.players[u.owner]) continue;
    const shielded = w.isShielded(w.players[u.owner]!);
    const isCmd = u.role === 'commander';
    damageUnit(w, u, isCmd ? M.commanderDamage : M.damage, p.id);
    if (shielded) continue;
    n++;
    if (!u.active || u.role === 'dead') continue;
    // Push away from the commander, never into a building.
    const d = h.d || 1;
    const k = M.pushPx * (1 - 0.5 * (d / M.radius));
    const nx = u.x + ((u.x - c.x) / d) * k;
    const ny = u.y + ((u.y - c.y) / d) * k;
    if (w.statics.isFree(nx, ny, u.radius)) {
      u.x = nx;
      u.y = ny;
    }
    if (!isCmd) u.stunUntil = Math.max(u.stunUntil, w.tick + secToTicks(M.stunSec));
  }
  p.megaCharge = 0; // damage dealt by the pulse itself never refills it
  w.events.push({ t: 'megaPulse', player: p.id, x: c.x, y: c.y, r: M.radius, n });
  return true;
}
