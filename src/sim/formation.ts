import { CONFIG } from '../shared/config.ts';

/**
 * Network topology.
 *
 * Followers occupy slots of a sunflower (phyllotaxis) pattern around the core:
 * compact, evenly spaced and readable at any size. Each slot has a parent —
 * the nearest slot closer to the core, or the core itself (-1). Those
 * parent links are the "energy lines" drawn on screen and the paths that
 * infection chain reactions follow.
 */

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
export const MAX_SLOTS = CONFIG.neutrals.maxRobots;

export const SLOT_X = new Float32Array(MAX_SLOTS);
export const SLOT_Y = new Float32Array(MAX_SLOTS);
export const SLOT_PARENT = new Int16Array(MAX_SLOTS);
/** children[i] = slots whose parent is i. Index MAX_SLOTS stores the core's children. */
export const SLOT_CHILDREN: number[][] = Array.from({ length: MAX_SLOTS + 1 }, () => []);

(function buildSlots(): void {
  const s = CONFIG.robot.slotSpacing;
  const inner = CONFIG.robot.coreRadius + CONFIG.robot.radius + 4;
  for (let i = 0; i < MAX_SLOTS; i++) {
    const r = inner + s * Math.sqrt(i + 0.5) * 1.05;
    const a = i * GOLDEN_ANGLE;
    SLOT_X[i] = Math.cos(a) * r;
    SLOT_Y[i] = Math.sin(a) * r;
  }
  for (let i = 0; i < MAX_SLOTS; i++) {
    const xi = SLOT_X[i]!;
    const yi = SLOT_Y[i]!;
    const ri = Math.hypot(xi, yi);
    let best = -1;
    // Distance to core link, slightly penalised so outer slots chain to neighbours.
    let bestD = ri * 1.35;
    for (let j = 0; j < i; j++) {
      const rj = Math.hypot(SLOT_X[j]!, SLOT_Y[j]!);
      if (rj >= ri) continue;
      const d = Math.hypot(xi - SLOT_X[j]!, yi - SLOT_Y[j]!);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    SLOT_PARENT[i] = best;
    SLOT_CHILDREN[best === -1 ? MAX_SLOTS : best]!.push(i);
  }
})();

export function childrenOfSlot(slot: number): readonly number[] {
  return SLOT_CHILDREN[slot < 0 ? MAX_SLOTS : slot] ?? [];
}
