/**
 * Navigation: an automatically generated walkable grid graph (8-connected),
 * pruned to the largest connected component so nothing important is
 * unreachable. Commanders (AI) use A* + string pulling; followers use cheap
 * per-player flow fields toward their commander so large armies route around
 * buildings instead of getting stuck.
 */
import type { StaticWorld } from './collision.ts';

const SQRT2 = Math.SQRT2;

export class NavGrid {
  readonly step = 40;
  readonly cols: number;
  readonly rows: number;
  readonly walk: Uint8Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  /** Flattened adjacency: neighbours of node i are adj[off[i]..off[i+1]). */
  private readonly adj: Int32Array;
  private readonly adjCost: Float32Array;
  private readonly off: Int32Array;
  readonly clearance = 16;
  readonly nodeCount: number;
  readonly walkableCount: number;

  constructor(private readonly world: StaticWorld) {
    const map = world.map;
    this.cols = Math.floor(map.width / this.step);
    this.rows = Math.floor(map.height / this.step);
    const n = this.cols * this.rows;
    this.nodeCount = n;
    this.walk = new Uint8Array(n);
    this.nx = new Float32Array(n);
    this.ny = new Float32Array(n);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const x = (c + 0.5) * this.step;
        const y = (r + 0.5) * this.step;
        this.nx[i] = x;
        this.ny[i] = y;
        this.walk[i] = world.isFree(x, y, this.clearance) ? 1 : 0;
      }
    }
    // Adjacency (8 neighbours, edge must be walkable with clearance).
    const lists: number[][] = Array.from({ length: n }, () => []);
    const costs: number[][] = Array.from({ length: n }, () => []);
    const dirs = [
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, SQRT2],
      [1, -1, SQRT2],
    ] as const;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        if (!this.walk[i]) continue;
        for (const [dc, dr, cost] of dirs) {
          const c2 = c + dc;
          const r2 = r + dr;
          if (c2 < 0 || r2 < 0 || c2 >= this.cols || r2 >= this.rows) continue;
          const j = r2 * this.cols + c2;
          if (!this.walk[j]) continue;
          if (!world.walkable(this.nx[i]!, this.ny[i]!, this.nx[j]!, this.ny[j]!, this.clearance - 4)) continue;
          lists[i]!.push(j);
          costs[i]!.push(cost);
          lists[j]!.push(i);
          costs[j]!.push(cost);
        }
      }
    }
    // Keep only the largest connected component.
    const comp = new Int32Array(n).fill(-1);
    let best = -1;
    let bestSize = 0;
    let cid = 0;
    const stack: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!this.walk[i] || comp[i] !== -1) continue;
      let size = 0;
      stack.push(i);
      comp[i] = cid;
      while (stack.length) {
        const u = stack.pop()!;
        size++;
        for (const v of lists[u]!) {
          if (comp[v] === -1) {
            comp[v] = cid;
            stack.push(v);
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = cid;
      }
      cid++;
    }
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (this.walk[i] && comp[i] !== best) this.walk[i] = 0;
      if (this.walk[i]) total += lists[i]!.length;
    }
    this.walkableCount = bestSize;
    this.off = new Int32Array(n + 1);
    this.adj = new Int32Array(total);
    this.adjCost = new Float32Array(total);
    let k = 0;
    for (let i = 0; i < n; i++) {
      this.off[i] = k;
      if (!this.walk[i]) continue;
      lists[i]!.forEach((j, q) => {
        if (!this.walk[j]) return;
        this.adj[k] = j;
        this.adjCost[k] = costs[i]![q]!;
        k++;
      });
    }
    this.off[n] = k;
  }

  /** Nearest walkable node to a world position (spiral search). */
  nearest(x: number, y: number): number {
    const c0 = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.step)));
    const r0 = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.step)));
    const i0 = r0 * this.cols + c0;
    if (this.walk[i0]) return i0;
    for (let rad = 1; rad < 12; rad++) {
      let best = -1;
      let bd = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const c = c0 + dc;
          const r = r0 + dr;
          if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const i = r * this.cols + c;
          if (!this.walk[i]) continue;
          const d = (this.nx[i]! - x) ** 2 + (this.ny[i]! - y) ** 2;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  neighbours(i: number, fn: (j: number, cost: number) => void): void {
    for (let k = this.off[i]!; k < this.off[i + 1]!; k++) fn(this.adj[k]!, this.adjCost[k]!);
  }

  /** A* path between world points; returns smoothed waypoints (excluding start). */
  findPath(sx: number, sy: number, tx: number, ty: number, pad = 14): { x: number; y: number }[] {
    const s = this.nearest(sx, sy);
    const t = this.nearest(tx, ty);
    if (s < 0 || t < 0) return [{ x: tx, y: ty }];
    if (s === t) return [{ x: tx, y: ty }];
    const n = this.nodeCount;
    const g = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new MinHeap();
    const h = (i: number): number => {
      const dx = Math.abs(this.nx[i]! - this.nx[t]!) / this.step;
      const dy = Math.abs(this.ny[i]! - this.ny[t]!) / this.step;
      return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
    };
    g[s] = 0;
    heap.push(s, h(s));
    let found = false;
    while (heap.size) {
      const u = heap.pop();
      if (u === t) {
        found = true;
        break;
      }
      if (closed[u]) continue;
      closed[u] = 1;
      this.neighbours(u, (v, cost) => {
        const ng = g[u]! + cost;
        if (ng < g[v]!) {
          g[v] = ng;
          came[v] = u;
          heap.push(v, ng + h(v));
        }
      });
    }
    if (!found) return [{ x: tx, y: ty }];
    const nodes: number[] = [];
    for (let u = t; u !== -1; u = came[u]!) nodes.push(u);
    nodes.reverse();
    // String pulling: skip waypoints while a straight walk stays clear.
    const out: { x: number; y: number }[] = [];
    let ax = sx;
    let ay = sy;
    let k = 1;
    while (k < nodes.length) {
      let far = k;
      while (far + 1 < nodes.length && this.world.walkable(ax, ay, this.nx[nodes[far + 1]!]!, this.ny[nodes[far + 1]!]!, pad)) far++;
      const node = nodes[far]!;
      out.push({ x: this.nx[node]!, y: this.ny[node]! });
      ax = this.nx[node]!;
      ay = this.ny[node]!;
      k = far + 1;
    }
    out.push({ x: tx, y: ty });
    return out;
  }

  /** Dijkstra distance field from a world point (followers regroup along it). */
  flowField(tx: number, ty: number, out?: Float32Array): Float32Array {
    const n = this.nodeCount;
    const d = out ?? new Float32Array(n);
    d.fill(Infinity);
    const t = this.nearest(tx, ty);
    if (t < 0) return d;
    const heap = new MinHeap();
    d[t] = 0;
    heap.push(t, 0);
    while (heap.size) {
      const k = heap.peekKey();
      const u = heap.pop();
      if (k > d[u]!) continue;
      this.neighbours(u, (v, cost) => {
        const nd = d[u]! + cost;
        if (nd < d[v]!) {
          d[v] = nd;
          heap.push(v, nd);
        }
      });
    }
    return d;
  }

  /** Next point to walk toward when following a flow field from (x, y). */
  flowStep(field: Float32Array, x: number, y: number): { x: number; y: number } | null {
    const i = this.nearest(x, y);
    if (i < 0) return null;
    let best = i;
    let bd = field[i]!;
    this.neighbours(i, (j) => {
      if (field[j]! < bd) {
        bd = field[j]!;
        best = j;
      }
    });
    if (best === i) return { x: this.nx[i]!, y: this.ny[i]! };
    return { x: this.nx[best]!, y: this.ny[best]! };
  }
}

/** Binary min-heap keyed by float priority (node ids). */
class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  peekKey(): number {
    return this.keys[0]!;
  }

  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! <= key) break;
      ids[i] = ids[p]!;
      keys[i] = keys[p]!;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0]!;
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r]! < keys[l]! ? r : l;
        if (keys[c]! >= lastKey) break;
        ids[i] = ids[c]!;
        keys[i] = keys[c]!;
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}
