/**
 * Development / QA scenarios (enabled with ?debug=1&scenario=NAME).
 * They only arrange the initial state through the World's public API so the
 * browser tests can reach a mechanic quickly; rules are never bypassed.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import type { World } from '../sim/world.ts';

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
  }
  w.rebuildGrid();
}
