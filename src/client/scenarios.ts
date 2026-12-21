/**
 * Development / QA scenarios (enabled with ?debug=1&scenario=NAME).
 * They only arrange the initial state through the World's public API so the
 * browser tests can reach a mechanic quickly; rules are never bypassed.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import type { World } from '../sim/world.ts';
import type { PickupKind } from '../shared/types.ts';

export function applyScenario(w: World, name: string | null): void {
  if (!name) return;
  const p = w.players[0]!;
  const c = w.core(p);
  const put = (x: number, y: number): void => {
    c.x = c.px = x;
    c.y = c.py = y;
  };
  const enemy = w.players[1]!;
  switch (name) {
    case 'hack': {
      put(1800, 450);
      p.energy = 100;
      const u = w.createUnit('soldier', 1800, 300);
      w.addFollower(enemy, u);
      u.stunUntil = w.tick + secToTicks(30);
      break;
    }
    case 'evolve': {
      put(1800, 450);
      for (let i = 0; i < 9; i++) w.addFollower(p, w.createUnit('worker', 1780 + (i % 3) * 20, 500 + Math.floor(i / 3) * 20));
      w.handleEvolution();
      w.createUnit('worker', 1800, 380).stunUntil = 0;
      break;
    }
    case 'capture': {
      const b = w.buildings.find((x) => x.type === 'factory')!;
      put(b.zx, b.zy);
      break;
    }
    case 'event': {
      put(1800, 450);
      w.nextEventTick = Number.POSITIVE_INFINITY;
      w.arenaEvent = {
        id: 1,
        type: 'supplyDrop',
        x: 1800,
        y: 300,
        phase: 'announce',
        announceTick: w.tick,
        startTick: w.countdownTicks + secToTicks(CONFIG.events.announceSec),
        endTick: w.countdownTicks + secToTicks(CONFIG.events.announceSec + CONFIG.events.supplyDrop.durationSec),
        winner: -1,
        targetId: -1,
        capturer: -1,
        progress: 0,
        contested: false,
        weapon: null,
        buildingId: -1,
      };
      break;
    }
    case 'stress': {
      // Two big armies face to face on the main avenue.
      const q = w.players[1]!;
      put(1800, 520);
      const qc = w.core(q);
      qc.x = qc.px = 1800;
      qc.y = qc.py = 760;
      for (const [pl, y0] of [
        [p, 380],
        [q, 820],
      ] as const) {
        for (let i = 0; i < 110; i++) w.addFollower(pl, w.createUnit(i % 3 === 0 ? 'soldier' : i % 7 === 0 ? 'medic' : 'worker', 1720 + (i % 11) * 16, y0 + Math.floor(i / 11) * 12));
      }
      w.handleEvolution();
      break;
    }
    case 'portal': {
      // Commander + 24 robots right next to a portal.
      const q = w.portals[0];
      if (!q) break;
      put(q.x - 24, q.y); // inside the portal ring: activation starts as soon as the match does
      for (let i = 0; i < 24; i++) w.addFollower(p, w.createUnit(i % 4 === 0 ? 'soldier' : 'worker', q.x - 120 + (i % 6) * 14, q.y - 40 + Math.floor(i / 6) * 14));
      w.handleEvolution();
      break;
    }
    case 'crates': {
      // One pickup of each kind/rarity around the commander.
      put(1800, 450);
      const items: [PickupKind, number, number, number][] = [
        ['crate', 0, 1700, 330],
        ['crate', 1, 1780, 330],
        ['crate', 2, 1860, 330],
        ['crate', 3, 1940, 330],
        ['capsule', 1, 1700, 560],
        ['emp', 2, 1900, 560],
      ];
      for (const [kind, rarity, x, y] of items) w.pickups.push({ id: ++w.pickupSeq, kind, rarity, x, y, expireTick: w.tick + secToTicks(120) });
      w.nextCrateTick = w.nextCapsuleTick = w.tick + secToTicks(300);
      break;
    }
    case 'showcase': {
      // Trailer / cover shot: a big army in the city centre, rivals closing in, loot around.
      put(1800, 1300); // map centre: the camera is not clamped by an edge
      p.megaCharge = CONFIG.mega.max - 1;
      const cls = ['worker', 'soldier', 'guardian', 'hacker', 'medic'] as const;
      for (let i = 0; i < 34; i++) w.addFollower(p, w.createUnit(cls[i % cls.length]!, 1720 + (i % 8) * 22, 1350 + Math.floor(i / 8) * 22));
      for (let k = 1; k < Math.min(3, w.players.length); k++) {
        const q = w.players[k]!;
        const cq = w.core(q);
        cq.x = cq.px = 1800 + (k === 1 ? 330 : -330);
        cq.y = cq.py = 1280;
        for (let i = 0; i < 18; i++) w.addFollower(q, w.createUnit(cls[(i + k) % cls.length]!, cq.x + (i % 6) * 20 - 50, cq.y + Math.floor(i / 6) * 22 - 20));
      }
      w.pickups.push({ id: ++w.pickupSeq, kind: 'crate', rarity: 3, x: 1800, y: 1120, expireTick: w.tick + secToTicks(120) });
      w.pickups.push({ id: ++w.pickupSeq, kind: 'crate', rarity: 2, x: 1660, y: 1480, expireTick: w.tick + secToTicks(120) });
      w.handleEvolution();
      break;
    }
    case 'mega': {
      // Full MEGA PULSE gauge, a pack of enemy robots right next to the commander.
      put(1800, 450);
      p.megaCharge = CONFIG.mega.max;
      for (let i = 0; i < 10; i++) w.addFollower(enemy, w.createUnit('soldier', 1880 + (i % 5) * 16, 420 + Math.floor(i / 5) * 40));
      break;
    }
  }
  w.rebuildGrid();
}
