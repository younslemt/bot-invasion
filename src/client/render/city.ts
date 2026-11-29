/**
 * City art: ground chunks (roads, markings, sidewalks, plazas, parking,
 * shadows, props, lamps) baked lazily into an LRU cache, and pseudo-3D
 * buildings whose roofs shift with camera parallax (classic top-down city
 * look) — walls and roofs are drawn per frame from cached roof textures.
 */
import { Rng } from '../../shared/rng.ts';
import type { CityMap, Solid } from '../../sim/map.ts';
import { rgba, shade } from './palette.ts';

const CHUNK = 512;
const MAX_CHUNKS = 18;
/** Roof displacement per unit of height per unit of distance from screen centre. */
export const PARALLAX = 0.00062;

const ROOF_COLORS: Record<string, string> = {
  tower: '#2B3550',
  industrial: '#3A3F4C',
  residential: '#3B3148',
  warehouse: '#34403F',
  lab: '#2E4049',
  datacenter: '#1F2B3E',
  factory: '#3A3530',
  power: '#2C3A33',
  repair: '#2D3544',
};
const WALL_COLORS: Record<string, string> = {
  tower: '#1A2236',
  industrial: '#25292F',
  residential: '#27202F',
  warehouse: '#1F2828',
  lab: '#1C2930',
  datacenter: '#141C2A',
  factory: '#272320',
  power: '#1C2620',
  repair: '#1D2330',
};
const WINDOW_COLORS = ['#FFD98A', '#8FE9FF', '#FF9BE6', '#B8FFB0'];

interface Chunk {
  canvas: HTMLCanvasElement;
  used: number;
}

export class CityArt {
  private chunks = new Map<string, Chunk>();
  private roofs = new Map<number, HTMLCanvasElement>();
  private windows = new Map<number, { side: number; t: number; f: number; c: string }[]>();
  scale = 1;
  private frame = 0;
  readonly tallSorted: number[];

  constructor(readonly map: CityMap) {
    this.tallSorted = map.solids
      .map((s, i) => ({ s, i }))
      .filter((o) => o.s.tall)
      .sort((a, b) => a.s.height - b.s.height)
      .map((o) => o.i);
  }

  setQuality(scale: number): void {
    if (scale !== this.scale) {
      this.scale = scale;
      this.chunks.clear();
    }
  }

  /** Draw ground chunks covering the view (ctx in world space). */
  drawGround(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
    this.frame++;
    const cx0 = Math.max(0, Math.floor(x0 / CHUNK));
    const cy0 = Math.max(0, Math.floor(y0 / CHUNK));
    const cx1 = Math.min(Math.ceil(this.map.width / CHUNK) - 1, Math.floor(x1 / CHUNK));
    const cy1 = Math.min(Math.ceil(this.map.height / CHUNK) - 1, Math.floor(y1 / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const ch = this.chunk(cx, cy);
        ctx.drawImage(ch.canvas, cx * CHUNK, cy * CHUNK, CHUNK, CHUNK);
      }
    }
  }

  private chunk(cx: number, cy: number): Chunk {
    const key = `${cx},${cy}`;
    let ch = this.chunks.get(key);
    if (ch) {
      ch.used = this.frame;
      return ch;
    }
    if (this.chunks.size >= MAX_CHUNKS) {
      let oldest: string | null = null;
      let ou = Infinity;
      for (const [k, v] of this.chunks) {
        if (v.used < ou) {
          ou = v.used;
          oldest = k;
        }
      }
      if (oldest) this.chunks.delete(oldest);
    }
    const c = document.createElement('canvas');
    c.width = c.height = Math.ceil(CHUNK * this.scale);
    const g = c.getContext('2d')!;
    g.scale(this.scale, this.scale);
    g.translate(-cx * CHUNK, -cy * CHUNK);
    this.paintGround(g, cx * CHUNK, cy * CHUNK);
    ch = { canvas: c, used: this.frame };
    this.chunks.set(key, ch);
    return ch;
  }

  private paintGround(g: CanvasRenderingContext2D, ox: number, oy: number): void {
    const m = this.map;
    const inChunk = (r: { x: number; y: number; w: number; h: number }, pad = 0): boolean =>
      r.x - pad < ox + CHUNK && r.x + r.w + pad > ox && r.y - pad < oy + CHUNK && r.y + r.h + pad > oy;

    // Sidewalk base.
    g.fillStyle = '#1B2130';
    g.fillRect(ox, oy, CHUNK, CHUNK);
    g.strokeStyle = 'rgba(255,255,255,0.035)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = Math.floor(ox / 24) * 24; x < ox + CHUNK; x += 24) {
      g.moveTo(x, oy);
      g.lineTo(x, oy + CHUNK);
    }
    for (let y = Math.floor(oy / 24) * 24; y < oy + CHUNK; y += 24) {
      g.moveTo(ox, y);
      g.lineTo(ox + CHUNK, y);
    }
    g.stroke();

    // Block grounds.
    for (const b of m.blocks) {
      if (!inChunk(b)) continue;
      const inset = 14;
      const r = { x: b.x + inset, y: b.y + inset, w: b.w - inset * 2, h: b.h - inset * 2 };
      if (b.ground === 'plaza') {
        g.fillStyle = '#1D2A33';
        g.fillRect(r.x, r.y, r.w, r.h);
        g.strokeStyle = 'rgba(53,232,255,0.07)';
        g.lineWidth = 2;
        g.beginPath();
        for (let x = r.x; x < r.x + r.w; x += 48) {
          g.moveTo(x, r.y);
          g.lineTo(x + 24, r.y + r.h);
        }
        g.stroke();
        g.strokeStyle = 'rgba(255,79,216,0.12)';
        g.lineWidth = 3;
        g.strokeRect(r.x + 20, r.y + 20, r.w - 40, r.h - 40);
      } else if (b.ground === 'parking') {
        g.fillStyle = '#171B26';
        g.fillRect(r.x, r.y, r.w, r.h);
        g.strokeStyle = 'rgba(230,235,255,0.25)';
        g.lineWidth = 2;
        for (let row = 0; row < 2; row++) {
          const y = b.y + 240 + row * 170;
          for (let i = 0; i <= 8; i++) {
            const x = b.x + 55 + i * 70;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x, y + 60);
            g.stroke();
          }
        }
      } else if (b.ground === 'yard') {
        g.fillStyle = '#1E222B';
        g.fillRect(r.x, r.y, r.w, r.h);
        g.strokeStyle = 'rgba(255,255,255,0.05)';
        g.lineWidth = 1;
        for (let x = r.x; x < r.x + r.w; x += 60) g.strokeRect(x, r.y, 60, r.h);
      } else {
        g.fillStyle = '#20242F';
        g.fillRect(r.x, r.y, r.w, r.h);
      }
    }

    // Roads.
    const rng = new Rng((ox * 7 + oy * 13) | 0);
    for (const rd of m.roads) {
      if (!inChunk(rd)) continue;
      g.fillStyle = '#12151F';
      g.fillRect(rd.x, rd.y, rd.w, rd.h);
    }
    // Asphalt speckle.
    g.fillStyle = 'rgba(255,255,255,0.025)';
    for (let i = 0; i < 260; i++) g.fillRect(ox + rng.range(0, CHUNK), oy + rng.range(0, CHUNK), 2, 2);
    // Curbs.
    for (const rd of m.roads) {
      if (!inChunk(rd, 4)) continue;
      g.fillStyle = '#3A4255';
      if (rd.vertical) {
        g.fillRect(rd.x - 3, rd.y, 3, rd.h);
        g.fillRect(rd.x + rd.w, rd.y, 3, rd.h);
      } else {
        g.fillRect(rd.x, rd.y - 3, rd.w, 3);
        g.fillRect(rd.x, rd.y + rd.h, rd.w, 3);
      }
    }
    // Lane markings (skip intersections).
    for (const rd of m.roads) {
      if (!inChunk(rd)) continue;
      g.save();
      g.beginPath();
      g.rect(rd.x, rd.y, rd.w, rd.h);
      for (const it of m.intersections) g.rect(it.x + it.w, it.y, -it.w, it.h);
      g.clip('evenodd');
      if (rd.main) {
        g.strokeStyle = 'rgba(255,200,60,0.55)';
        g.lineWidth = 3;
        const c = rd.vertical ? rd.x + rd.w / 2 : rd.y + rd.h / 2;
        g.beginPath();
        if (rd.vertical) {
          g.moveTo(c - 4, rd.y);
          g.lineTo(c - 4, rd.y + rd.h);
          g.moveTo(c + 4, rd.y);
          g.lineTo(c + 4, rd.y + rd.h);
        } else {
          g.moveTo(rd.x, c - 4);
          g.lineTo(rd.x + rd.w, c - 4);
          g.moveTo(rd.x, c + 4);
          g.lineTo(rd.x + rd.w, c + 4);
        }
        g.stroke();
      }
      g.strokeStyle = 'rgba(230,235,255,0.32)';
      g.lineWidth = 3;
      g.setLineDash([26, 22]);
      g.beginPath();
      const lanes = rd.main ? [0.25, 0.75] : [0.5];
      for (const f of lanes) {
        if (rd.vertical) {
          g.moveTo(rd.x + rd.w * f, rd.y);
          g.lineTo(rd.x + rd.w * f, rd.y + rd.h);
        } else {
          g.moveTo(rd.x, rd.y + rd.h * f);
          g.lineTo(rd.x + rd.w, rd.y + rd.h * f);
        }
      }
      g.stroke();
      g.setLineDash([]);
      g.restore();
    }
    // Crosswalks.
    g.fillStyle = 'rgba(230,235,255,0.28)';
    for (const it of m.intersections) {
      if (!inChunk(it, 40)) continue;
      for (let i = 8; i < it.w - 8; i += 16) {
        g.fillRect(it.x + i, it.y - 30, 8, 24);
        g.fillRect(it.x + i, it.y + it.h + 6, 8, 24);
      }
      for (let i = 8; i < it.h - 8; i += 16) {
        g.fillRect(it.x - 30, it.y + i, 24, 8);
        g.fillRect(it.x + it.w + 6, it.y + i, 24, 8);
      }
    }
    // Manholes & neon puddles.
    const prng = new Rng(0xbeef);
    for (const rd of m.roads) {
      for (let k = 0; k < 6; k++) {
        const x = rd.x + prng.range(20, rd.w - 20);
        const y = rd.y + prng.range(20, rd.h - 20);
        const kind = prng.int(0, 3);
        if (x < ox - 60 || x > ox + CHUNK + 60 || y < oy - 60 || y > oy + CHUNK + 60) continue;
        if (kind === 0) {
          g.fillStyle = '#262c3a';
          g.beginPath();
          g.arc(x, y, 13, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,0.12)';
          g.lineWidth = 2;
          g.stroke();
        } else {
          const col = ['#FF4FD8', '#35E8FF', '#A78BFA'][kind - 1]!;
          const gr = g.createRadialGradient(x, y, 2, x, y, 44);
          gr.addColorStop(0, rgba(col, 0.22));
          gr.addColorStop(1, rgba(col, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.ellipse(x, y, 52, 26, prng.range(0, 3), 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    // Cables along sidewalks.
    g.strokeStyle = 'rgba(30,36,50,0.9)';
    g.lineWidth = 4;
    for (const b of m.blocks) {
      if (!inChunk(b, 20)) continue;
      g.beginPath();
      g.moveTo(b.x + 6, b.y + 30);
      g.bezierCurveTo(b.x + 6, b.y + b.h * 0.4, b.x + 10, b.y + b.h * 0.6, b.x + 6, b.y + b.h - 30);
      g.stroke();
    }

    // Charging pads & capture zones & spawn hatches.
    for (const pad of m.pads) {
      if (pad.x + pad.r < ox || pad.x - pad.r > ox + CHUNK || pad.y + pad.r < oy || pad.y - pad.r > oy + CHUNK) continue;
      g.fillStyle = 'rgba(20,70,60,0.75)';
      g.beginPath();
      g.arc(pad.x, pad.y, pad.r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(120,255,200,0.5)';
      g.lineWidth = 3;
      g.stroke();
      g.fillStyle = 'rgba(120,255,200,0.45)';
      g.beginPath();
      g.moveTo(pad.x + 6, pad.y - 22);
      g.lineTo(pad.x - 10, pad.y + 4);
      g.lineTo(pad.x, pad.y + 4);
      g.lineTo(pad.x - 5, pad.y + 22);
      g.lineTo(pad.x + 10, pad.y - 4);
      g.lineTo(pad.x, pad.y - 4);
      g.closePath();
      g.fill();
    }
    for (const s of m.sites) {
      g.strokeStyle = 'rgba(255,210,80,0.18)';
      g.lineWidth = 4;
      g.setLineDash([18, 12]);
      g.beginPath();
      g.arc(s.zx, s.zy, 120, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      // Hazard stripes at the zone edge.
      g.fillStyle = 'rgba(255,200,60,0.08)';
      g.beginPath();
      g.arc(s.zx, s.zy, 120, 0, Math.PI * 2);
      g.fill();
    }
    for (const sp of m.spawners) {
      g.fillStyle = '#242a38';
      g.beginPath();
      g.arc(sp.x, sp.y, 16, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(185,198,218,0.25)';
      g.lineWidth = 2;
      g.stroke();
    }

    // Street lamps: light pools + posts.
    for (const l of m.lamps) {
      if (l.x < ox - 140 || l.x > ox + CHUNK + 140 || l.y < oy - 140 || l.y > oy + CHUNK + 140) continue;
      const gr = g.createRadialGradient(l.x, l.y, 4, l.x, l.y, 130);
      gr.addColorStop(0, 'rgba(255,230,170,0.16)');
      gr.addColorStop(1, 'rgba(255,230,170,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(l.x, l.y, 130, 0, Math.PI * 2);
      g.fill();
    }

    // Shadows of everything with height (light from the top-left).
    g.fillStyle = 'rgba(0,0,0,0.42)';
    for (const s of m.solids) {
      const dx = s.height * 0.32;
      const dy = s.height * 0.42;
      if (!inChunk({ x: s.x, y: s.y, w: s.w + dx, h: s.h + dy })) continue;
      g.beginPath();
      g.moveTo(s.x + s.w, s.y);
      g.lineTo(s.x + s.w + dx, s.y + dy);
      g.lineTo(s.x + s.w + dx, s.y + s.h + dy);
      g.lineTo(s.x + dx, s.y + s.h + dy);
      g.lineTo(s.x, s.y + s.h);
      g.lineTo(s.x + s.w, s.y + s.h);
      g.closePath();
      g.fill();
    }
    // Building footprints (base) and low props (mini 3D).
    for (const s of m.solids) {
      if (!inChunk(s, 30)) continue;
      if (s.tall) {
        g.fillStyle = WALL_COLORS[s.style] ?? '#1E2433';
        g.fillRect(s.x, s.y, s.w, s.h);
      } else this.paintProp(g, s);
    }
    for (const l of m.lamps) {
      if (l.x < ox - 20 || l.x > ox + CHUNK + 20 || l.y < oy - 20 || l.y > oy + CHUNK + 20) continue;
      g.fillStyle = '#4A5268';
      g.beginPath();
      g.arc(l.x, l.y, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#FFE6AA';
      g.beginPath();
      g.arc(l.x - 3, l.y - 3, 3, 0, Math.PI * 2);
      g.fill();
    }
  }

  private paintProp(g: CanvasRenderingContext2D, s: Solid): void {
    const lift = s.height * 0.5;
    const tx = s.x - lift * 0.15;
    const ty = s.y - lift * 0.55;
    let top = '#5A6378';
    let side = '#353C4C';
    if (s.style === 'barrier') {
      top = '#E8B330';
      side = '#7A5D18';
    } else if (s.style === 'crate') {
      top = '#8A6A3E';
      side = '#4E3B22';
    } else if (s.style === 'car') {
      top = ['#6B3B78', '#2E5D7A', '#7A3A3A', '#3D6E4F'][s.seed % 4]!;
      side = shade(top, -0.45);
    } else if (s.style === 'planter') {
      top = '#2F5B3A';
      side = '#3B4250';
    } else if (s.style === 'container') {
      top = ['#2E6F8A', '#8A4A2E', '#4A6B2E'][s.seed % 3]!;
      side = shade(top, -0.45);
    } else if (s.style === 'kiosk') {
      top = '#3A2E55';
      side = '#241D36';
    }
    g.fillStyle = side;
    g.fillRect(s.x, s.y, s.w, s.h);
    g.fillRect(tx, ty + s.h, s.w, s.y + s.h - (ty + s.h) + 0.01);
    g.beginPath();
    g.moveTo(s.x, s.y + s.h);
    g.lineTo(tx, ty + s.h);
    g.lineTo(tx + s.w, ty + s.h);
    g.lineTo(s.x + s.w, s.y + s.h);
    g.closePath();
    g.fill();
    g.fillStyle = top;
    g.fillRect(tx, ty, s.w, s.h);
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 1.5;
    g.strokeRect(tx, ty, s.w, s.h);
    if (s.style === 'barrier') {
      g.fillStyle = '#1b1b1b';
      for (let i = 0; i < Math.max(s.w, s.h); i += 12) {
        if (s.w > s.h) g.fillRect(tx + i, ty, 6, s.h);
        else g.fillRect(tx, ty + i, s.w, 6);
      }
    } else if (s.style === 'crate') {
      g.strokeStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.moveTo(tx, ty);
      g.lineTo(tx + s.w, ty + s.h);
      g.moveTo(tx + s.w, ty);
      g.lineTo(tx, ty + s.h);
      g.stroke();
    } else if (s.style === 'car') {
      g.fillStyle = 'rgba(150,220,255,0.35)';
      g.fillRect(tx + s.w * 0.55, ty + 5, s.w * 0.25, s.h - 10);
      g.fillStyle = '#FF5A6E';
      g.fillRect(tx + 1, ty + 3, 3, 6);
      g.fillRect(tx + 1, ty + s.h - 9, 3, 6);
    } else if (s.style === 'planter') {
      g.fillStyle = '#3F7A4A';
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(tx + s.w * (0.25 + (i % 3) * 0.25), ty + s.h * (0.3 + Math.floor(i / 3) * 0.4), Math.min(s.w, s.h) * 0.18, 0, Math.PI * 2);
        g.fill();
      }
    } else if (s.style === 'kiosk') {
      g.fillStyle = '#FF4FD8';
      g.fillRect(tx + 4, ty + s.h - 8, s.w - 8, 4);
    }
  }

  // ------------------------------------------------------------------ buildings

  private roof(i: number, s: Solid): HTMLCanvasElement {
    let c = this.roofs.get(i);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = Math.ceil(s.w);
    c.height = Math.ceil(s.h);
    const g = c.getContext('2d')!;
    const rng = new Rng(s.seed);
    const base = ROOF_COLORS[s.style] ?? '#2B3550';
    const gr = g.createLinearGradient(0, 0, s.w, s.h);
    gr.addColorStop(0, shade(base, 0.12));
    gr.addColorStop(1, shade(base, -0.15));
    g.fillStyle = gr;
    g.fillRect(0, 0, s.w, s.h);
    // Parapet.
    g.strokeStyle = shade(base, 0.3);
    g.lineWidth = 6;
    g.strokeRect(3, 3, s.w - 6, s.h - 6);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 2;
    g.strokeRect(8, 8, s.w - 16, s.h - 16);

    const box = (x: number, y: number, w: number, h: number, col: string): void => {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x + 4, y + 5, w, h);
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    };
    const style = s.style;
    if (style === 'factory' || style === 'power' || style === 'repair') {
      // Strategic roof: big icon plate (ownership band is drawn live).
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(20, 20, s.w - 40, s.h - 40);
      for (let k = 0; k < 4; k++) box(rng.range(20, s.w - 70), rng.range(20, s.h - 70), 40, 30, shade(base, 0.2));
      const cx = s.w / 2;
      const cy = s.h / 2;
      const R = Math.min(s.w, s.h) * 0.24;
      g.fillStyle = 'rgba(10,14,24,0.85)';
      g.beginPath();
      g.arc(cx, cy, R * 1.25, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#FFD25A';
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = '#FFD25A';
      g.strokeStyle = '#FFD25A';
      if (style === 'power') {
        g.beginPath();
        g.moveTo(cx + R * 0.2, cy - R);
        g.lineTo(cx - R * 0.45, cy + R * 0.1);
        g.lineTo(cx, cy + R * 0.1);
        g.lineTo(cx - R * 0.2, cy + R);
        g.lineTo(cx + R * 0.45, cy - R * 0.1);
        g.lineTo(cx, cy - R * 0.1);
        g.closePath();
        g.fill();
      } else if (style === 'repair') {
        g.fillRect(cx - R * 0.75, cy - R * 0.22, R * 1.5, R * 0.44);
        g.fillRect(cx - R * 0.22, cy - R * 0.75, R * 0.44, R * 1.5);
      } else {
        g.lineWidth = R * 0.28;
        g.beginPath();
        g.arc(cx, cy, R * 0.55, 0, Math.PI * 2);
        g.stroke();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          g.fillRect(cx + Math.cos(a) * R * 0.85 - R * 0.13, cy + Math.sin(a) * R * 0.85 - R * 0.13, R * 0.26, R * 0.26);
        }
      }
      if (style === 'power') {
        // Cooling towers.
        for (const [fx, fy] of [
          [0.18, 0.25],
          [0.82, 0.25],
        ]) {
          g.fillStyle = '#3F5048';
          g.beginPath();
          g.arc(s.w * fx!, s.h * fy!, 30, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#16201B';
          g.beginPath();
          g.arc(s.w * fx!, s.h * fy!, 20, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (style === 'datacenter') {
      g.fillStyle = '#0E1522';
      for (let y = 18; y < s.h - 30; y += 34) {
        for (let x = 18; x < s.w - 40; x += 46) {
          box(x, y, 36, 24, '#1B2A40');
          g.fillStyle = rng.chance(0.5) ? '#35E8FF' : '#8CFF5A';
          g.fillRect(x + 4, y + 18, 4, 3);
        }
      }
    } else if (style === 'tower' && s.w > 140 && s.h > 140 && rng.chance(0.5)) {
      // Helipad.
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(s.w / 2, s.h / 2, Math.min(s.w, s.h) * 0.3, 0, Math.PI * 2);
      g.stroke();
      g.font = `900 ${Math.round(Math.min(s.w, s.h) * 0.3)}px system-ui,sans-serif`;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('H', s.w / 2, s.h / 2);
    } else {
      // Generic rooftop clutter: AC units, vents, pipes, solar panels.
      const n = Math.floor((s.w * s.h) / 9000) + 2;
      for (let k = 0; k < n; k++) {
        const w = rng.range(24, 52);
        const h = rng.range(18, 40);
        box(rng.range(14, s.w - w - 14), rng.range(14, s.h - h - 14), w, h, shade(base, rng.range(-0.1, 0.25)));
      }
      if (rng.chance(0.6)) {
        g.fillStyle = '#1C3550';
        const px = rng.range(16, Math.max(17, s.w - 110));
        const py = rng.range(16, Math.max(17, s.h - 70));
        for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(px + i * 24, py + j * 28, 20, 24);
      }
      g.strokeStyle = '#59627A';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(12, s.h * rng.range(0.3, 0.7));
      g.lineTo(s.w - 12, s.h * rng.range(0.3, 0.7));
      g.stroke();
      // Vents (fans).
      for (let k = 0; k < 2; k++) {
        const vx = rng.range(30, s.w - 30);
        const vy = rng.range(30, s.h - 30);
        g.fillStyle = '#3B4356';
        g.beginPath();
        g.arc(vx, vy, 13, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#1a1f2b';
        g.lineWidth = 2;
        for (let a = 0; a < 3; a++) {
          g.beginPath();
          g.moveTo(vx, vy);
          g.lineTo(vx + Math.cos(a * 2.1) * 11, vy + Math.sin(a * 2.1) * 11);
          g.stroke();
        }
      }
    }
    // Neon sign along one edge.
    if (s.sign) {
      const sg = s.sign;
      const size = 18;
      g.font = `900 ${size}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = sg.color;
      g.shadowBlur = 14;
      g.fillStyle = sg.color;
      if (sg.side === 'n') g.fillText(sg.text, s.w / 2, 22);
      else if (sg.side === 's') g.fillText(sg.text, s.w / 2, s.h - 22);
      else {
        g.save();
        g.translate(sg.side === 'w' ? 22 : s.w - 22, s.h / 2);
        g.rotate(-Math.PI / 2);
        g.fillText(sg.text, 0, 0);
        g.restore();
      }
      g.shadowBlur = 0;
    }
    this.roofs.set(i, c);
    return c;
  }

  private windowsOf(i: number, s: Solid): { side: number; t: number; f: number; c: string }[] {
    let wins = this.windows.get(i);
    if (wins) return wins;
    const rng = new Rng(s.seed ^ 0x5bd1);
    wins = [];
    const floors = Math.max(2, Math.floor(s.height / 22));
    for (let side = 0; side < 4; side++) {
      const len = side % 2 === 0 ? s.w : s.h;
      const cols = Math.floor(len / 26);
      for (let f = 1; f < floors; f++) {
        for (let k = 0; k < cols; k++) {
          if (rng.chance(0.28)) wins.push({ side, t: (k + 0.5) / cols, f: f / floors, c: rng.pick(WINDOW_COLORS) });
        }
      }
    }
    this.windows.set(i, wins);
    return wins;
  }

  /**
   * Draw building walls + roofs with parallax relative to the camera
   * centre. `fade(i)` returns roof opacity (fades when the local commander
   * is hidden underneath).
   */
  drawBuildings(ctx: CanvasRenderingContext2D, camX: number, camY: number, view: { x0: number; y0: number; x1: number; y1: number }, fade: (s: Solid) => number, owners: Map<number, string>, reduced: boolean): void {
    const solids = this.map.solids;
    for (const i of this.tallSorted) {
      const s = solids[i]!;
      if (s.x > view.x1 + 200 || s.x + s.w < view.x0 - 200 || s.y > view.y1 + 200 || s.y + s.h < view.y0 - 200) continue;
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const ox = (cx - camX) * s.height * PARALLAX;
      const oy = (cy - camY) * s.height * PARALLAX;
      const rx = s.x + ox;
      const ry = s.y + oy;
      const wall = WALL_COLORS[s.style] ?? '#1E2433';
      // Corners: base (b) and roof (r) in order TL, TR, BR, BL.
      const b = [
        [s.x, s.y],
        [s.x + s.w, s.y],
        [s.x + s.w, s.y + s.h],
        [s.x, s.y + s.h],
      ] as const;
      const r = b.map(([x, y]) => [x + ox, y + oy] as const);
      // Sides: 0 top(N), 1 right(E), 2 bottom(S), 3 left(W). Visible when facing the camera.
      const visible = [oy > 0, ox < 0, oy < 0, ox > 0];
      const shades = [0.08, -0.1, -0.22, 0.0];
      const wins = reduced ? [] : this.windowsOf(i, s);
      for (let side = 0; side < 4; side++) {
        if (!visible[side]) continue;
        const a = side;
        const c = (side + 1) % 4;
        ctx.fillStyle = shade(wall, shades[side]!);
        ctx.beginPath();
        ctx.moveTo(b[a]![0], b[a]![1]);
        ctx.lineTo(b[c]![0], b[c]![1]);
        ctx.lineTo(r[c]![0], r[c]![1]);
        ctx.lineTo(r[a]![0], r[a]![1]);
        ctx.closePath();
        ctx.fill();
        // Floor lines.
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.lineWidth = 1;
        const floors = Math.max(2, Math.floor(s.height / 22));
        ctx.beginPath();
        for (let f = 1; f < floors; f++) {
          const k = f / floors;
          ctx.moveTo(b[a]![0] + (r[a]![0] - b[a]![0]) * k, b[a]![1] + (r[a]![1] - b[a]![1]) * k);
          ctx.lineTo(b[c]![0] + (r[c]![0] - b[c]![0]) * k, b[c]![1] + (r[c]![1] - b[c]![1]) * k);
        }
        ctx.stroke();
        // Lit windows.
        for (const wv of wins) {
          if (wv.side !== side) continue;
          const ex = b[a]![0] + (b[c]![0] - b[a]![0]) * wv.t;
          const ey = b[a]![1] + (b[c]![1] - b[a]![1]) * wv.t;
          const x = ex + ox * wv.f;
          const y = ey + oy * wv.f;
          ctx.fillStyle = wv.c;
          ctx.globalAlpha = 0.75;
          ctx.fillRect(x - 3, y - 2, 6, 4);
        }
        ctx.globalAlpha = 1;
      }
      const alpha = fade(s);
      ctx.globalAlpha = alpha;
      ctx.drawImage(this.roof(i, s), rx, ry, s.w, s.h);
      const owner = owners.get(i);
      if (owner) {
        ctx.strokeStyle = owner;
        ctx.lineWidth = 8;
        ctx.strokeRect(rx + 4, ry + 4, s.w - 8, s.h - 8);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Static minimap background (roads, blocks, buildings). */
  minimapBase(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const sx = w / this.map.width;
    const sy = h / this.map.height;
    g.fillStyle = 'rgba(14,20,34,0.92)';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2A3246';
    for (const rd of this.map.roads) g.fillRect(rd.x * sx, rd.y * sy, rd.w * sx, rd.h * sy);
    for (const s of this.map.solids) {
      g.fillStyle = s.tall ? '#4A5572' : '#3A4258';
      g.fillRect(s.x * sx, s.y * sy, Math.max(1, s.w * sx), Math.max(1, s.h * sy));
    }
    return c;
  }
}
