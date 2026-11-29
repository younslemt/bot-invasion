/**
 * Strategic buildings with a reusable capture system.
 *
 * A commander standing in a building's capture zone alone captures it over
 * time (faster with more of their army around). Two or more commanders =
 * contested: progress freezes. Taking an owned building first neutralises it.
 * Rewards are delivered globally (factory output, power income), so holding a
 * building does not require camping in it; the repair station heals only
 * on site.
 */
import { CONFIG, DT, secToTicks } from '../shared/config.ts';
import { dist2 } from '../shared/math.ts';
import type { Building, Player, UnitClass } from '../shared/types.ts';
import type { World } from './world.ts';

export function createBuildings(w: World): Building[] {
  return w.map.sites.map((s, i) => ({
    id: i,
    type: s.type,
    solid: s.solid,
    zx: s.zx,
    zy: s.zy,
    owner: -1,
    capturer: -1,
    level: 0,
    contested: false,
    nextProduceTick: 0,
  }));
}

/** Players whose (alive) commander stands in the zone. */
export function presentAt(w: World, x: number, y: number, r: number): Player[] {
  const out: Player[] = [];
  for (const p of w.players) {
    if (!p.alive) continue;
    const c = w.core(p);
    if (dist2(c.x, c.y, x, y) <= r * r) out.push(p);
  }
  return out;
}

function armyBonus(w: World, p: Player, x: number, y: number, r: number): number {
  let n = 0;
  w.grid.query(x, y, r * 1.6, (u) => {
    if (u.owner === p.id && u.role === 'follower') n++;
  });
  const b = CONFIG.buildings;
  return 1 + Math.min(b.armyBonusMax, n * b.armyBonusPer);
}

function rushMult(w: World, b: Building): number {
  const ev = w.arenaEvent;
  return ev && ev.type === 'energyRush' && ev.phase === 'active' && ev.buildingId === b.id ? CONFIG.events.energyRush.captureMult : 1;
}

export function stepBuildings(w: World): void {
  const cfg = CONFIG.buildings;
  const r = cfg.captureRadius;
  for (const b of w.buildings) {
    const present = presentAt(w, b.zx, b.zy, r);
    const ids = new Set(present.map((p) => p.id));
    b.contested = ids.size > 1;
    if (ids.size === 1) {
      const p = present[0]!;
      const speed = armyBonus(w, p, b.zx, b.zy, r) * rushMult(w, b);
      if (b.owner === p.id) b.level = Math.min(1, b.level + (DT / cfg.captureSec) * speed);
      else if (b.owner >= 0) {
        b.level -= (DT / cfg.neutraliseSec) * speed;
        if (b.level <= 0) {
          w.events.push({ t: 'neutralise', player: p.id, building: b.id });
          b.owner = -1;
          b.capturer = p.id;
          b.level = 0;
        }
      } else if (b.capturer >= 0 && b.capturer !== p.id && b.level > 0) {
        b.level = Math.max(0, b.level - (DT / cfg.neutraliseSec) * speed);
        if (b.level === 0) b.capturer = p.id;
      } else {
        b.capturer = p.id;
        b.level += (DT / cfg.captureSec) * speed;
        if (b.level >= 1) {
          b.owner = p.id;
          b.capturer = -1;
          b.level = 1;
          p.stats.buildingsCaptured++;
          b.nextProduceTick = w.tick + secToTicks(cfg.factory.intervalSec);
          w.events.push({ t: 'capture', player: p.id, building: b.id });
        }
      }
    } else if (ids.size === 0 && b.owner < 0 && b.level > 0) {
      b.level = Math.max(0, b.level - cfg.decayPerSec * DT);
      if (b.level === 0) b.capturer = -1;
    }

    if (b.owner < 0) continue;
    const owner = w.players[b.owner]!;
    if (b.type === 'factory') {
      if (w.tick >= b.nextProduceTick) {
        const interval = cfg.factory.intervalSec / (w.finalAssault ? cfg.factory.finalAssaultMult : 1);
        b.nextProduceTick = w.tick + secToTicks(interval);
        if (owner.alive && owner.followerCount < cfg.factory.maxArmy && w.units.length < CONFIG.neutrals.maxRobots) {
          const cls: UnitClass = w.rng.weighted(['soldier', 'worker', 'guardian', 'medic', 'hacker'] as UnitClass[], [40, 25, 13, 12, 10]);
          const [u] = w.spawnFollowersFor(owner, 1, b.zx, b.zy, cls);
          if (u) w.events.push({ t: 'produce', player: owner.id, building: b.id, unit: u.id });
        }
      }
    } else if (b.type === 'repair') {
      const rr = cfg.repair.radius;
      const heal = cfg.repair.healPerSec * DT;
      w.grid.query(b.zx, b.zy, rr, (u) => {
        if (u.owner === owner.id && u.active && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + heal);
      });
    }
  }
}

/** Extra energy per second for a player (owned power stations, Energy Rush). */
export function energyBonus(w: World, p: Player): number {
  let bonus = 0;
  for (const b of w.buildings) if (b.type === 'power' && b.owner === p.id) bonus += CONFIG.buildings.power.energyBonusPerSec;
  const ev = w.arenaEvent;
  if (ev && ev.type === 'energyRush' && ev.phase === 'active' && p.alive) {
    const c = w.core(p);
    if (dist2(c.x, c.y, ev.x, ev.y) <= CONFIG.buildings.captureRadius ** 2) bonus += CONFIG.events.energyRush.energyPerSec;
  }
  return bonus;
}
