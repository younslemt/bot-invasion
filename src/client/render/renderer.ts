/**
 * Canvas 2D renderer. Reads the simulation state (never mutates it) and
 * interpolates between the last two ticks for smooth motion at any refresh
 * rate — the same technique the online client will use for server snapshots.
 */
import { CONFIG } from '../../shared/config.ts';
import { Rng } from '../../shared/rng.ts';
import type { Player, Robot } from '../../shared/types.ts';
import type { World } from '../../sim/world.ts';
import { SLOT_PARENT, SLOT_X, SLOT_Y } from '../../sim/formation.ts';
import { BG, BOARD, NEUTRAL_BODY, NEUTRAL_EYE, PLAYER_COLORS, PLAYER_COLORS_CB, PLAYER_GLYPHS, rgba, shade } from './palette.ts';
import { getSprite, type EyeState } from './sprites.ts';
import type { Fx } from './fx.ts';

export interface RenderOptions {
  reducedFx: boolean;
  colorblind: boolean;
  localId: number;
  /** Demo/attract mode: camera drifts instead of following a player. */
  demo: boolean;
  youLabel: string;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0;
  private h = 0;
  camX = CONFIG.arena.width / 2;
  camY = CONFIG.arena.height / 2;
  zoom = 0.8;
  private staticLayer: HTMLCanvasElement | null = null;
  private staticScale = 1;
  private colors: string[] = PLAYER_COLORS;
  private ix = new Map<number, { x: number; y: number }>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private opts: RenderOptions,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.setOptions(opts);
    this.resize();
  }

  setOptions(o: RenderOptions): void {
    this.opts = o;
    this.colors = o.colorblind ? PLAYER_COLORS_CB : PLAYER_COLORS;
  }

  color(playerId: number): string {
    return this.colors[playerId % this.colors.length]!;
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  worldToScreen(x: number, y: number): [number, number] {
    return [(x - this.camX) * this.zoom + this.w / 2, (y - this.camY) * this.zoom + this.h / 2];
  }

  // ------------------------------------------------------------ static board

  private buildStatic(world: World): void {
    const A = world.arena;
    const maxPx = 2048;
    const s = Math.min(1, maxPx / Math.max(A.width, A.height));
    const c = document.createElement('canvas');
    c.width = Math.ceil(A.width * s);
    c.height = Math.ceil(A.height * s);
    const g = c.getContext('2d')!;
    g.scale(s, s);

    g.fillStyle = BOARD;
    g.fillRect(0, 0, A.width, A.height);
    const vg = g.createRadialGradient(A.width / 2, A.height / 2, 200, A.width / 2, A.height / 2, A.width * 0.75);
    vg.addColorStop(0, 'rgba(40,80,140,0.18)');
    vg.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = vg;
    g.fillRect(0, 0, A.width, A.height);

    // Fine grid.
    g.strokeStyle = 'rgba(120,170,255,0.05)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= A.width; x += 55) {
      g.moveTo(x, 0);
      g.lineTo(x, A.height);
    }
    for (let y = 0; y <= A.height; y += 55) {
      g.moveTo(0, y);
      g.lineTo(A.width, y);
    }
    g.stroke();

    // Circuit traces (deterministic).
    const rng = new Rng(0xb07);
    const dirs = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
      [0.7071, 0.7071],
      [-0.7071, 0.7071],
      [0.7071, -0.7071],
      [-0.7071, -0.7071],
    ] as const;
    for (let i = 0; i < 190; i++) {
      let x = Math.round(rng.range(20, A.width - 20) / 44) * 44;
      let y = Math.round(rng.range(20, A.height - 20) / 44) * 44;
      const bright = rng.chance(0.18);
      g.strokeStyle = bright ? 'rgba(60,170,255,0.22)' : 'rgba(70,130,200,0.12)';
      g.lineWidth = bright ? 3 : 2.5;
      g.beginPath();
      g.moveTo(x, y);
      g.fillStyle = g.strokeStyle;
      let d = rng.int(0, 3);
      const segs = rng.int(2, 5);
      for (let k = 0; k < segs; k++) {
        const len = rng.range(40, 150);
        const dir = dirs[d]!;
        x += dir[0] * len;
        y += dir[1] * len;
        g.lineTo(x, y);
        d = (d + (rng.chance(0.5) ? 4 : rng.int(0, 3))) % 8;
        if (d >= 4 && rng.chance(0.5)) d = rng.int(0, 3);
      }
      g.stroke();
      g.beginPath();
      g.arc(x, y, bright ? 5 : 4, 0, Math.PI * 2);
      g.stroke();
    }

    // Pads (static base).
    for (const p of A.pads) {
      g.fillStyle = 'rgba(20,60,70,0.55)';
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(90,255,200,0.35)';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = 'rgba(90,255,200,0.15)';
      g.lineWidth = 2;
      for (let r = p.r - 18; r > 10; r -= 18) {
        g.beginPath();
        g.arc(p.x, p.y, r, 0, Math.PI * 2);
        g.stroke();
      }
      // Lightning glyph.
      g.fillStyle = 'rgba(120,255,210,0.35)';
      g.beginPath();
      g.moveTo(p.x + 6, p.y - 26);
      g.lineTo(p.x - 12, p.y + 4);
      g.lineTo(p.x - 1, p.y + 4);
      g.lineTo(p.x - 6, p.y + 26);
      g.lineTo(p.x + 12, p.y - 4);
      g.lineTo(p.x + 1, p.y - 4);
      g.closePath();
      g.fill();
    }

    // Spawner sockets.
    for (const s2 of A.spawners) {
      g.strokeStyle = 'rgba(185,198,218,0.22)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(s2.x, s2.y, 16, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(185,198,218,0.25)';
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        g.beginPath();
        g.arc(s2.x + Math.cos(a) * 24, s2.y + Math.sin(a) * 24, 2.5, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Event nodes.
    for (const n of A.eventNodes) {
      g.strokeStyle = 'rgba(255,210,80,0.16)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(n.x, n.y - 22);
      g.lineTo(n.x + 22, n.y);
      g.lineTo(n.x, n.y + 22);
      g.lineTo(n.x - 22, n.y);
      g.closePath();
      g.stroke();
    }

    // Chips (obstacles).
    const labels = ['BX-7', 'NEO', 'Q-CORE', 'RAM', 'ZX', 'MK2', 'ION', 'HEX'];
    A.obstacles.forEach((o, i) => {
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(o.x + 6, o.y + 8, o.w, o.h);
      const pinColor = '#8A97B0';
      g.fillStyle = pinColor;
      const horizontal = o.w >= o.h;
      const pins = Math.floor((horizontal ? o.w : o.h) / 14);
      for (let k = 0; k < pins; k++) {
        const t = (k + 0.5) / pins;
        if (horizontal) {
          g.fillRect(o.x + t * o.w - 2.5, o.y - 7, 5, 7);
          g.fillRect(o.x + t * o.w - 2.5, o.y + o.h, 5, 7);
        } else {
          g.fillRect(o.x - 7, o.y + t * o.h - 2.5, 7, 5);
          g.fillRect(o.x + o.w, o.y + t * o.h - 2.5, 7, 5);
        }
      }
      const cg = g.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
      cg.addColorStop(0, '#222D46');
      cg.addColorStop(1, '#141B2E');
      g.fillStyle = cg;
      g.strokeStyle = '#3A4C72';
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(o.x, o.y, o.w, o.h, 6);
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(160,190,255,0.35)';
      g.beginPath();
      g.arc(o.x + 9, o.y + 9, 3, 0, Math.PI * 2);
      g.fill();
      if (o.w > 70 && o.h > 30) {
        g.fillStyle = 'rgba(170,195,255,0.28)';
        g.font = '700 14px monospace';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(labels[i % labels.length]!, o.x + o.w / 2, o.y + o.h / 2);
      }
    });

    // Border.
    g.strokeStyle = 'rgba(80,160,255,0.55)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, A.width - 6, A.height - 6);

    this.staticLayer = c;
    this.staticScale = s;
  }

  // ------------------------------------------------------------ frame

  private pos(r: Robot, alpha: number): { x: number; y: number } {
    let o = this.ix.get(r.id);
    if (!o) {
      o = { x: 0, y: 0 };
      this.ix.set(r.id, o);
    }
    o.x = r.px + (r.x - r.px) * alpha;
    o.y = r.py + (r.y - r.py) * alpha;
    return o;
  }

  private updateCamera(world: World, alpha: number, dtSec: number, timeMs: number): void {
    const shortSide = Math.min(this.w, this.h);
    let tx: number;
    let ty: number;
    let visible: number;
    if (this.opts.demo) {
      const t = timeMs / 1000;
      tx = world.arena.width / 2 + Math.cos(t * 0.07) * 520;
      ty = world.arena.height / 2 + Math.sin(t * 0.05) * 520;
      visible = 900;
    } else {
      const p = world.players[this.opts.localId]!;
      const c = world.core(p);
      const cp = this.pos(c, alpha);
      tx = cp.x;
      ty = cp.y;
      visible = Math.min(980, 600 + p.followerCount * 2.4);
      if (!p.alive) visible = 760;
    }
    const targetZoom = shortSide / visible;
    const k = 1 - Math.exp(-dtSec * (this.opts.demo ? 1 : 9));
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.zoom += (targetZoom - this.zoom) * (1 - Math.exp(-dtSec * 2.5));
    this.clampCamera(world);
  }

  /** Keep the board filling the screen: never show more than a thin strip beyond the walls. */
  private clampCamera(world: World): void {
    // Margins in screen pixels, converted to world units: leave room under the HUD bars.
    const mx = 70 / this.zoom;
    const mTop = 130 / this.zoom;
    const mBottom = 170 / this.zoom;
    const hw = this.w / 2 / this.zoom;
    const hh = this.h / 2 / this.zoom;
    const W = world.arena.width;
    const H = world.arena.height;
    this.camX = hw * 2 >= W + mx * 2 ? W / 2 : Math.max(hw - mx, Math.min(W - hw + mx, this.camX));
    this.camY = hh * 2 >= H + mTop + mBottom ? H / 2 : Math.max(hh - mTop, Math.min(H - hh + mBottom, this.camY));
  }

  snapCamera(world: World): void {
    const p = world.players[this.opts.localId];
    if (p && !this.opts.demo) {
      const c = world.core(p);
      this.camX = c.x;
      this.camY = c.y;
      this.zoom = Math.min(this.w, this.h) / 600;
      this.clampCamera(world);
    }
  }

  render(world: World, alpha: number, fx: Fx, dtSec: number, timeMs: number): void {
    if (!this.staticLayer) this.buildStatic(world);
    const ctx = this.ctx;
    const dpr = this.dpr;
    this.updateCamera(world, alpha, dtSec, timeMs);
    const z = this.zoom;
    const shakeX = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const shakeY = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const ox = this.w / 2 - this.camX * z + shakeX;
    const oy = this.h / 2 - this.camY * z + shakeY;
    ctx.setTransform(z * dpr, 0, 0, z * dpr, ox * dpr, oy * dpr);

    // View rectangle in world units (for culling).
    const vx0 = this.camX - this.w / 2 / z - 40;
    const vy0 = this.camY - this.h / 2 / z - 40;
    const vx1 = this.camX + this.w / 2 / z + 40;
    const vy1 = this.camY + this.h / 2 / z + 40;
    const inView = (x: number, y: number): boolean => x > vx0 && x < vx1 && y > vy0 && y < vy1;

    // Board (visible portion of the static layer).
    const s = this.staticScale;
    const L = this.staticLayer!;
    const sx0 = Math.max(0, vx0);
    const sy0 = Math.max(0, vy0);
    const sx1 = Math.min(world.arena.width, vx1);
    const sy1 = Math.min(world.arena.height, vy1);
    if (sx1 > sx0 && sy1 > sy0) {
      ctx.drawImage(L, sx0 * s, sy0 * s, (sx1 - sx0) * s, (sy1 - sy0) * s, sx0, sy0, sx1 - sx0, sy1 - sy0);
    }

    const t = timeMs / 1000;
    const surge = world.tick < world.surgeUntil;
    const local = world.players[this.opts.localId];

    // Energy pad glow.
    for (const p of world.arena.pads) {
      if (!inView(p.x, p.y)) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + p.x);
      ctx.strokeStyle = surge ? `rgba(255,240,120,${0.5 + pulse * 0.4})` : `rgba(90,255,200,${0.25 + pulse * 0.3})`;
      ctx.lineWidth = surge ? 5 : 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.92 + pulse * 0.08), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Arena event marker.
    const ev = world.arenaEvent;
    if (ev) {
      const col = ev.type === 'surge' ? '#FFE45E' : ev.type === 'rareDrop' ? '#C084FC' : '#FFB23E';
      const warn = ev.phase === 'warning';
      const k = warn ? (world.tick - ev.warnTick) / Math.max(1, ev.startTick - ev.warnTick) : 1;
      ctx.strokeStyle = rgba(col, warn ? 0.5 + 0.5 * Math.sin(t * 14) : 0.8);
      ctx.lineWidth = 4;
      ctx.setLineDash(warn ? [14, 10] : []);
      ctx.lineDashOffset = -t * 40;
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, warn ? 120 - 60 * k : 70 + Math.sin(t * 6) * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = rgba(col, 0.12);
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, 70, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ev.type === 'surge' ? '⚡' : ev.type === 'rareDrop' ? '★' : '!', ev.x, ev.y);
    }

    // Local connect radius hint.
    if (local && local.alive && !this.opts.demo) {
      const c = this.pos(world.core(local), alpha);
      ctx.strokeStyle = rgba(this.color(local.id), 0.18);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, world.connectRadius(local), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Network energy lines.
    for (const p of world.players) {
      if (!p.alive || p.followerCount === 0) continue;
      const col = this.color(p.id);
      const core = this.pos(world.core(p), alpha);
      ctx.beginPath();
      for (let si = 0; si < p.followerCount; si++) {
        const r = world.robot(p.slots[si]!)!;
        const a = this.pos(r, alpha);
        const par = SLOT_PARENT[si]!;
        const b = par >= 0 && par < p.followerCount ? this.pos(world.robot(p.slots[par]!)!, alpha) : core;
        if (!inView(a.x, a.y) && !inView(b.x, b.y)) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.strokeStyle = rgba(col, 0.32);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      if (!this.opts.reducedFx) {
        ctx.setLineDash([3, 11]);
        ctx.lineDashOffset = -t * 36;
        ctx.strokeStyle = rgba(col, 0.9);
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Shield bubbles (under robots).
    for (const p of world.players) {
      if (!p.alive || !world.isShielded(p)) continue;
      const c = this.pos(world.core(p), alpha);
      const n = p.followerCount;
      const rad = (n > 0 ? Math.hypot(SLOT_X[n - 1]!, SLOT_Y[n - 1]!) : 0) + CONFIG.robot.coreRadius + 14;
      const col = this.color(p.id);
      const left = (p.shieldUntil - world.tick) / CONFIG.tickRate;
      const blink = left < 0.8 ? 0.5 + 0.5 * Math.sin(t * 30) : 1;
      const gr = ctx.createRadialGradient(c.x, c.y, rad * 0.4, c.x, c.y, rad);
      gr.addColorStop(0, rgba(col, 0));
      gr.addColorStop(1, rgba(col, 0.22 * blink));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba('#FFFFFF', 0.75 * blink);
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Connection beams to neutrals being connected.
    for (const r of world.robots) {
      if (r.role !== 'neutral' || r.connectBy < 0 || r.connectProgress <= 0) continue;
      const p = world.players[r.connectBy]!;
      if (!p.alive) continue;
      const a = this.pos(r, alpha);
      if (!inView(a.x, a.y)) continue;
      const c = this.pos(world.core(p), alpha);
      const col = this.color(p.id);
      ctx.strokeStyle = rgba(col, 0.35 + r.connectProgress * 0.6);
      ctx.lineWidth = 1 + r.connectProgress * 2.5;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(a.x, a.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(a.x, a.y, CONFIG.robot.radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, r.connectProgress));
      ctx.stroke();
    }

    // Infection beams (lightning).
    const infected = new Set<number>();
    for (const p of world.players) {
      if (!p.alive || p.infectTarget < 0 || p.infectProgress <= 0) continue;
      const tr = world.robot(p.infectTarget);
      if (!tr) continue;
      infected.add(tr.id);
      const a = this.pos(world.core(p), alpha);
      const b = this.pos(tr, alpha);
      const col = this.color(p.id);
      const lowEnergy = p.energy < CONFIG.infect.cost && p.infectProgress >= 1;
      ctx.strokeStyle = lowEnergy ? 'rgba(255,90,90,0.7)' : rgba(col, 0.95);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      const segs = 5;
      for (let i = 1; i < segs; i++) {
        const k = i / segs;
        const jx = (Math.random() - 0.5) * 12;
        const jy = (Math.random() - 0.5) * 12;
        ctx.lineTo(a.x + (b.x - a.x) * k + jx, a.y + (b.y - a.y) * k + jy);
      }
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, CONFIG.robot.radius + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.infectProgress));
      ctx.stroke();
    }

    // Robots: neutrals, then followers, then cores.
    const R = CONFIG.robot.radius;
    const CR = CONFIG.robot.coreRadius;
    const drawRobot = (r: Robot, radius: number, body: string, eye: string, isCore: boolean): void => {
      const a = this.pos(r, alpha);
      if (!inView(a.x, a.y)) return;
      const age = (world.tick - r.bornTick) / CONFIG.tickRate;
      const sinceChange = (world.tick - r.changedTick) / CONFIG.tickRate;
      let eyes: EyeState = 'open';
      const stunned = r.role === 'neutral' && world.tick < r.stunUntil;
      if (stunned) eyes = 'dizzy';
      else if (r.role !== 'neutral' && sinceChange < 0.6) eyes = 'happy';
      else if ((t + r.id * 0.37) % 3.7 < 0.12) eyes = 'blink';
      const sp = getSprite(r.kind, body, eye, radius, eyes, isCore);
      const scale = age < 0.3 ? 0.4 + (age / 0.3) * 0.6 : 1;
      const bob = this.opts.reducedFx ? 0 : Math.sin(t * 5 + r.id) * (isCore ? 1.2 : 1);
      let jx = 0;
      if (infected.has(r.id)) jx = (Math.random() - 0.5) * 3;
      const half = radius * sp.extent * scale;
      const tilt = this.opts.reducedFx ? 0 : Math.max(-0.25, Math.min(0.25, r.vx * 0.0012));
      if (tilt !== 0) {
        ctx.save();
        ctx.translate(a.x + jx, a.y + bob);
        ctx.rotate(tilt);
        ctx.drawImage(sp.canvas, -half, -half, half * 2, half * 2);
        ctx.restore();
      } else {
        ctx.drawImage(sp.canvas, a.x + jx - half, a.y + bob - half, half * 2, half * 2);
      }
      if (sinceChange < 0.25 && r.role !== 'neutral' && !this.opts.reducedFx) {
        ctx.strokeStyle = `rgba(255,255,255,${1 - sinceChange / 0.25})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(a.x, a.y, radius * (1.2 + sinceChange * 3), 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    for (const r of world.robots) if (r.role === 'neutral' && r.active) drawRobot(r, R, NEUTRAL_BODY, NEUTRAL_EYE, false);
    for (const r of world.robots) {
      if (r.role !== 'follower') continue;
      const col = this.color(r.owner);
      drawRobot(r, R, col, '#F4FBFF', false);
    }
    for (const p of world.players) {
      if (!p.alive) continue;
      const c = world.core(p);
      const col = this.color(p.id);
      const cp = this.pos(c, alpha);
      if (!inView(cp.x, cp.y)) continue;
      // Core halo.
      ctx.fillStyle = rgba(col, 0.18 + 0.08 * Math.sin(t * 4));
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, CR + 9, 0, Math.PI * 2);
      ctx.fill();
      if (world.isBoosted(p) && !this.opts.reducedFx) {
        fx.burst(cp.x - c.vx * 0.04, cp.y - c.vy * 0.04, col, 1, 30, 3, 0.35);
      }
      drawRobot(c, CR, shade(col, 0.15), '#FFFFFF', true);
      if (p.crashProgress > 0) {
        ctx.strokeStyle = 'rgba(255,60,80,0.95)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, CR + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.crashProgress));
        ctx.stroke();
      }
    }

    fx.drawWorld(ctx);

    // ---------------- screen-space overlay
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toScreen = (x: number, y: number): [number, number] => [(x - this.camX) * z + this.w / 2 + shakeX, (y - this.camY) * z + this.h / 2 + shakeY];

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const p of world.players) {
      if (!p.alive) continue;
      const cp = this.pos(world.core(p), alpha);
      const [sx, sy] = toScreen(cp.x, cp.y);
      const col = this.color(p.id);
      const onScreen = sx > 0 && sx < this.w && sy > 0 && sy < this.h;
      if (onScreen) {
        const label = p.id === this.opts.localId && !this.opts.demo ? this.opts.youLabel : p.name;
        const top = sy - (CR + 22) * z;
        ctx.font = '800 12px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4,8,20,0.9)';
        const text = `${this.opts.colorblind ? PLAYER_GLYPHS[p.id % PLAYER_GLYPHS.length] + ' ' : ''}${label} · ${world.score(p)}`;
        ctx.strokeText(text, sx, top);
        ctx.fillStyle = col;
        ctx.fillText(text, sx, top);
      } else if (!this.opts.demo && p.id !== this.opts.localId) {
        // Edge indicator toward off-screen opponents.
        const [ex, ey] = this.edgePoint(sx, sy, 24);
        const cx = this.w / 2;
        const cy = this.h / 2;
        const dx = sx - cx;
        const dy = sy - cy;
        const ang = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-6, -8);
        ctx.lineTo(-6, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.fillStyle = col;
        ctx.textBaseline = 'middle';
        ctx.fillText(String(world.score(p)), ex - Math.cos(ang) * 20, ey - Math.sin(ang) * 20);
        ctx.textBaseline = 'bottom';
      }
    }

    // Off-screen arena event indicator.
    if (ev && !this.opts.demo) {
      const [sx, sy] = toScreen(ev.x, ev.y);
      if (sx < 0 || sx > this.w || sy < 0 || sy > this.h) {
        const [ex, ey] = this.edgePoint(sx, sy, 34);
        ctx.font = '900 20px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ev.type === 'surge' ? '#FFE45E' : ev.type === 'rareDrop' ? '#C084FC' : '#FFB23E';
        ctx.fillText(ev.type === 'surge' ? '⚡' : ev.type === 'rareDrop' ? '★' : '!', ex, ey);
      }
    }

    fx.drawTexts(ctx, toScreen);
  }

  /** Project an off-screen point onto the safe screen border (avoids HUD areas). */
  private edgePoint(sx: number, sy: number, pad: number): [number, number] {
    const left = pad;
    const right = this.w - pad;
    const top = 96 + pad;
    const bottom = this.h - 150 - pad;
    const cx = this.w / 2;
    const cy = (top + bottom) / 2;
    const dx = sx - cx;
    const dy = sy - cy;
    const kx = dx === 0 ? Infinity : (dx > 0 ? right - cx : left - cx) / dx;
    const ky = dy === 0 ? Infinity : (dy > 0 ? bottom - cy : top - cy) / dy;
    const k = Math.min(kx, ky, 1);
    return [cx + dx * k, cy + dy * k];
  }

  /** Small radar for the HUD. */
  drawMinimap(mctx: CanvasRenderingContext2D, size: number, world: World): void {
    const A = world.arena;
    const s = size / A.width;
    mctx.clearRect(0, 0, size, size);
    mctx.fillStyle = 'rgba(8,14,30,0.75)';
    mctx.fillRect(0, 0, size, size);
    mctx.strokeStyle = 'rgba(80,160,255,0.5)';
    mctx.lineWidth = 1;
    mctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    mctx.fillStyle = 'rgba(90,255,200,0.45)';
    for (const p of A.pads) {
      mctx.beginPath();
      mctx.arc(p.x * s, p.y * s, 2.5, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.fillStyle = 'rgba(185,198,218,0.5)';
    for (const r of world.robots) {
      if (r.role === 'neutral') mctx.fillRect(r.x * s - 0.5, r.y * s - 0.5, 1.2, 1.2);
    }
    if (world.arenaEvent) {
      mctx.fillStyle = '#FFB23E';
      mctx.beginPath();
      mctx.arc(world.arenaEvent.x * s, world.arenaEvent.y * s, 4, 0, Math.PI * 2);
      mctx.fill();
    }
    for (const p of world.players) {
      if (!p.alive) continue;
      const c = world.core(p);
      const n = p.followerCount;
      const rad = Math.max(2.5, ((n > 0 ? Math.hypot(SLOT_X[n - 1]!, SLOT_Y[n - 1]!) : 0) + 20) * s);
      mctx.fillStyle = rgba(this.color(p.id), 0.45);
      mctx.beginPath();
      mctx.arc(c.x * s, c.y * s, rad, 0, Math.PI * 2);
      mctx.fill();
      mctx.fillStyle = this.color(p.id);
      mctx.beginPath();
      mctx.arc(c.x * s, c.y * s, p.id === this.opts.localId ? 3.2 : 2.4, 0, Math.PI * 2);
      mctx.fill();
      if (p.id === this.opts.localId) {
        mctx.strokeStyle = '#fff';
        mctx.lineWidth = 1.2;
        mctx.stroke();
      }
    }
  }
}

export function playerOf(world: World, id: number): Player | undefined {
  return world.players[id];
}
