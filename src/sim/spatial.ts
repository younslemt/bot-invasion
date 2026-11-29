import type { Unit as Robot } from '../shared/types.ts';

/**
 * Uniform spatial hash grid. Rebuilt every tick (cheap for a few hundred
 * robots) and queried for proximity checks: connection, infection, AI.
 * Keeps those checks O(n * k) instead of O(n^2).
 */
export class SpatialGrid {
  readonly cellSize: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Robot[][];

  constructor(width: number, height: number, cellSize = 64) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(width / cellSize) + 1;
    this.rows = Math.ceil(height / cellSize) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  clear(): void {
    for (const c of this.cells) c.length = 0;
  }

  private index(x: number, y: number): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cellSize)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cellSize)));
    return cy * this.cols + cx;
  }

  insert(r: Robot): void {
    this.cells[this.index(r.x, r.y)]!.push(r);
  }

  /** Calls fn for each robot whose centre is within `radius` of (x, y). */
  query(x: number, y: number, radius: number, fn: (r: Robot, d2: number) => void): void {
    const r2 = radius * radius;
    const minX = Math.max(0, Math.floor((x - radius) / this.cellSize));
    const maxX = Math.min(this.cols - 1, Math.floor((x + radius) / this.cellSize));
    const minY = Math.max(0, Math.floor((y - radius) / this.cellSize));
    const maxY = Math.min(this.rows - 1, Math.floor((y + radius) / this.cellSize));
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const cell = this.cells[cy * this.cols + cx]!;
        for (const r of cell) {
          const dx = r.x - x;
          const dy = r.y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2) fn(r, d2);
        }
      }
    }
  }
}
