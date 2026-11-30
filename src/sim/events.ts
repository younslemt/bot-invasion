/**
 * Time-limited event manager: announcement + world location + countdown →
 * activation → contest → reward or expiration. Seeded scheduling and
 * placement; locations are weighted away from the leader so events don't
 * systematically feed the strongest. Events never eliminate anyone.
 *
 *  SUPPLY DROP  — first commander to reach the crate gets a special weapon.
 *  GOLDEN ROBOT — an elite neutral that can only be acquired by hacking it.
 *  DATA HEIST   — capture the plaza terminal (contested) for a robot bonus.
 *  ENERGY RUSH  — a power station pours energy into commanders on site.
 *  BOUNTY HUNT  — a dominant leader is marked: their destroyer is rewarded.
 */
import { CONFIG, DT, secToTicks } from '../shared/config.ts';
import { dist2, type Vec } from '../shared/math.ts';
import { NEUTRAL, type ArenaEvent, type ArenaEventType, type Player } from '../shared/types.ts';
import type { World } from './world.ts';
import { presentAt } from './buildings.ts';

function durationOf(type: ArenaEventType): number {
  const e = CONFIG.events;
  return type === 'supplyDrop'
    ? e.supplyDrop.durationSec
    : type === 'goldenRobot'
      ? e.goldenRobot.durationSec
      : type === 'dataHeist'
        ? e.dataHeist.durationSec
        : type === 'energyRush'
          ? e.energyRush.durationSec
          : e.bountyHunt.durationSec;
}

function bountyCandidate(w: World): Player | null {
  const ranked = [...w.players].sort((a, b) => w.score(b) - w.score(a) || a.id - b.id);
  const lead = ranked[0];
  const second = ranked[1];
  if (!lead || !second || !lead.alive) return null;
  return w.score(lead) - w.score(second) >= CONFIG.events.bountyHunt.leadMargin ? lead : null;
}

function farFromLeader(w: World, spots: readonly Vec[]): Vec {
  const lead = w.leader();
  const lc = lead && lead.alive ? w.core(lead) : null;
  return w.rng.weighted(
    spots,
    spots.map((s) => (lc ? Math.pow(Math.sqrt(dist2(s.x, s.y, lc.x, lc.y)) / 400, 2) + 0.3 : 1)),
  );
}

export function stepEvents(w: World): void {
  const ev = w.arenaEvent;
  if (!ev) {
    schedule(w);
    return;
  }
  if (ev.phase === 'announce') {
    if (ev.type === 'bountyHunt') track(w, ev);
    if (w.tick < ev.startTick) return;
    activate(w, ev);
  }
  if (w.arenaEvent !== ev) return;
  updateActive(w, ev);
  if (w.arenaEvent === ev && w.tick >= ev.endTick) expire(w, ev);
}

function schedule(w: World): void {
  const e = CONFIG.events;
  // Guaranteed final objective: the Golden Robot race in the last ~40 s.
  if (!w.finalObjectiveDone && w.tick >= w.finalObjectiveTick && w.endTick - w.tick > secToTicks(e.announceSec + 8)) {
    w.finalObjectiveDone = true;
    start(w, 'goldenRobot', farFromLeader(w, w.map.eventSpots), -1, -1, true);
    return;
  }
  if (w.tick < w.nextEventTick) return;
  if (w.endTick - w.tick < secToTicks(e.noEventLastSec + e.announceSec)) {
    w.nextEventTick = Number.POSITIVE_INFINITY;
    return;
  }
  // Don't start a regular event that would still run when the final objective is due.
  if (!w.finalObjectiveDone && w.tick + secToTicks(e.announceSec + 30) > w.finalObjectiveTick) {
    w.nextEventTick = w.finalObjectiveTick;
    return;
  }
  const types: ArenaEventType[] = ['supplyDrop', 'goldenRobot', 'dataHeist', 'energyRush', 'bountyHunt'];
  const bounty = bountyCandidate(w);
  const weights = types.map((t) => {
    if (t === 'bountyHunt' && !bounty) return 0;
    if (t === 'energyRush' && !w.buildings.some((b) => b.type === 'power')) return 0;
    if (t === w.lastEventType) return 0.15;
    return t === 'bountyHunt' ? 1.6 : 1;
  });
  const type = w.rng.weighted(types, weights);
  let pos: Vec;
  let buildingId = -1;
  let targetId = -1;
  if (type === 'dataHeist') pos = w.map.terminal;
  else if (type === 'energyRush') {
    const powers = w.buildings.filter((b) => b.type === 'power');
    const b = w.rng.pick(powers);
    buildingId = b.id;
    pos = { x: b.zx, y: b.zy };
  } else if (type === 'bountyHunt') {
    const c = w.core(bounty!);
    targetId = bounty!.id;
    pos = { x: c.x, y: c.y };
  } else pos = farFromLeader(w, w.map.eventSpots);
  start(w, type, pos, buildingId, targetId, false);
}

function start(w: World, type: ArenaEventType, pos: Vec, buildingId: number, targetId: number, final: boolean): void {
  const e = CONFIG.events;
  const startTick = w.tick + secToTicks(e.announceSec);
  const dur = final ? Math.min(durationOf(type), (w.endTick - startTick) / CONFIG.tickRate - 2) : durationOf(type);
  const ev: ArenaEvent = {
    id: ++w.eventSeq,
    type,
    x: pos.x,
    y: pos.y,
    phase: 'announce',
    announceTick: w.tick,
    startTick,
    endTick: startTick + secToTicks(dur),
    winner: -1,
    targetId,
    capturer: -1,
    progress: 0,
    contested: false,
    weapon: null,
    buildingId,
  };
  w.arenaEvent = ev;
  w.lastEventType = type;
  w.events.push({ t: 'eventAnnounce', event: ev.id, type, x: ev.x, y: ev.y });
}

function track(w: World, ev: ArenaEvent): void {
  const p = w.players[ev.targetId];
  if (p && p.alive) {
    const c = w.core(p);
    ev.x = c.x;
    ev.y = c.y;
  }
}

function activate(w: World, ev: ArenaEvent): void {
  ev.phase = 'active';
  if (ev.type === 'goldenRobot') {
    const spot = w.freeSpotNear(ev.x, ev.y, 40);
    const g = w.createUnit('golden', spot.x, spot.y);
    g.gx = g.x;
    g.gy = g.y;
    ev.targetId = g.id;
  } else if (ev.type === 'supplyDrop') {
    ev.weapon = w.rng.pick(CONFIG.events.supplyDrop.weapons);
  } else if (ev.type === 'bountyHunt') {
    const p = w.players[ev.targetId];
    if (!p || !p.alive) {
      // Target already down: cancel quietly.
      w.arenaEvent = null;
      w.nextEventTick = w.tick + secToTicks(10);
      return;
    }
    p.bounty = true;
  }
  w.events.push({ t: 'eventStart', event: ev.id, type: ev.type, x: ev.x, y: ev.y });
}

function win(w: World, ev: ArenaEvent, p: Player): void {
  ev.winner = p.id;
  p.stats.eventsWon++;
  w.events.push({ t: 'eventWon', event: ev.id, type: ev.type, player: p.id });
  finish(w, ev);
}

function finish(w: World, ev: ArenaEvent): void {
  if (ev.type === 'bountyHunt') {
    const t = w.players[ev.targetId];
    if (t) t.bounty = false;
  }
  w.arenaEvent = null;
  const e = CONFIG.events;
  const scale = w.finalAssault ? 0.6 : 1;
  w.nextEventTick = w.tick + secToTicks(w.rng.range(e.minGapSec, e.maxGapSec) * scale);
}

function expire(w: World, ev: ArenaEvent): void {
  if (ev.type === 'goldenRobot') {
    const g = w.unit(ev.targetId);
    if (g && g.role === 'neutral') {
      g.role = 'dead';
      g.active = false;
    }
  }
  if (ev.type === 'bountyHunt') {
    const t = w.players[ev.targetId];
    if (t && t.alive) {
      // The marked leader survived: small reward for holding out.
      const c = w.core(t);
      w.spawnFollowersFor(t, CONFIG.events.bountyHunt.survivorRobots, c.x, c.y);
      win(w, ev, t);
      return;
    }
  }
  w.events.push({ t: 'eventExpired', event: ev.id, type: ev.type });
  finish(w, ev);
}

function updateActive(w: World, ev: ArenaEvent): void {
  const e = CONFIG.events;
  switch (ev.type) {
    case 'supplyDrop': {
      const r = e.supplyDrop.pickupRadius;
      let best: Player | null = null;
      let bd = Infinity;
      for (const p of w.players) {
        if (!p.alive) continue;
        const c = w.core(p);
        const d = dist2(c.x, c.y, ev.x, ev.y);
        if (d <= (r + c.radius) ** 2 && (d < bd || (d === bd && best && p.id < best.id))) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        best.weaponOverride = ev.weapon ?? 'rapid';
        best.weaponOverrideUntil = w.tick + secToTicks(e.supplyDrop.rewardSec);
        w.events.push({ t: 'weaponPickup', player: best.id, weapon: best.weaponOverride });
        win(w, ev, best);
      }
      break;
    }
    case 'goldenRobot': {
      const g = w.unit(ev.targetId);
      if (!g || !g.active) {
        w.events.push({ t: 'eventExpired', event: ev.id, type: ev.type });
        finish(w, ev);
        return;
      }
      ev.x = g.x;
      ev.y = g.y;
      if (g.owner !== NEUTRAL) {
        const p = w.players[g.owner]!;
        w.spawnFollowersFor(p, e.goldenRobot.bonusWorkers, g.x, g.y, 'worker');
        p.energy = CONFIG.energy.max;
        win(w, ev, p);
      }
      break;
    }
    case 'dataHeist': {
      const present = presentAt(w, ev.x, ev.y, e.dataHeist.radius);
      ev.contested = present.length > 1;
      if (present.length === 1) {
        const p = present[0]!;
        if (ev.capturer !== p.id && ev.progress > 0) {
          ev.progress = Math.max(0, ev.progress - (DT / e.dataHeist.captureSec) * 1.5);
          if (ev.progress === 0) ev.capturer = p.id;
        } else {
          ev.capturer = p.id;
          ev.progress += DT / e.dataHeist.captureSec;
          if (ev.progress >= 1) {
            w.spawnFollowersFor(p, e.dataHeist.rewardRobots, ev.x, ev.y);
            p.energy = CONFIG.energy.max;
            win(w, ev, p);
          }
        }
      } else if (present.length === 0 && ev.progress > 0) {
        ev.progress = Math.max(0, ev.progress - DT * 0.1);
      }
      break;
    }
    case 'energyRush':
      break;
    case 'bountyHunt':
      track(w, ev);
      break;
  }
}

/** Called by combat when a commander is destroyed. */
export function onCommanderKilled(w: World, victim: Player, by: number): void {
  const ev = w.arenaEvent;
  if (!ev || ev.type !== 'bountyHunt' || ev.phase !== 'active' || ev.targetId !== victim.id) return;
  const hunter = by >= 0 && by !== victim.id ? w.players[by] : undefined;
  if (!hunter) {
    w.events.push({ t: 'eventExpired', event: ev.id, type: ev.type });
    finish(w, ev);
    return;
  }
  if (hunter.alive) {
    const c = w.core(hunter);
    w.spawnFollowersFor(hunter, CONFIG.events.bountyHunt.rewardRobots, c.x, c.y);
  }
  win(w, ev, hunter);
}
