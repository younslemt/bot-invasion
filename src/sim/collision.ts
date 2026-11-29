/**
 * Static collision world: buildings and props indexed in a uniform grid.
 * Provides circle-vs-solid resolution, line-of-sight and projectile raycasts.
 */
import { clamp, resolveCircleRect, segmentRect, type Vec } from '../shared/math.ts';
import type { CityMap, Solid } from './map.ts';

export class StaticWorld {
  readonly cell = 128;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  private stamp: Uint32Array;
  private stampId = 1;

  constructor(readonly map: CityMap) {
    this.cols = Math.ceil(map.width / this.cell);
    this.rows = Math.ceil(map.height / this.cell);
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    this.stamp = new Uint32Array(map.solids.length);
    map.solids.forEach((s, i) => {
      const x0 = Math.max(0, Math.floor(s.x / this.cell));
      const x1 = Math.min(this.cols - 1, Math.floor((s.x + s.w) / this.cell));
      const y0 = Math.max(0, Math.floor(s.y / this.cell));
      const y1 = Math.min(this.rows - 1, Math.floor((s.y + s.h) / this.cell));
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) this.cells[cy * this.cols + cx]!.push(i);
    });
  }

  get solids(): Solid[] {
    return this.map.solids;
  }

  private nextStamp(): number {
    this.stampId++;
    if (this.stampId === 0xffffffff) {
      this.stamp.fill(0);
      this.stampId = 1;
    }
    return this.stampId;
  }

  /** Visit each solid whose cell overlaps the box (each solid at most once). */
  forEachIn(x0: number, y0: number, x1: number, y1: number, fn: (s: Solid, i: number) => boolean | void): void {
    const id = this.nextStamp();
    const cx0 = clamp(Math.floor(Math.min(x0, x1) / this.cell), 0, this.cols - 1);
    const cx1 = clamp(Math.floor(Math.max(x0, x1) / this.cell), 0, this.cols - 1);
    const cy0 = clamp(Math.floor(Math.min(y0, y1) / this.cell), 0, this.rows - 1);
    const cy1 = clamp(Math.floor(Math.max(y0, y1) / this.cell), 0, this.rows - 1);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (const i of this.cells[cy * this.cols + cx]!) {
          if (this.stamp[i] === id) continue;
          this.stamp[i] = id;
          if (fn(this.map.solids[i]!, i) === true) return;
        }
      }
    }
  }

  /** Push a circle out of solids and keep it inside the world. Returns true if it collided. */
  resolve(p: Vec, r: number): boolean {
    let hit = false;
    this.forEachIn(p.x - r, p.y - r, p.x + r, p.y + r, (s) => {
      if (resolveCircleRect(p, r, s)) hit = true;
    });
    const nx = clamp(p.x, r, this.map.width - r);
    const ny = clamp(p.y, r, this.map.height - r);
    if (nx !== p.x || ny !== p.y) hit = true;
    p.x = nx;
    p.y = ny;
    return hit;
  }

  /** True if a circle of radius r at (x, y) overlaps nothing. */
  isFree(x: number, y: number, r: number): boolean {
    if (x < r || y < r || x > this.map.width - r || y > this.map.height - r) return false;
    let free = true;
    this.forEachIn(x - r, y - r, x + r, y + r, (s) => {
      if (x > s.x - r && x < s.x + s.w + r && y > s.y - r && y < s.y + s.h + r) {
        free = false;
        return true;
      }
      return false;
    });
    return free;
  }

  /**
   * First hit parameter t∈[0,1] of a segment against solids (inflated by pad),
   * or 1 when clear. `shots` = only solids that block projectiles.
   */
  raycast(x0: number, y0: number, x1: number, y1: number, shots: boolean, pad = 0): number {
    let best = 1;
    this.forEachIn(x0 - pad, y0 - pad, x1 + pad, y1 + pad, (s) => {
      if (shots && !s.blocksShots) return;
      const t = segmentRect(x0, y0, x1, y1, s, pad);
      if (t >= 0 && t < best) best = t;
    });
    return best;
  }

  /** Clear line of sight for shots / hacking. */
  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.raycast(x0, y0, x1, y1, true) >= 1;
  }

  /** Clear straight path for a moving body of radius pad. */
  walkable(x0: number, y0: number, x1: number, y1: number, pad: number): boolean {
    return this.raycast(x0, y0, x1, y1, false, pad) >= 1;
  }
}
