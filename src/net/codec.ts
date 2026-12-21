/**
 * Snapshot codec.
 *  encodeSnapshot (server): authoritative World → compact, interest-managed
 *  snapshot for one player (units/projectiles near them, all commanders,
 *  buildings, event, relevant presentation events).
 *  applySnapshot (client): writes a snapshot into a mirror World instance so
 *  the existing renderer/HUD work unchanged; keeps px/py for interpolation.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import { NEUTRAL, type GameEvent, type PlayerStats, type Unit } from '../shared/types.ts';
import type { World } from '../sim/world.ts';
import { CLS, EV_TYPES, PHASES, PICKUP_KINDS, WEAPONS, type WireSnapshot } from './protocol.ts';

/** Half-size of the interest area around a player's focus point (world px). */
export const VIEW_HW = 1150;
export const VIEW_HH = 750;

const ROLE_IDX: Record<string, number> = { neutral: 0, follower: 1, commander: 2 };
const ROLES = ['neutral', 'follower', 'commander'] as const;

const near = (x: number, y: number, fx: number, fy: number): boolean => Math.abs(x - fx) <= VIEW_HW && Math.abs(y - fy) <= VIEW_HH;

function eventPos(w: World, e: GameEvent): [number, number] | null {
  switch (e.t) {
    case 'shot':
    case 'impact':
    case 'blocked':
    case 'destroyed':
    case 'commanderDown':
    case 'hackSuccess':
      return [e.x, e.y];
    case 'recruit':
    case 'drop': {
      const u = w.unit(e.unit);
      return u ? [u.x, u.y] : null;
    }
    case 'produce': {
      const b = w.buildings[e.building];
      return b ? [b.zx, b.zy] : null;
    }
    default:
      return null;
  }
}

/** Events worth sending to this player: everything global or local, positional ones only nearby. */
export function filterEvents(w: World, events: readonly GameEvent[], me: number, fx: number, fy: number): GameEvent[] {
  const out: GameEvent[] = [];
  for (const e of events) {
    if (e.t === 'commanderDown' || e.t === 'hackSuccess' || e.t === 'pickup' || e.t === 'pickupSpawn' || e.t === 'teleport' || e.t === 'emp' || e.t === 'megaPulse') {
      out.push(e);
      continue;
    }
    if ('player' in e && e.player === me && e.t !== 'shot') {
      out.push(e);
      continue;
    }
    const pos = eventPos(w, e);
    if (pos) {
      if (near(pos[0], pos[1], fx, fy)) out.push(e);
    } else if (!('player' in e) || e.t === 'evolve' || e.t === 'capture' || e.t === 'shield' || e.t === 'dash' || e.t === 'eventWon') out.push(e);
  }
  return out;
}

export function focusOf(w: World, playerId: number): [number, number] {
  const c = w.core(w.players[playerId]!);
  return [c.x, c.y];
}

export function encodeSnapshot(w: World, me: number, ack: number, events: readonly GameEvent[], withStats: boolean, withRadar: boolean): WireSnapshot {
  const [fx, fy] = focusOf(w, me);
  const tick = w.tick;
  const p = w.players.map((pl) => {
    const c = w.core(pl);
    return [
      pl.alive ? 1 : 0,
      pl.tier,
      Math.round(pl.energy),
      pl.followerCount,
      Math.max(0, pl.shieldUntil - tick),
      Math.max(0, pl.dashUntil - tick),
      pl.hackTarget,
      Math.round(pl.hackProgress * 100),
      Math.round(pl.aimAngle * 100),
      pl.weaponOverride ? WEAPONS.indexOf(pl.weaponOverride) : -1,
      Math.max(0, pl.weaponOverrideUntil - tick),
      pl.bounty ? 1 : 0,
      pl.isAI ? 1 : 0,
      Math.min(99, tick - pl.lastAimTick),
      Math.min(99, tick - pl.lastFireTick),
      Math.ceil(Math.max(0, c.hp)),
      ...pl.buffs.map((b) => Math.max(0, b - tick)),
      pl.portalId,
      pl.portalId >= 0 ? tick - pl.portalStart : 0,
      Math.max(0, pl.portalReadyAt - tick),
      Math.floor(pl.megaCharge),
    ];
  });
  const mp = w.players[me]!;
  const u: number[][] = [];
  for (const x of w.units) {
    if (!x.active || x.role === 'dead') continue;
    if (x.role !== 'commander' && !near(x.x, x.y, fx, fy)) continue;
    let flags = 0;
    if (w.isStunned(x)) flags |= 1;
    if (x.armed) flags |= 2;
    const ext1 = x.role === 'follower' ? x.link : x.role === 'neutral' ? x.connectBy : 0;
    const ext2 = x.role === 'follower' ? x.healId : x.role === 'neutral' ? Math.round(x.connectProgress * 100) : 0;
    u.push([x.id, CLS.indexOf(x.cls) * 3 + ROLE_IDX[x.role]!, x.owner, Math.round(x.x), Math.round(x.y), Math.round(x.angle * 100), Math.round(x.aim * 100), Math.ceil(x.hp), flags, ext1, ext2]);
  }
  const pr: number[][] = [];
  for (const q of w.projectiles) {
    if (q.active && near(q.x, q.y, fx, fy)) pr.push([Math.round(q.x), Math.round(q.y), Math.round(q.vx), Math.round(q.vy), q.owner, WEAPONS.indexOf(q.weapon)]);
  }
  const ev = w.arenaEvent;
  const snap: WireSnapshot = {
    t: 's',
    k: tick,
    ph: PHASES.indexOf(w.phase) as 0 | 1 | 2,
    fa: ((w.finalAssault ? 1 : 0) | (w.overload ? 2 : 0)),
    ack,
    p,
    me: [Math.max(0, mp.shieldReadyAt - tick), Math.max(0, mp.dashReadyAt - tick), Math.max(0, mp.hackReadyAt - tick)],
    u,
    pr,
    b: w.buildings.map((b) => [b.owner, b.capturer, Math.round(b.level * 100), b.contested ? 1 : 0]),
    ev: ev ? [ev.id, EV_TYPES.indexOf(ev.type), Math.round(ev.x), Math.round(ev.y), ev.phase === 'active' ? 1 : 0, ev.startTick, ev.endTick, Math.round(ev.progress * 100), ev.capturer, ev.targetId, ev.contested ? 1 : 0] : null,
    e: filterEvents(w, events, me, fx, fy),
  };
  if (w.pickups.length) snap.pk = w.pickups.map((q) => [q.id, PICKUP_KINDS.indexOf(q.kind), q.rarity, Math.round(q.x), Math.round(q.y), Math.max(0, q.expireTick - tick)]);
  if (withStats) snap.st = w.players.map((pl) => ({ ...pl.stats }));
  if (withRadar) {
    const rd: number[] = [];
    for (const x of w.units) if (x.role === 'follower' && x.active) rd.push(Math.round(x.x / 10), Math.round(x.y / 10), x.owner);
    snap.rd = rd;
  }
  return snap;
}

/** Write a snapshot into the client's mirror World. */
export function applySnapshot(w: World, s: WireSnapshot, me: number): void {
  const tick = s.k;
  w.tick = tick;
  w.phase = PHASES[s.ph]!;
  w.finalAssault = (s.fa & 1) === 1;
  w.overload = (s.fa & 2) === 2;
  w.events.length = 0;

  s.p.forEach((a, i) => {
    const pl = w.players[i];
    if (!pl) return;
    const c = w.core(pl);
    const tier = a[1]!;
    const spec = CONFIG.tiers[tier]!;
    pl.alive = a[0] === 1;
    pl.tier = tier;
    pl.energy = a[2]!;
    pl.followerCount = a[3]!;
    pl.shieldUntil = tick + a[4]!;
    pl.dashUntil = tick + a[5]!;
    pl.hackTarget = a[6]!;
    pl.hackProgress = a[7]! / 100;
    pl.aimAngle = a[8]! / 100;
    pl.weaponOverride = a[9]! >= 0 ? WEAPONS[a[9]!]! : null;
    pl.weaponOverrideUntil = tick + a[10]!;
    pl.bounty = a[11] === 1;
    pl.isAI = a[12] === 1;
    pl.lastAimTick = tick - a[13]!;
    pl.lastFireTick = tick - a[14]!;
    if (c.maxHp !== spec.hp && c.changedTick !== tick) c.changedTick = tick;
    c.maxHp = spec.hp;
    c.radius = spec.radius;
    const hp = a[15]!;
    if (hp < c.hp) c.lastHitTick = tick;
    c.hp = hp;
    c.active = pl.alive;
    pl.followers = [];
    if (a.length >= 24) {
      for (let b = 0; b < pl.buffs.length; b++) pl.buffs[b] = tick + a[16 + b]!;
      pl.portalId = a[21]!;
      pl.portalStart = tick - a[22]!;
      pl.portalReadyAt = tick + a[23]!;
    }
    if (a.length >= 25) pl.megaCharge = a[24]!;
  });
  w.pickups = (s.pk ?? []).map((q) => ({ id: q[0]!, kind: PICKUP_KINDS[q[1]!] ?? 'crate', rarity: q[2]!, x: q[3]!, y: q[4]!, expireTick: tick + q[5]! }));
  const mp = w.players[me];
  if (mp) {
    mp.shieldReadyAt = tick + s.me[0]!;
    mp.dashReadyAt = tick + s.me[1]!;
    mp.hackReadyAt = tick + s.me[2]!;
  }

  const keep = new Set<number>();
  for (const a of s.u) {
    const id = a[0]!;
    const cls = CLS[Math.floor(a[1]! / 3)]!;
    const role = ROLES[a[1]! % 3]!;
    const x = a[3]!;
    const y = a[4]!;
    keep.add(id);
    const fresh = !w.unit(id);
    const u: Unit = w.mirrorUnit(id, cls, x, y);
    if (fresh) {
      u.px = x;
      u.py = y;
      u.bornTick = role === 'commander' ? u.bornTick : tick;
    } else {
      u.px = u.x;
      u.py = u.y;
    }
    const owner = a[2]!;
    if (!fresh && (u.owner !== owner || u.role !== role)) u.changedTick = tick;
    u.cls = cls;
    u.role = role;
    u.owner = role === 'neutral' ? NEUTRAL : owner;
    u.active = true;
    const dx = x - u.px;
    const dy = y - u.py;
    u.vx = dx * 15;
    u.vy = dy * 15;
    u.odo += Math.hypot(dx, dy);
    u.x = x;
    u.y = y;
    u.angle = a[5]! / 100;
    u.aim = a[6]! / 100;
    if (role !== 'commander') {
      const spec = CONFIG.classes[cls];
      if (a[7]! < u.hp && !fresh) u.lastHitTick = tick;
      u.hp = a[7]!;
      u.maxHp = spec.hp;
      u.radius = spec.radius;
    }
    const flags = a[8]!;
    u.stunUntil = flags & 1 ? tick + 3 : 0;
    u.armed = (flags & 2) !== 0;
    u.link = role === 'follower' ? a[9]! : -1;
    u.connectBy = role === 'neutral' ? a[9]! : -1;
    u.healId = role === 'follower' ? a[10]! : -1;
    u.connectProgress = role === 'neutral' ? a[10]! / 100 : 0;
    if (role === 'follower') w.players[owner]?.followers.push(id);
  }
  w.mirrorPrune(keep);

  let i = 0;
  for (const a of s.pr) {
    const q = w.projectiles[i++];
    if (!q) break;
    q.active = true;
    q.x = a[0]!;
    q.y = a[1]!;
    q.vx = a[2]!;
    q.vy = a[3]!;
    q.px = q.x - q.vx / 30;
    q.py = q.y - q.vy / 30;
    q.owner = a[4]!;
    q.weapon = WEAPONS[a[5]!]!;
  }
  for (; i < w.projectiles.length; i++) w.projectiles[i]!.active = false;

  s.b.forEach((a, k) => {
    const b = w.buildings[k];
    if (!b) return;
    b.owner = a[0]!;
    b.capturer = a[1]!;
    b.level = a[2]! / 100;
    b.contested = a[3] === 1;
  });

  if (s.ev) {
    const a = s.ev;
    const cur = w.arenaEvent;
    const ev = cur && cur.id === a[0] ? cur : { id: a[0]!, type: EV_TYPES[a[1]!]!, x: 0, y: 0, phase: 'announce' as 'announce' | 'active', announceTick: tick, startTick: 0, endTick: 0, winner: -1, targetId: -1, capturer: -1, progress: 0, contested: false, weapon: null, buildingId: -1 };
    ev.type = EV_TYPES[a[1]!]!;
    ev.x = a[2]!;
    ev.y = a[3]!;
    ev.phase = a[4] === 1 ? 'active' : 'announce';
    ev.startTick = a[5]!;
    ev.endTick = a[6]!;
    ev.progress = a[7]! / 100;
    ev.capturer = a[8]!;
    ev.targetId = a[9]!;
    ev.contested = a[10] === 1;
    w.arenaEvent = ev;
  } else w.arenaEvent = null;

  if (s.st) s.st.forEach((st: PlayerStats, k) => w.players[k] && Object.assign(w.players[k]!.stats, st));
  if (s.rd) w.radar = s.rd;
  for (const e of s.e) w.events.push(e);
  void secToTicks;
}
