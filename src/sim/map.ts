/**
 * "Neon District 7" — the MVP city map.
 *
 * Fixed, hand-structured layout built from code (deterministic): a grid of
 * streets with two main avenues, twelve city blocks with buildings, alleys,
 * a central two-block plaza, a parking lot, and six strategic facilities
 * (2 robot factories, 2 power stations, 2 repair stations). Everything that
 * blocks movement is an axis-aligned "solid"; low barriers block movement
 * but not shots. Rendering reads the same data, so art and collision match.
 */
import { CONFIG } from '../shared/config.ts';
import type { Rect, Vec } from '../shared/math.ts';
import { Rng } from '../shared/rng.ts';
import type { BuildingType } from '../shared/types.ts';

export type BuildingStyle =
  | 'tower'
  | 'industrial'
  | 'lab'
  | 'datacenter'
  | 'warehouse'
  | 'residential'
  | 'factory'
  | 'power'
  | 'repair'
  | 'crate'
  | 'barrier'
  | 'car'
  | 'planter'
  | 'container'
  | 'kiosk';

export interface Solid extends Rect {
  style: BuildingStyle;
  /** Visual height in world units (pseudo-3D). */
  height: number;
  blocksShots: boolean;
  /** True for real buildings (roofs drawn above units). */
  tall: boolean;
  seed: number;
  sign?: { text: string; color: string; side: 'n' | 's' | 'e' | 'w' };
}

export interface Road extends Rect {
  vertical: boolean;
  main: boolean;
}

export type GroundKind = 'concrete' | 'plaza' | 'parking' | 'yard' | 'grass';

export interface Block extends Rect {
  kind: 'dense' | 'facility' | 'plaza' | 'parking' | 'courtyard';
  ground: GroundKind;
}

export interface Pad extends Vec {
  r: number;
}

export interface BuildingSite {
  type: BuildingType;
  solid: number;
  zx: number;
  zy: number;
  name: string;
}

export interface CityMap {
  width: number;
  height: number;
  roads: Road[];
  intersections: Rect[];
  blocks: Block[];
  solids: Solid[];
  pads: Pad[];
  spawners: Vec[];
  playerSpawns: Vec[];
  eventSpots: Vec[];
  sites: BuildingSite[];
  lamps: Vec[];
  terminal: Vec;
}

const NAMES = ['NEXUS', 'VOLTMART', 'R0B0TEL', 'KAIJU', 'CIRCUIT', 'OHM', 'BYTE BAR', 'SYNAPSE', 'GEARHOUSE', 'NEON 7', 'FLUX', 'ARC LAB', 'COG & CO', 'PIXEL', 'DYNAMO', 'HELIX'];
const SIGN_COLORS = ['#FF4FD8', '#35E8FF', '#FFB23E', '#8CFF5A', '#A78BFA', '#FF5A6E'];

export function createCity(): CityMap {
  const W = CONFIG.world.width;
  const H = CONFIG.world.height;
  const rng = new Rng(0xc17e);

  const vRoads = [
    { c: 130, w: 200, main: false },
    { c: 960, w: 170, main: false },
    { c: 1800, w: 240, main: true },
    { c: 2640, w: 170, main: false },
    { c: 3470, w: 200, main: false },
  ];
  const hRoads = [
    { c: 130, w: 200, main: false },
    { c: 930, w: 190, main: true },
    { c: 1670, w: 190, main: true },
    { c: 2470, w: 200, main: false },
  ];

  const roads: Road[] = [];
  for (const v of vRoads) roads.push({ x: v.c - v.w / 2, y: 0, w: v.w, h: H, vertical: true, main: v.main });
  for (const h of hRoads) roads.push({ x: 0, y: h.c - h.w / 2, w: W, h: h.w, vertical: false, main: h.main });
  const intersections: Rect[] = [];
  for (const v of vRoads) for (const h of hRoads) intersections.push({ x: v.c - v.w / 2, y: h.c - h.w / 2, w: v.w, h: h.w });

  const xs: [number, number][] = [];
  for (let i = 0; i < vRoads.length - 1; i++) xs.push([vRoads[i]!.c + vRoads[i]!.w / 2, vRoads[i + 1]!.c - vRoads[i + 1]!.w / 2]);
  const ys: [number, number][] = [];
  for (let i = 0; i < hRoads.length - 1; i++) ys.push([hRoads[i]!.c + hRoads[i]!.w / 2, hRoads[i + 1]!.c - hRoads[i + 1]!.w / 2]);

  const solids: Solid[] = [];
  const blocks: Block[] = [];
  const sites: BuildingSite[] = [];
  let signIdx = 0;

  const addSolid = (r: Rect, style: BuildingStyle, height: number, opts: Partial<Solid> = {}): number => {
    const tall = !['crate', 'barrier', 'car', 'planter', 'container', 'kiosk'].includes(style);
    solids.push({
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.w),
      h: Math.round(r.h),
      style,
      height,
      blocksShots: style !== 'barrier',
      tall,
      seed: rng.int(1, 1e9),
      ...opts,
    });
    return solids.length - 1;
  };
  const sign = (side: 'n' | 's' | 'e' | 'w'): Solid['sign'] => ({
    text: NAMES[signIdx % NAMES.length]!,
    color: SIGN_COLORS[signIdx++ % SIGN_COLORS.length]!,
    side,
  });
  const styles: BuildingStyle[] = ['tower', 'industrial', 'residential', 'warehouse', 'tower', 'lab'];

  // --- block builders -----------------------------------------------------
  const dense = (b: Rect, alley = 86, style?: BuildingStyle): void => {
    // Four buildings around a cross-shaped alley network (shortcuts).
    const m = 18;
    const hw = (b.w - alley) / 2 - m;
    const hh = (b.h - alley) / 2 - m;
    const cells: Rect[] = [
      { x: b.x + m, y: b.y + m, w: hw, h: hh },
      { x: b.x + b.w - m - hw, y: b.y + m, w: hw, h: hh },
      { x: b.x + m, y: b.y + b.h - m - hh, w: hw, h: hh },
      { x: b.x + b.w - m - hw, y: b.y + b.h - m - hh, w: hw, h: hh },
    ];
    const sides: ('n' | 's' | 'e' | 'w')[] = ['n', 'n', 's', 's'];
    cells.forEach((c, i) => {
      const st = style ?? rng.pick(styles);
      addSolid(c, st, rng.range(70, 165), { sign: rng.chance(0.6) ? sign(sides[i]!) : undefined });
    });
    // A crate or two in the alley crossing for cover.
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    addSolid({ x: cx - 14, y: cy - 14, w: 28, h: 28 }, 'crate', 22);
  };

  const courtyard = (b: Rect): void => {
    // L-shaped complex + annex around an open courtyard reachable from two sides.
    const m = 18;
    addSolid({ x: b.x + m, y: b.y + m, w: b.w - 2 * m, h: 170 }, 'industrial', 120, { sign: sign('n') });
    addSolid({ x: b.x + m, y: b.y + m + 170, w: 180, h: b.h - 2 * m - 170 - 110 }, 'warehouse', 90);
    addSolid({ x: b.x + b.w - m - 150, y: b.y + b.h - m - 160, w: 150, h: 160 }, 'lab', 110, { sign: sign('s') });
    // Courtyard cover.
    addSolid({ x: b.x + 300, y: b.y + 300, w: 70, h: 32 }, 'container', 30);
    addSolid({ x: b.x + 240, y: b.y + b.h - 120, w: 110, h: 18 }, 'barrier', 12);
  };

  const plaza = (b: Rect, mirror: boolean): void => {
    // Open combat zone with planters (block shots) and low barriers (block moves only).
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const s = mirror ? -1 : 1;
    addSolid({ x: cx - 45 + s * 150, y: cy - 45, w: 90, h: 90 }, 'planter', 26);
    addSolid({ x: cx - 30 - s * 170, y: cy - 150, w: 60, h: 60 }, 'planter', 26);
    addSolid({ x: cx - 30 - s * 170, y: cy + 90, w: 60, h: 60 }, 'planter', 26);
    addSolid({ x: cx - 70, y: b.y + 60, w: 140, h: 16 }, 'barrier', 12);
    addSolid({ x: cx - 70, y: b.y + b.h - 76, w: 140, h: 16 }, 'barrier', 12);
    addSolid({ x: b.x + (mirror ? b.w - 90 : 40), y: cy - 20, w: 50, h: 40 }, 'kiosk', 34);
  };

  const parking = (b: Rect): void => {
    // Abandoned laboratory along the north edge, rows of parked hover-cars.
    const m = 18;
    addSolid({ x: b.x + m, y: b.y + m, w: b.w - 2 * m, h: 150 }, 'lab', 100, { sign: sign('s') });
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 4; i++) {
        if (rng.chance(0.2)) continue;
        addSolid({ x: b.x + 70 + i * 140, y: b.y + 250 + row * 170, w: 72, h: 40 }, 'car', 22);
      }
    }
  };

  const facility = (b: Rect, type: BuildingType, yardSide: 'n' | 's' | 'e' | 'w', name: string): void => {
    const m = 18;
    const depth = 300;
    let r: Rect;
    let zx: number;
    let zy: number;
    if (yardSide === 's') {
      r = { x: b.x + 60, y: b.y + m, w: b.w - 120, h: depth };
      zx = b.x + b.w / 2;
      zy = b.y + m + depth + (b.h - depth - m) / 2;
    } else if (yardSide === 'n') {
      r = { x: b.x + 60, y: b.y + b.h - m - depth, w: b.w - 120, h: depth };
      zx = b.x + b.w / 2;
      zy = b.y + (b.h - depth - m) / 2;
    } else if (yardSide === 'e') {
      r = { x: b.x + m, y: b.y + 60, w: depth, h: b.h - 120 };
      zx = b.x + m + depth + (b.w - depth - m) / 2;
      zy = b.y + b.h / 2;
    } else {
      r = { x: b.x + b.w - m - depth, y: b.y + 60, w: depth, h: b.h - 120 };
      zx = b.x + (b.w - depth - m) / 2;
      zy = b.y + b.h / 2;
    }
    const idx = addSolid(r, type, type === 'power' ? 150 : 120);
    sites.push({ type, solid: idx, zx: Math.round(zx), zy: Math.round(zy), name });
    // Side crates in the yard (cover while capturing).
    const vertical = yardSide === 'n' || yardSide === 's';
    for (const s of [-1, 1]) {
      const ox = vertical ? s * 175 : 0;
      const oy = vertical ? 0 : s * 175;
      addSolid({ x: zx + ox - 16, y: zy + oy - 16, w: 32, h: 32 }, 'crate', 22);
    }
  };

  // --- assemble the district ----------------------------------------------
  const B = (cx: number, cy: number): Rect => ({ x: xs[cx]![0], y: ys[cy]![0], w: xs[cx]![1] - xs[cx]![0], h: ys[cy]![1] - ys[cy]![0] });
  const plan: [number, number, Block['kind'], Block['ground'], () => void][] = [
    [0, 0, 'dense', 'concrete', () => dense(B(0, 0))],
    [1, 0, 'facility', 'yard', () => facility(B(1, 0), 'factory', 's', 'FACTORY A')],
    [2, 0, 'facility', 'yard', () => facility(B(2, 0), 'power', 's', 'POWER NORTH')],
    [3, 0, 'courtyard', 'concrete', () => courtyard(B(3, 0))],
    [0, 1, 'facility', 'yard', () => facility(B(0, 1), 'repair', 'e', 'REPAIR WEST')],
    [1, 1, 'plaza', 'plaza', () => plaza(B(1, 1), false)],
    [2, 1, 'plaza', 'plaza', () => plaza(B(2, 1), true)],
    [3, 1, 'facility', 'yard', () => facility(B(3, 1), 'repair', 'w', 'REPAIR EAST')],
    [0, 2, 'dense', 'concrete', () => dense(B(0, 2), 86, 'datacenter')],
    [1, 2, 'facility', 'yard', () => facility(B(1, 2), 'power', 'n', 'POWER SOUTH')],
    [2, 2, 'facility', 'yard', () => facility(B(2, 2), 'factory', 'n', 'FACTORY B')],
    [3, 2, 'parking', 'parking', () => parking(B(3, 2))],
  ];
  for (const [cx, cy, kind, ground, build] of plan) {
    blocks.push({ ...B(cx, cy), kind, ground });
    build();
  }

  // Street furniture: barriers and crates on the sidewalks of side streets (never full width).
  const streetProps: [number, number, number, number, BuildingStyle][] = [
    [960 - 70, 520, 22, 70, 'barrier'],
    [2640 + 48, 1300, 22, 70, 'barrier'],
    [520, 930 - 80, 28, 28, 'crate'],
    [3060, 1670 + 52, 28, 28, 'crate'],
    [1380, 2470 - 80, 60, 30, 'container'],
    [2200, 130 + 50, 60, 30, 'container'],
    [130 + 60, 1950, 28, 28, 'crate'],
    [3470 - 88, 700, 28, 28, 'crate'],
  ];
  for (const [x, y, w, h, st] of streetProps) addSolid({ x, y, w, h }, st, st === 'barrier' ? 12 : 24);

  // Energy charging points on four intersections; the two main avenue crossings stay open arenas.
  const pads: Pad[] = [
    { x: 960, y: 930, r: 62 },
    { x: 2640, y: 930, r: 62 },
    { x: 960, y: 1670, r: 62 },
    { x: 2640, y: 1670, r: 62 },
  ];

  // Neutral spawn points along the street network.
  const spawners: Vec[] = [];
  for (const v of vRoads) for (let i = 0; i < ys.length; i++) spawners.push({ x: v.c, y: (ys[i]![0] + ys[i]![1]) / 2 });
  for (const h of hRoads) for (let i = 0; i < xs.length; i++) spawners.push({ x: (xs[i]![0] + xs[i]![1]) / 2, y: h.c });

  const playerSpawns: Vec[] = [
    { x: 130, y: 130 },
    { x: 3470, y: 2470 },
    { x: 3470, y: 130 },
    { x: 130, y: 2470 },
    { x: 1800, y: 130 },
    { x: 1800, y: 2470 },
    { x: 130, y: 1300 },
    { x: 3470, y: 1300 },
  ];

  const plazaL = B(1, 1);
  const plazaR = B(2, 1);
  const terminal = { x: 1800, y: (plazaL.y + plazaL.y + plazaL.h) / 2 };
  const eventSpots: Vec[] = [
    { x: plazaL.x + plazaL.w / 2, y: plazaL.y + plazaL.h / 2 },
    { x: plazaR.x + plazaR.w / 2, y: plazaR.y + plazaR.h / 2 },
    { x: 1800, y: 930 },
    { x: 1800, y: 1670 },
    { x: 960, y: 130 },
    { x: 2640, y: 2470 },
    { x: 3470, y: 930 },
    { x: 130, y: 1670 },
    { x: xs[3]![0] + 300, y: ys[2]![0] + 330 },
  ];

  const lamps: Vec[] = [];
  for (const it of intersections) {
    lamps.push({ x: it.x - 14, y: it.y - 14 });
    lamps.push({ x: it.x + it.w + 14, y: it.y + it.h + 14 });
  }

  return { width: W, height: H, roads, intersections, blocks, solids, pads, spawners, playerSpawns, eventSpots, sites, lamps, terminal };
}
