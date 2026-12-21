/**
 * Real combat: weapons, pooled projectiles, damage, shields, guardian
 * protection, EMP, destruction, autonomous soldiers/escorts and medics.
 * Projectiles collide with buildings and props (raycast per tick) and with
 * enemy units (swept segment vs circle). Neutral robots are never damaged.
 */
import { CONFIG, DT, secToTicks, type WeaponId } from '../shared/config.ts';
import { angleDiff, dist2, segmentCircle } from '../shared/math.ts';
import { NEUTRAL, type Player, type Unit } from '../shared/types.ts';
import type { World } from './world.ts';
import { interruptHack, cancelHack } from './hacking.ts';
import { onCommanderKilled } from './events.ts';
import { buffActive } from './chaos.ts';
import { DIFFICULTY_PROFILES } from '../ai/difficulty.ts';
import { addMega } from './mega.ts';

export function stepCombat(w: World): void {
  commanderFire(w);
  unitBehaviours(w);
  stepProjectiles(w);
}

/** Spawn the bolts of one trigger pull. Returns false if the muzzle is inside a wall. */
export function fireWeapon(w: World, owner: number, shooter: Unit, weapon: WeaponId, angle: number, dmgMult: number): boolean {
  const spec = CONFIG.weapons[weapon];
  const ttl = Math.ceil((spec.range / spec.speed) * CONFIG.tickRate);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const muzzle = shooter.radius + 6;
  const mx = shooter.x + cos * muzzle;
  const my = shooter.y + sin * muzzle;
  if (w.statics.raycast(shooter.x, shooter.y, mx, my, true) < 1) {
    w.events.push({ t: 'impact', x: mx, y: my, weapon, owner, unitHit: false });
    return false;
  }
  for (let k = 0; k < spec.count; k++) {
    const mid = (spec.count - 1) / 2;
    const a = angle + (k - mid) * spec.fan + (spec.spread > 0 ? w.rng.range(-spec.spread, spec.spread) : 0);
    const off = (k - mid) * spec.gap;
    const pr = allocProjectile(w);
    if (!pr) break;
    pr.active = true;
    pr.owner = owner;
    pr.weapon = weapon;
    pr.x = pr.px = mx - sin * off;
    pr.y = pr.py = my + cos * off;
    pr.vx = Math.cos(a) * spec.speed;
    pr.vy = Math.sin(a) * spec.speed;
    pr.dmg = spec.dmg * dmgMult;
    pr.dieTick = w.tick + ttl;
    pr.splash = spec.splash;
    pr.emp = spec.empStunSec;
  }
  w.events.push({ t: 'shot', player: owner, unit: shooter.id, weapon, x: mx, y: my, angle });
  return true;
}

function allocProjectile(w: World): World['projectiles'][number] | null {
  const pool = w.projectiles;
  for (let i = 0; i < pool.length; i++) {
    const idx = (w.projCursor + i) % pool.length;
    if (!pool[idx]!.active) {
      w.projCursor = (idx + 1) % pool.length;
      return pool[idx]!;
    }
  }
  return null;
}

/**
 * Auto-aim for the mobile FIRE button: the closest valid enemy (commander
 * slightly preferred, damaged robots preferred) within weapon range and line
 * of sight — never through buildings. Sticky: keeps its target while valid
 * unless another is clearly better, so the turret doesn't jitter.
 */
export function autoTarget(w: World, p: Player, c: Unit): Unit | null {
  const range = CONFIG.weapons[w.weaponsOf(p)[0] ?? 'pulse'].range;
  const score = (u: Unit): number => Math.sqrt(dist2(c.x, c.y, u.x, u.y)) - (u.role === 'commander' ? 60 : 0) - (1 - u.hp / u.maxHp) * 50;
  const valid = (u: Unit | undefined): u is Unit =>
    !!u && u.active && u.owner !== NEUTRAL && u.owner !== p.id && u.role !== 'dead' && u.role !== 'neutral' && dist2(c.x, c.y, u.x, u.y) <= range * range && !w.isShielded(w.players[u.owner]!) && w.statics.lineOfSight(c.x, c.y, u.x, u.y);
  const cur = p.autoTargetId >= 0 ? w.unit(p.autoTargetId) : undefined;
  let best: Unit | null = valid(cur) ? cur : null;
  let bs = best ? score(best) - 40 : Infinity;
  w.grid.query(c.x, c.y, range, (u) => {
    if (u === best || !valid(u)) return;
    const s = score(u);
    if (s < bs) {
      bs = s;
      best = u;
    }
  });
  const b = best as Unit | null;
  p.autoTargetId = b ? b.id : -1;
  return b;
}

/**
 * Soft aim assist for touch screens. Identical rule for every commander whose
 * player enabled it (AIs never do): within a narrow cone around the aim, the
 * shot bends PART of the way toward the nearest visible enemy. It never fires
 * by itself and never reaches targets outside the cone, so aiming still matters.
 */
export function assistedAngle(w: World, p: Player, c: Unit, angle: number, range: number): number {
  const A = CONFIG.aimAssist;
  let best: Unit | null = null;
  let bs = Infinity;
  w.grid.query(c.x, c.y, range, (u, d2) => {
    if (!u.active || u.owner === NEUTRAL || u.owner === p.id || u.role === 'dead' || u.role === 'neutral') return;
    const da = Math.abs(angleDiff(angle, Math.atan2(u.y - c.y, u.x - c.x)));
    if (da > A.coneRad) return;
    const s = da * 400 + Math.sqrt(d2) * 0.3 - (u.role === 'commander' ? 40 : 0);
    if (s < bs && w.statics.lineOfSight(c.x, c.y, u.x, u.y)) {
      bs = s;
      best = u;
    }
  });
  const b = best as Unit | null;
  if (!b) return angle;
  const target = Math.atan2(b.y - c.y, b.x - c.x);
  return angle + angleDiff(angle, target) * A.strength;
}

function commanderFire(w: World): void {
  for (const p of w.players) {
    if (!p.alive || !p.input.fire || p.hackTarget >= 0) continue;
    const c = w.core(p);
    if (w.isStunned(c)) continue;
    const mult = w.tierSpec(p).dmgMult;
    for (const wid of w.weaponsOf(p)) {
      const ready = p.weaponReady[wid] ?? 0;
      if (w.tick < ready) continue;
      const angle = p.input.assist && !p.isAI ? assistedAngle(w, p, c, p.aimAngle, CONFIG.weapons[wid].range) : p.aimAngle;
      const E = CONFIG.chaos.effects;
      fireWeapon(w, p.id, c, wid, angle, mult * (buffActive(w, p, 'overdrive') ? E.overdriveDmgMult : 1));
      const cd = CONFIG.weapons[wid].cooldownSec * (buffActive(w, p, 'rapid') ? E.rapidCooldownMult : 1);
      p.weaponReady[wid] = w.tick + Math.max(1, secToTicks(cd));
      p.lastFireTick = w.tick;
    }
  }
}

/** Target priority for autonomous shooters (lower score = better). */
function targetScore(w: World, me: Unit, t: Unit, owner: Player): number {
  const d = Math.sqrt(dist2(me.x, me.y, t.x, t.y));
  let s = d;
  if (t.role === 'commander') {
    s -= 80;
    const tp = w.players[t.owner]!;
    // An enemy commander hacking one of our units is the top threat.
    if (tp.hackTarget >= 0) {
      const ht = w.unit(tp.hackTarget);
      if (ht && ht.owner === owner.id) s -= 260;
    }
  }
  s -= (1 - t.hp / t.maxHp) * 70;
  if (t.cls === 'medic') s -= 25;
  return s;
}

function unitBehaviours(w: World): void {
  const interval = CONFIG.units.targetIntervalTicks;
  for (const p of w.players) {
    const mult = w.tierSpec(p).dmgMult;
    for (let s = 0; s < p.followerCount; s++) {
      const u = w.unit(p.followers[s]!)!;
      if (w.isStunned(u)) continue;
      if (u.cls === 'medic') {
        medic(w, p, u);
        continue;
      }
      const weapon: WeaponId | null = CONFIG.classes[u.cls].weapon ?? (u.armed ? 'unit' : null);
      if (!weapon) continue;
      const spec = CONFIG.weapons[weapon];
      const range = spec.range;
      // Acquire / refresh target.
      if ((w.tick + u.id) % interval === 0 || u.targetId >= 0) {
        const cur = u.targetId >= 0 ? w.unit(u.targetId) : undefined;
        const valid = cur && cur.active && cur.owner !== NEUTRAL && cur.owner !== p.id && dist2(u.x, u.y, cur.x, cur.y) <= (range * 1.1) ** 2;
        if (!valid || (w.tick + u.id) % interval === 0) {
          let best: Unit | null = null;
          let bs = Infinity;
          w.grid.query(u.x, u.y, range, (t) => {
            if (!t.active || t.owner === NEUTRAL || t.owner === p.id || t.role === 'dead') return;
            if (w.graceProtects(p, t.owner)) return;
            const sc = targetScore(w, u, t, p);
            if (sc < bs && w.statics.lineOfSight(u.x, u.y, t.x, t.y)) {
              bs = sc;
              best = t;
            }
          });
          u.targetId = best ? (best as Unit).id : -1;
        }
      }
      if (u.targetId < 0) continue;
      const t = w.unit(u.targetId);
      if (!t || !t.active || t.owner === p.id || t.owner === NEUTRAL) {
        u.targetId = -1;
        continue;
      }
      const d = Math.sqrt(dist2(u.x, u.y, t.x, t.y));
      const lead = d / spec.speed;
      const ang = Math.atan2(t.y + t.vy * lead - u.y, t.x + t.vx * lead - u.x);
      u.aim = ang;
      if (w.tick < u.fireReadyAt) continue;
      const clsMult = u.cls === 'soldier' ? CONFIG.units.soldierDmgMult : u.cls === 'golden' ? 1 : CONFIG.units.escortDmgMult;
      fireWeapon(w, p.id, u, weapon, ang, mult * clsMult);
      // Stagger fire so a squad doesn't volley in lockstep.
      u.fireReadyAt = w.tick + secToTicks(spec.cooldownSec) + ((u.id * 7) % 5);
    }
  }
}

function medic(w: World, p: Player, u: Unit): void {
  const r = CONFIG.medic.radius;
  if ((w.tick + u.id) % 10 === 0) {
    let best: Unit | null = null;
    let bf = 0.999;
    w.grid.query(u.x, u.y, r, (t) => {
      if (t.owner !== p.id || !t.active || t === u) return;
      const f = t.hp / t.maxHp;
      if (f < bf) {
        bf = f;
        best = t;
      }
    });
    u.healId = best ? (best as Unit).id : -1;
  }
  if (u.healId < 0) return;
  const t = w.unit(u.healId);
  if (!t || !t.active || t.owner !== p.id || dist2(u.x, u.y, t.x, t.y) > (r * 1.2) ** 2 || t.hp >= t.maxHp) {
    u.healId = -1;
    return;
  }
  t.hp = Math.min(t.maxHp, t.hp + CONFIG.medic.healPerSec * DT);
  u.aim = Math.atan2(t.y - u.y, t.x - u.x);
}

/** Damage reduction from the owner's guardians around a unit. */
export function guardianCover(w: World, t: Unit): number {
  const g = CONFIG.guardian;
  let n = 0;
  w.grid.query(t.x, t.y, g.auraRadius, (o) => {
    if (o !== t && o.cls === 'guardian' && o.owner === t.owner && o.active) n++;
  });
  return Math.min(g.dmgReductionMax, n * g.dmgReductionPer);
}

/** Apply damage; returns true if the hit was absorbed by a valid target. */
export function damageUnit(w: World, t: Unit, amount: number, by: number): boolean {
  if (!t.active || t.owner === NEUTRAL || t.role === 'dead') return false;
  if (!CONFIG.friendlyFire && t.owner === by) return false;
  const op = w.players[t.owner]!;
  if (w.isShielded(op)) {
    if (w.tick % 6 === 0) w.events.push({ t: 'blocked', player: op.id, x: t.x, y: t.y });
    return true;
  }
  let red = guardianCover(w, t);
  if (t.role === 'commander') red += w.tierSpec(op).armor;
  // First level only: AI seats hit human seats softer (factor 1 on every other level).
  if (by >= 0 && op.humanSeat && !w.players[by]!.humanSeat) amount *= DIFFICULTY_PROFILES[w.difficulty].vsHumanDamageMult;
  const dmg = amount * (1 - Math.min(0.8, red));
  t.hp -= dmg;
  t.lastHitTick = w.tick;
  if (by >= 0) {
    w.players[by]!.stats.damageDealt += dmg;
    addMega(w, w.players[by]!, dmg * CONFIG.mega.perDamage);
  }
  if (t.role === 'commander') {
    op.lastDamageTick = w.tick;
    op.lastDamagedBy = by;
    if (op.hackTarget >= 0) interruptHack(w, op, dmg / t.maxHp);
  }
  if (t.hp <= 0) {
    if (t.role === 'commander') killCommander(w, op, by);
    else destroyFollower(w, t, by);
  }
  return true;
}

export function destroyFollower(w: World, u: Unit, by: number): void {
  const p = w.players[u.owner]!;
  w.removeFollower(p, u);
  p.stats.lost++;
  if (by >= 0) w.players[by]!.stats.destroyed++;
  w.events.push({ t: 'destroyed', unit: u.id, cls: u.cls, owner: p.id, by, x: u.x, y: u.y });
  const cfg = CONFIG.units;
  if (u.cls !== 'golden' && w.rng.chance(cfg.salvageChance)) {
    // Salvage: the wreck reboots as a dazed neutral that anyone nearby can recruit.
    u.hp = Math.max(1, u.maxHp * cfg.salvageHpFrac);
    w.makeNeutral(u, secToTicks(cfg.salvageStunSec), u.vx * 0.2, u.vy * 0.2);
    return;
  }
  u.role = 'dead';
  u.active = false;
}

/** Commander destroyed: part of the army scatters as neutrals, respawn after a delay. */
export function killCommander(w: World, p: Player, by: number): void {
  if (!p.alive) return;
  const c = w.core(p);
  const lost = Math.floor(p.followerCount * CONFIG.commander.deathLossFraction);
  const stun = secToTicks(CONFIG.commander.scatterStunSec);
  for (let i = 0; i < lost; i++) {
    const u = w.unit(p.followers[p.followerCount - 1]!)!;
    w.removeFollower(p, u);
    const ang = Math.atan2(u.y - c.y, u.x - c.x) + w.rng.range(-0.4, 0.4);
    const sp = CONFIG.commander.scatterSpeed * w.rng.range(0.5, 1);
    w.makeNeutral(u, stun, Math.cos(ang) * sp, Math.sin(ang) * sp);
    w.events.push({ t: 'drop', unit: u.id, from: p.id });
  }
  if (p.hackTarget >= 0) cancelHack(w, p, 'interrupted');
  p.alive = false;
  p.respawnAtTick = w.tick + secToTicks(CONFIG.commander.respawnSec);
  p.shieldUntil = 0;
  p.dashUntil = 0;
  p.stats.deaths++;
  p.stats.lost += lost;
  if (by >= 0 && by !== p.id) w.players[by]!.stats.kills++;
  c.active = false;
  c.hp = 0;
  c.vx = c.vy = 0;
  c.changedTick = w.tick;
  w.events.push({ t: 'commanderDown', victim: p.id, by, x: c.x, y: c.y, lost });
  onCommanderKilled(w, p, by);
}

function explode(w: World, x: number, y: number, radius: number, dmg: number, emp: number, owner: number, skip: Unit | null): void {
  w.grid.query(x, y, radius, (u) => {
    if (u === skip || !u.active || u.owner === NEUTRAL || u.owner === owner) return;
    if (owner >= 0 && w.graceProtects(w.players[owner]!, u.owner)) return;
    if (!w.statics.lineOfSight(x, y, u.x, u.y)) return;
    if (emp > 0) {
      const op = w.players[u.owner]!;
      if (!w.isShielded(op)) {
        const dur = u.role === 'commander' ? emp * 0.35 : emp;
        u.stunUntil = Math.max(u.stunUntil, w.tick + secToTicks(dur));
        u.link = -1;
        if (u.role === 'commander' && op.hackTarget >= 0) cancelHack(w, op, 'interrupted');
      }
    }
    if (dmg > 0) damageUnit(w, u, dmg, owner);
  });
}

function stepProjectiles(w: World): void {
  for (const pr of w.projectiles) {
    if (!pr.active) continue;
    const nx = pr.x + pr.vx * DT;
    const ny = pr.y + pr.vy * DT;
    const tWall = w.statics.raycast(pr.x, pr.y, nx, ny, true);
    let hit: Unit | null = null;
    let tHit = tWall;
    const mx = (pr.x + nx) / 2;
    const my = (pr.y + ny) / 2;
    const half = Math.hypot(nx - pr.x, ny - pr.y) / 2 + 30;
    w.grid.query(mx, my, half, (u) => {
      if (!u.active || u.owner === NEUTRAL || u.role === 'dead') return;
      if (!CONFIG.friendlyFire && u.owner === pr.owner) return;
      // Early protection (easier levels): stray AI shots pass through a protected human's army.
      if (pr.owner >= 0 && w.graceProtects(w.players[pr.owner]!, u.owner)) return;
      const t = segmentCircle(pr.x, pr.y, nx, ny, u.x, u.y, u.radius + 2);
      if (t >= 0 && t < tHit) {
        tHit = t;
        hit = u;
      }
    });
    const ix = pr.x + (nx - pr.x) * tHit;
    const iy = pr.y + (ny - pr.y) * tHit;
    const h = hit as Unit | null;
    if (h) {
      damageUnit(w, h, pr.dmg, pr.owner);
      if (pr.splash > 0) explode(w, ix, iy, pr.splash, pr.dmg * CONFIG.splashFalloff, pr.emp, pr.owner, h);
      else if (pr.emp > 0) explode(w, ix, iy, 30, 0, pr.emp, pr.owner, null);
      w.events.push({ t: 'impact', x: ix, y: iy, weapon: pr.weapon, owner: pr.owner, unitHit: true });
      pr.active = false;
      continue;
    }
    if (tWall < 1) {
      if (pr.splash > 0) explode(w, ix, iy, pr.splash, pr.dmg * CONFIG.splashFalloff, pr.emp, pr.owner, null);
      w.events.push({ t: 'impact', x: ix, y: iy, weapon: pr.weapon, owner: pr.owner, unitHit: false });
      pr.active = false;
      continue;
    }
    pr.x = nx;
    pr.y = ny;
    if (w.tick >= pr.dieTick) {
      if (pr.splash > 0) {
        explode(w, pr.x, pr.y, pr.splash, pr.dmg * CONFIG.splashFalloff, pr.emp, pr.owner, null);
        w.events.push({ t: 'impact', x: pr.x, y: pr.y, weapon: pr.weapon, owner: pr.owner, unitHit: false });
      }
      pr.active = false;
    }
  }
}

export { angleDiff };
