import { CONFIG } from '../shared/config.ts';
import type { Rect, Vec } from '../shared/math.ts';

export interface Pad extends Vec {
  r: number;
}

export interface ArenaLayout {
  width: number;
  height: number;
  obstacles: Rect[];
  pads: Pad[];
  spawners: Vec[];
  playerSpawns: Vec[];
  eventNodes: Vec[];
}

/**
 * MVP arena: "Motherboard Alpha", a futuristic circuit board.
 * Fully 4-fold symmetric so no spawn is advantaged. The centre holds an
 * energy pad guarded by four chips (strategic but exposed), corners hold
 * secondary pads, and neutral spawners ring the board to keep players moving.
 */
export function createArena(): ArenaLayout {
  const W = CONFIG.arena.width;
  const H = CONFIG.arena.height;
  const cx = W / 2;
  const cy = H / 2;

  const obstacles: Rect[] = [];
  const sym = (x: number, y: number, w: number, h: number): void => {
    // Mirror a rect defined in the top-left quadrant into the 4 quadrants.
    obstacles.push({ x, y, w, h });
    obstacles.push({ x: W - x - w, y, w, h });
    obstacles.push({ x, y: H - y - h, w, h });
    obstacles.push({ x: W - x - w, y: H - y - h, w, h });
  };

  // Chips guarding the centre (gaps on the axes).
  sym(cx - 250, cy - 250, 150, 90);
  sym(cx - 250, cy - 160, 90, 60);
  // Capacitor banks mid-quadrant.
  sym(380, 760, 60, 150);
  sym(760, 380, 150, 60);
  // Small resistors near the edges.
  sym(180, 520, 90, 34);
  sym(520, 180, 34, 90);
  // RAM sticks between corner pad and centre.
  sym(700, 700, 110, 34);

  const pads: Pad[] = [
    { x: cx, y: cy, r: 92 },
    { x: 420, y: 420, r: 68 },
    { x: W - 420, y: 420, r: 68 },
    { x: 420, y: H - 420, r: 68 },
    { x: W - 420, y: H - 420, r: 68 },
  ];

  const spawners: Vec[] = [];
  const ringR = 760;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    spawners.push({ x: cx + Math.cos(a) * ringR, y: cy + Math.sin(a) * ringR });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    spawners.push({ x: cx + Math.cos(a) * 420, y: cy + Math.sin(a) * 420 });
  }

  const playerSpawns: Vec[] = [
    { x: cx, y: 230 },
    { x: W - 230, y: cy },
    { x: cx, y: H - 230 },
    { x: 230, y: cy },
    { x: 330, y: 330 },
    { x: W - 330, y: 330 },
    { x: W - 330, y: H - 330 },
    { x: 330, y: H - 330 },
  ];

  const eventNodes: Vec[] = [
    { x: cx, y: cy - 520 },
    { x: cx + 520, y: cy },
    { x: cx, y: cy + 520 },
    { x: cx - 520, y: cy },
    { x: 620, y: 620 },
    { x: W - 620, y: 620 },
    { x: 620, y: H - 620 },
    { x: W - 620, y: H - 620 },
  ];

  return { width: W, height: H, obstacles, pads, spawners, playerSpawns, eventNodes };
}
