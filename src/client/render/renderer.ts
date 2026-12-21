/**
 * Top-down city renderer (Canvas 2D). Reads the simulation (never mutates
 * it), interpolates between ticks, follows the local commander with a
 * smoothed, bounded camera and adaptive zoom, and draws in depth order:
 * ground → zones → units → projectiles → effects → buildings (parallax roofs)
 * → screen-space labels. Quality adapts to the measured frame rate.
 */
import { CONFIG, type UnitClass } from '../../shared/config.ts';
import { angleDiff } from '../../shared/math.ts';
import { NEUTRAL, type Player, type Unit } from '../../shared/types.ts';
import type { World } from '../../sim/world.ts';
import { hackRange, isHackable, pickHackTarget } from '../../sim/hacking.ts';
import { CityArt, PARALLAX } from './city.ts';
import type { Fx } from './fx.ts';
import { PLAYER_COLORS, PLAYER_COLORS_CB, PLAYER_GLYPHS, rgba, shade } from './palette.ts';
import { boltSprite, commanderBody, commanderTurret, crateSprite, glowSprite, shadowSprite, unitBody, unitHead } from './sprites.ts';

export interface RenderOptions {
  reducedFx: boolean;
  colorblind: boolean;
  localId: number;
  demo: boolean;
  youLabel: string;
  /** Unlocked cosmetic colour for the local player's army (solo only; ignored in colour-blind mode). */
  myColor?: string;
}

const NEUTRAL_BODY = '#7D879C';
/** Robots are drawn larger than their collision radius for phone readability. */
const VIS = 1.3;
export const PORTAL_COLORS = ['#B47CFF', '#3DF5C9'];
/** Common · rare · epic · legendary. */
export const RARITY_COLORS = ['#C9D3E3', '#35A8FF', '#C04BFF', '#FFC93C'];
const NEUTRAL_TRIM = '#B9C6DA';
const NEUTRAL_EYE = '#7FDBFF';
const EVENT_COLORS: Record<string, string> = {
  supplyDrop: '#FFB23E',
  goldenRobot: '#FFD23E',
  dataHeist: '#35E8FF',
  energyRush: '#8CFF5A',
  bountyHunt: '#FF4D6A',
};
export const EVENT_ICONS: Record<string, string> = {
  supplyDrop: '▣',
  goldenRobot: '★',
  dataHeist: '⌬',
  energyRush: '⚡',
  bountyHunt: '◎',
};

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  w = 0;
  h = 0;
  camX = CONFIG.world.width / 2;
  camY = CONFIG.world.height / 2;
  zoom = 0.8;
  private colors: string[] = PLAYER_COLORS;
  private city: CityArt | null = null;
  private miniBase: HTMLCanvasElement | null = null;
  /** 0 = high, 1 = medium, 2 = low. */
  quality = 0;
  private fpsAvg = 60;
  private lowSince = 0;
  private highSince = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private opts: RenderOptions,
    fixedSize?: { w: number; h: number },
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.fixedSize = fixedSize ?? null;
    this.setOptions(opts);
    this.resize();
  }

  setOptions(o: RenderOptions): void {
    this.opts = o;
    this.colors = o.colorblind ? PLAYER_COLORS_CB : PLAYER_COLORS;
  }

  color(id: number): string {
    if (id >= 0 && id === this.opts.localId && this.opts.myColor && !this.opts.colorblind && !this.opts.demo) return this.opts.myColor;
    return id < 0 ? NEUTRAL_TRIM : this.colors[id % this.colors.length]!;
  }

  /** Fixed logical size (offscreen clip rendering); null = follow the canvas element. */
  fixedSize: { w: number; h: number } | null = null;
  /** True when the local player could steal a robot right now (HUD glow). */
  hackTargetAvailable = false;
  /** Current onboarding step (stronger hacking cues during the HACK step). */
  coachStep: string | null = null;
  /** Extra zoom (vertical clips frame the action closer). */
  zoomMul = 1;

  resize(): void {
    const maxDpr = this.quality === 0 ? 2 : this.quality === 1 ? 1.5 : 1;
    this.dpr = this.fixedSize ? 1 : Math.min(maxDpr, window.devicePixelRatio || 1);
    this.w = this.fixedSize?.w ?? (this.canvas.clientWidth || window.innerWidth);
    this.h = this.fixedSize?.h ?? (this.canvas.clientHeight || window.innerHeight);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** Adaptive quality: drop a level after 3 s under 40 fps, raise after 8 s above 57. */
  trackFps(fps: number, nowMs: number): void {
    this.fpsAvg += (fps - this.fpsAvg) * 0.05;
    if (this.fpsAvg < 40) {
      if (!this.lowSince) this.lowSince = nowMs;
      if (nowMs - this.lowSince > 3000 && this.quality < 2) {
        this.quality++;
        this.lowSince = 0;
        this.resize();
        this.city?.setQuality(this.quality === 0 ? 1 : 0.7);
      }
    } else this.lowSince = 0;
    if (this.fpsAvg > 57) {
      if (!this.highSince) this.highSince = nowMs;
      if (nowMs - this.highSince > 8000 && this.quality > 0) {
        this.quality--;
        this.highSince = 0;
        this.resize();
        this.city?.setQuality(this.quality === 0 ? 1 : 0.7);
      }
    } else this.highSince = 0;
  }

  worldToScreen(x: number, y: number): [number, number] {
    return [(x - this.camX) * this.zoom + this.w / 2, (y - this.camY) * this.zoom + this.h / 2];
  }

  private lerpPos(u: { x: number; y: number; px: number; py: number }, a: number): [number, number] {
    return [u.px + (u.x - u.px) * a, u.py + (u.y - u.py) * a];
  }

  private targetVisible(world: World): number {
    const p = world.players[this.opts.localId];
    if (this.opts.demo || !p) return 1000;
    return 470 + Math.min(260, p.followerCount * 2) + p.tier * 12;
  }

  private updateCamera(world: World, alpha: number, dt: number, timeMs: number): void {
    let tx: number;
    let ty: number;
    if (this.opts.demo) {
      const t = timeMs / 1000;
      tx = world.map.width / 2 + Math.cos(t * 0.05) * 1100;
      ty = world.map.height / 2 + Math.sin(t * 0.04) * 700;
    } else {
      const p = world.players[this.opts.localId]!;
      const c = world.core(p);
      [tx, ty] = this.lerpPos(c, alpha);
      // Look slightly ahead in the aim direction.
      if (p.alive) {
        tx += Math.cos(p.aimAngle) * 50;
        ty += Math.sin(p.aimAngle) * 50;
      }
    }
    const targetZoom = (Math.min(this.w, this.h) / this.targetVisible(world)) * this.zoomMul;
    const k = 1 - Math.exp(-dt * (this.opts.demo ? 1 : 7));
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.zoom += (targetZoom - this.zoom) * (1 - Math.exp(-dt * 2));
    this.clamp(world);
  }

  /** Camera bounds: the city fills the screen, but a commander in a corner never hides under the HUD. */
  private clamp(world: World): void {
    const mx = 190 / this.zoom;
    const mt = 110 / this.zoom;
    const mb = 150 / this.zoom;
    const hw = this.w / 2 / this.zoom;
    const hh = this.h / 2 / this.zoom;
    const W = world.map.width;
    const H = world.map.height;
    this.camX = hw * 2 >= W ? W / 2 : Math.max(hw - mx, Math.min(W - hw + mx, this.camX));
    this.camY = hh * 2 >= H ? H / 2 : Math.max(hh - mt, Math.min(H - hh + mb, this.camY));
  }

  snapCamera(world: World): void {
    const p = world.players[this.opts.localId];
    this.zoom = (Math.min(this.w, this.h) / this.targetVisible(world)) * this.zoomMul;
    if (p && !this.opts.demo) {
      const c = world.core(p);
      this.camX = c.x;
      this.camY = c.y;
    }
    this.clamp(world);
  }

  render(world: World, alpha: number, fx: Fx, dt: number, timeMs: number): void {
    if (!this.city) {
      this.city = new CityArt(world.map);
      this.city.setQuality(this.quality === 0 ? 1 : 0.7);
    }
    const city = this.city;
    const ctx = this.ctx;
    const dpr = this.dpr;
    this.updateCamera(world, alpha, dt, timeMs);
    const z = this.zoom;
    const sx = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const sy = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const t = timeMs / 1000;
    const reduced = this.opts.reducedFx || this.quality >= 2;
    fx.budget = this.quality === 0 ? 1 : this.quality === 1 ? 0.6 : 0.35;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05070E';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const ox = this.w / 2 - this.camX * z + sx;
    const oy = this.h / 2 - this.camY * z + sy;
    ctx.setTransform(z * dpr, 0, 0, z * dpr, ox * dpr, oy * dpr);

    const view = {
      x0: this.camX - this.w / 2 / z - 60,
      y0: this.camY - this.h / 2 / z - 60,
      x1: this.camX + this.w / 2 / z + 60,
      y1: this.camY + this.h / 2 / z + 60,
    };
    const inView = (x: number, y: number, pad = 0): boolean => x > view.x0 - pad && x < view.x1 + pad && y > view.y0 - pad && y < view.y1 + pad;

    city.drawGround(ctx, view.x0, view.y0, view.x1, view.y1);
    // City limits: energy fence.
    ctx.strokeStyle = 'rgba(255,79,216,0.55)';
    ctx.lineWidth = 6;
    ctx.setLineDash([24, 14]);
    ctx.strokeRect(-3, -3, world.map.width + 6, world.map.height + 6);
    ctx.setLineDash([]);
    fx.drawDecals(ctx);

    // ---- energy pads
    for (const pad of world.map.pads) {
      if (!inView(pad.x, pad.y, pad.r)) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + pad.x);
      ctx.strokeStyle = `rgba(120,255,200,${0.3 + pulse * 0.4})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, pad.r * (0.9 + pulse * 0.1), 0, Math.PI * 2);
      ctx.stroke();
    }

    // ---- capture zones
    const R = CONFIG.buildings.captureRadius;
    const owners = new Map<number, string>();
    for (const b of world.buildings) {
      if (b.owner >= 0) owners.set(b.solid, this.color(b.owner));
      if (!inView(b.zx, b.zy, R)) continue;
      const holder = b.owner >= 0 ? b.owner : b.capturer;
      const col = holder >= 0 ? this.color(holder) : '#FFD25A';
      ctx.fillStyle = rgba(col, b.owner >= 0 ? 0.1 : 0.05);
      ctx.beginPath();
      ctx.arc(b.zx, b.zy, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = rgba(col, 0.25);
      ctx.stroke();
      if (b.level > 0) {
        ctx.strokeStyle = b.contested && Math.sin(t * 16) > 0 ? '#FFFFFF' : col;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(b.zx, b.zy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.level);
        ctx.stroke();
      }
    }

    // ---- arena event marker (beacon)
    const ev = world.arenaEvent;
    if (ev && inView(ev.x, ev.y, 200)) {
      const col = EVENT_COLORS[ev.type] ?? '#FFB23E';
      const announce = ev.phase === 'announce';
      const pr = ev.type === 'dataHeist' ? CONFIG.events.dataHeist.radius : ev.type === 'energyRush' ? R : 70;
      ctx.strokeStyle = rgba(col, announce ? 0.5 + 0.5 * Math.sin(t * 10) : 0.85);
      ctx.lineWidth = 4;
      ctx.setLineDash(announce ? [16, 10] : []);
      ctx.lineDashOffset = -t * 40;
      ctx.beginPath();
      ctx.arc(ev.x, ev.y, pr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (!reduced) {
        const gs = glowSprite(rgba(col, 0.55));
        const gr = pr * 1.2;
        ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 4);
        ctx.drawImage(gs.canvas, ev.x - gr, ev.y - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
      }
      if (ev.type === 'dataHeist' && ev.phase === 'active') {
        // Terminal.
        ctx.fillStyle = '#0E1A2A';
        ctx.fillRect(ev.x - 18, ev.y - 14, 36, 28);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.strokeRect(ev.x - 18, ev.y - 14, 36, 28);
        if (ev.progress > 0) {
          ctx.strokeStyle = ev.capturer >= 0 ? this.color(ev.capturer) : col;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(ev.x, ev.y, pr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ev.progress);
          ctx.stroke();
        }
      }
      if (ev.type === 'supplyDrop' && ev.phase === 'active') {
        const cs = crateSprite();
        const s = 22 + Math.sin(t * 5) * 2;
        ctx.drawImage(cs.canvas, ev.x - s * cs.ext, ev.y - s * cs.ext, s * cs.ext * 2, s * cs.ext * 2);
      }
    }

    // ---- v0.4.3: teleport portals (animated, colour per linked pair)
    for (const q of world.portals) {
      if (!inView(q.x, q.y, 120)) continue;
      const col = PORTAL_COLORS[q.pair % PORTAL_COLORS.length]!;
      const PR = CONFIG.chaos.portals.radius;
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.fillStyle = rgba(col, 0.16);
      ctx.beginPath();
      ctx.arc(0, 0, PR, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = rgba(col, 0.85 - k * 0.22);
        const a0 = t * (2.2 + k * 0.7) * (k % 2 ? -1 : 1);
        ctx.beginPath();
        ctx.arc(0, 0, PR - 6 - k * 9, a0, a0 + Math.PI * 1.3);
        ctx.stroke();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(q.pair === 0 ? '◆' : '●', 0, 4);
      ctx.restore();
    }
    // Temporary boosts: a coloured halo around boosted commanders.
    for (const pl of world.players) {
      if (!pl.alive) continue;
      const on = pl.buffs.findIndex((b) => b > world.tick);
      if (on < 0) continue;
      const c = world.core(pl);
      const col = ['#FFB23E', '#FF4FD8', '#35E8FF', '#35E8FF', '#FFB23E'][on]!;
      ctx.strokeStyle = rgba(col, 0.55 + 0.25 * Math.sin(t * 8));
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius * VIS + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Portal activation progress on commanders.
    for (const pl of world.players) {
      if (pl.portalId < 0 || !pl.alive) continue;
      const c = world.core(pl);
      const prog = Math.min(1, (world.tick - pl.portalStart) / (CONFIG.chaos.portals.channelSec * CONFIG.tickRate));
      ctx.strokeStyle = PORTAL_COLORS[(world.portals[pl.portalId]?.pair ?? 0) % PORTAL_COLORS.length]!;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius * VIS + 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
      ctx.stroke();
    }

    // ---- v0.4.3: crates (rarity colour), evolution capsules, EMP pickups
    for (const q of world.pickups) {
      if (!inView(q.x, q.y, 60)) continue;
      const col = q.kind === 'crate' ? RARITY_COLORS[q.rarity]! : q.kind === 'capsule' ? '#8CFF5A' : '#7FDBFF';
      const bob = Math.sin(t * 3 + q.id) * 3;
      const blink = q.expireTick - world.tick < 5 * CONFIG.tickRate && Math.sin(t * 16) < 0;
      if (blink) continue;
      if (!reduced) {
        const gs = glowSprite(rgba(col, 0.6));
        const gr = 34 + (q.kind === 'crate' ? q.rarity * 6 : 4);
        ctx.globalAlpha = 0.55 + 0.2 * Math.sin(t * 4 + q.id);
        ctx.drawImage(gs.canvas, q.x - gr, q.y - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(q.x, q.y + bob);
      if (q.kind === 'crate') {
        ctx.rotate(0.15 * Math.sin(t * 2 + q.id));
        ctx.fillStyle = '#1A2236';
        ctx.fillRect(-13, -13, 26, 26);
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.strokeRect(-13, -13, 26, 26);
        ctx.fillStyle = col;
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('?', 0, 6);
      } else if (q.kind === 'capsule') {
        ctx.rotate(t * 1.5);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 0, 8, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-8, -2, 16, 4);
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚡', 0, 6);
      }
      ctx.restore();
    }

    // ---- network energy lines
    const units = world.units;
    for (const p of world.players) {
      if (p.followerCount === 0) continue;
      const col = this.color(p.id);
      ctx.beginPath();
      for (let s = 0; s < p.followers.length; s++) {
        const u = world.unit(p.followers[s]!);
        if (!u || u.link < 0) continue;
        const l = world.unit(u.link);
        if (!l || !l.active) continue;
        const [ax, ay] = this.lerpPos(u, alpha);
        if (!inView(ax, ay)) continue;
        const [bx, by] = this.lerpPos(l, alpha);
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      }
      ctx.strokeStyle = rgba(col, 0.22);
      ctx.lineWidth = 2;
      ctx.stroke();
      if (!reduced) {
        ctx.setLineDash([3, 12]);
        ctx.lineDashOffset = -t * 40;
        ctx.strokeStyle = rgba(col, 0.75);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // ---- medic heal beams
    ctx.strokeStyle = 'rgba(140,255,150,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const u of units) {
      if (u.cls !== 'medic' || u.healId < 0 || !u.active) continue;
      const tg = world.unit(u.healId);
      if (!tg || !inView(u.x, u.y)) continue;
      const [ax, ay] = this.lerpPos(u, alpha);
      const [bx, by] = this.lerpPos(tg, alpha);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
    }
    ctx.stroke();

    // ---- recruitment beams
    for (const u of units) {
      if (u.role !== 'neutral' || u.connectBy < 0 || u.connectProgress <= 0) continue;
      const p = world.players[u.connectBy]!;
      if (!p.alive) continue;
      const [ax, ay] = this.lerpPos(u, alpha);
      if (!inView(ax, ay)) continue;
      const [cx, cy] = this.lerpPos(world.core(p), alpha);
      ctx.strokeStyle = rgba(this.color(p.id), 0.3 + u.connectProgress * 0.6);
      ctx.lineWidth = 1 + u.connectProgress * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ax, ay);
      ctx.stroke();
    }

    // ---- shields (army bubble around commander + shimmer on units)
    for (const p of world.players) {
      if (!p.alive || !world.isShielded(p)) continue;
      const [cx, cy] = this.lerpPos(world.core(p), alpha);
      if (!inView(cx, cy, 200)) continue;
      const left = (p.shieldUntil - world.tick) / CONFIG.tickRate;
      const blink = left < 0.8 ? 0.5 + 0.5 * Math.sin(t * 30) : 1;
      const col = this.color(p.id);
      ctx.strokeStyle = rgba('#FFFFFF', 0.8 * blink);
      ctx.fillStyle = rgba(col, 0.14 * blink);
      ctx.lineWidth = 3;
      const rr = world.core(p).radius + 18;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = rgba('#FFFFFF', 0.35 * blink);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let s = 0; s < p.followers.length; s++) {
        const u = world.unit(p.followers[s]!);
        if (!u) continue;
        const [ux, uy] = this.lerpPos(u, alpha);
        if (!inView(ux, uy)) continue;
        ctx.moveTo(ux + u.radius + 4, uy);
        ctx.arc(ux, uy, u.radius + 4, 0, Math.PI * 2);
      }
      ctx.stroke();
    }

    // ---- shadows
    const sh = shadowSprite();
    for (const u of units) {
      if (!u.active) continue;
      const [ux, uy] = this.lerpPos(u, alpha);
      if (!inView(ux, uy)) continue;
      const s = u.radius * 1.25 * VIS;
      ctx.drawImage(sh.canvas, ux - s * sh.ext + u.radius * 0.35, uy - s * sh.ext + u.radius * 0.5, s * sh.ext * 2, s * sh.ext * 2);
    }

    // ---- units
    const hacked = new Map<number, Player>();
    for (const p of world.players) if (p.alive && p.hackTarget >= 0) hacked.set(p.hackTarget, p);
    const drawSprite = (img: HTMLCanvasElement, ext: number, x: number, y: number, r: number, ang: number, scale = 1): void => {
      const s = r * ext * scale;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.drawImage(img, -s, -s, s * 2, s * 2);
      ctx.restore();
    };
    for (const pass of [0, 1] as const) {
      for (const u of units) {
        if (!u.active || u.role === 'commander') continue;
        if ((pass === 0) !== (u.role === 'neutral')) continue;
        const [ux0, uy0] = this.lerpPos(u, alpha);
        if (!inView(ux0, uy0)) continue;
        let ux = ux0;
        let uy = uy0;
        if (hacked.has(u.id)) {
          ux += (Math.random() - 0.5) * 2.5;
          uy += (Math.random() - 0.5) * 2.5;
        }
        const owned = u.owner >= 0;
        const golden = u.cls === 'golden';
        const body = golden ? '#FFC83D' : owned ? shade(this.color(u.owner), -0.1) : NEUTRAL_BODY;
        const trim = owned ? shade(this.color(u.owner), 0.5) : NEUTRAL_TRIM;
        const eye = owned ? '#F4FBFF' : golden ? '#FFF6C8' : NEUTRAL_EYE;
        const frame = Math.floor(u.odo / 7) % 2;
        const age = (world.tick - u.bornTick) / CONFIG.tickRate;
        const pop = age < 0.25 ? 0.5 + age * 2 : 1;
        if (golden && !reduced) {
          const gs = glowSprite('rgba(255,210,60,0.6)');
          const g = 40 + Math.sin(t * 6) * 6;
          ctx.drawImage(gs.canvas, ux - g, uy - g, g * 2, g * 2);
        }
        const b = unitBody(u.cls, body, trim, u.radius, frame);
        drawSprite(b.canvas, b.ext, ux, uy, u.radius, u.angle, pop * VIS);
        const hd = unitHead(u.cls, body, eye, u.radius);
        drawSprite(hd.canvas, hd.ext, ux, uy, u.radius, u.aim, pop * VIS);
        if (u.armed) {
          ctx.fillStyle = '#FFB23E';
          ctx.fillRect(ux - 2, uy - u.radius - 6, 4, 4);
        }
        if (world.isStunned(u)) {
          ctx.strokeStyle = owned ? '#7FDBFF' : 'rgba(255,255,255,0.6)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const a0 = t * 8 + u.id;
          ctx.arc(ux, uy, u.radius + 4, a0, a0 + 1.2);
          ctx.arc(ux, uy, u.radius + 4, a0 + Math.PI, a0 + Math.PI + 1.2);
          ctx.stroke();
        }
        const since = (world.tick - u.changedTick) / CONFIG.tickRate;
        if (owned && since < 0.3 && !reduced) {
          ctx.strokeStyle = `rgba(255,255,255,${1 - since / 0.3})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ux, uy, u.radius * (1.3 + since * 4), 0, Math.PI * 2);
          ctx.stroke();
        }
        if (u.connectProgress > 0 && u.role === 'neutral' && u.connectBy >= 0) {
          ctx.strokeStyle = this.color(u.connectBy);
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(ux, uy, u.radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, u.connectProgress));
          ctx.stroke();
        }
        if (owned && u.hp < u.maxHp && world.tick - u.lastHitTick < 90) this.hpBar(ux, uy - u.radius - 7, u.radius * 2, u.hp / u.maxHp, this.color(u.owner));
      }
    }

    // ---- commanders
    for (const p of world.players) {
      if (!p.alive) continue;
      const c = world.core(p);
      const [cx, cy] = this.lerpPos(c, alpha);
      if (!inView(cx, cy, 60)) continue;
      const col = this.color(p.id);
      const body = shade(col, -0.05);
      const trim = shade(col, 0.55);
      if (!reduced) {
        const gs = glowSprite(rgba(col, 0.45));
        const g = c.radius * 2.6 + Math.sin(t * 4) * 3;
        ctx.drawImage(gs.canvas, cx - g, cy - g, g * 2, g * 2);
      }
      if (world.isDashing(p)) {
        for (let k = 1; k <= 3; k++) {
          ctx.globalAlpha = 0.25 / k;
          const bb = commanderBody(p.tier, body, trim, c.radius, 0);
          drawSprite(bb.canvas, bb.ext, cx - c.vx * 0.02 * k, cy - c.vy * 0.02 * k, c.radius, c.angle);
        }
        ctx.globalAlpha = 1;
      }
      const evolveAge = (world.tick - c.changedTick) / CONFIG.tickRate;
      const pop = evolveAge < 0.4 ? 1 + Math.sin((evolveAge / 0.4) * Math.PI) * 0.25 : 1;
      const frame = Math.floor(c.odo / 8) % 2;
      const bb = commanderBody(p.tier, body, trim, c.radius, frame);
      drawSprite(bb.canvas, bb.ext, cx, cy, c.radius, c.angle, pop * VIS);
      const tt = commanderTurret(p.tier, body, '#F4FBFF', c.radius);
      drawSprite(tt.canvas, tt.ext, cx, cy, c.radius, c.aim, pop * VIS);
      if (world.isStunned(c)) {
        ctx.strokeStyle = '#7FDBFF';
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k++) {
          const a = t * 10 + k * 2.1;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * c.radius, cy + Math.sin(a) * c.radius);
          ctx.lineTo(cx + Math.cos(a + 0.4) * (c.radius + 9), cy + Math.sin(a + 0.4) * (c.radius + 9));
          ctx.stroke();
        }
      }
      if (p.bounty) {
        ctx.strokeStyle = '#FF4D6A';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = t * 30;
        ctx.beginPath();
        ctx.arc(cx, cy, c.radius + 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // ---- hacking lightning + progress
    for (const p of world.players) {
      if (!p.alive || p.hackTarget < 0) continue;
      const tg = world.unit(p.hackTarget);
      if (!tg) continue;
      const [ax, ay] = this.lerpPos(world.core(p), alpha);
      const [bx, by] = this.lerpPos(tg, alpha);
      if (!inView(ax, ay, 300) && !inView(bx, by, 300)) continue;
      const col = this.color(p.id);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < (reduced ? 1 : 2); k++) {
        ctx.strokeStyle = k === 0 ? col : '#FFFFFF';
        ctx.lineWidth = k === 0 ? 3 : 1.2;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        const segs = 7;
        for (let i = 1; i < segs; i++) {
          const f = i / segs;
          const j = (Math.random() - 0.5) * 18;
          const nx = -(by - ay);
          const ny = bx - ax;
          const nl = Math.hypot(nx, ny) || 1;
          ctx.lineTo(ax + (bx - ax) * f + (nx / nl) * j, ay + (by - ay) * f + (ny / nl) * j);
        }
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(bx, by - tg.radius - 16, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(bx, by - tg.radius - 16, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.hackProgress);
      ctx.stroke();
    }

    // ---- local hack range hint + aim line
    this.hackTargetAvailable = false;
    const me = world.players[this.opts.localId];
    if (me && me.alive && !this.opts.demo) {
      const [cx, cy] = this.lerpPos(world.core(me), alpha);
      // Hacking readability: which enemy robots can be hacked right now, and which one HACK will take.
      const hRange = hackRange(world, me);
      const hackReady = me.hackTarget < 0 && world.tick >= me.hackReadyAt && me.energy >= CONFIG.hack.cost;
      const mc = world.core(me);
      let hackables = 0;
      if (hackReady) {
        const pulse = 0.55 + 0.25 * Math.sin(world.tick * 0.35);
        for (const u of world.units) {
          if (hackables >= 12 || !u.active || (u.role !== 'follower' && u.cls !== 'golden')) continue;
          if ((u.x - mc.x) ** 2 + (u.y - mc.y) ** 2 > hRange * hRange || !isHackable(world, me, u)) continue;
          if (!world.statics.lineOfSight(mc.x, mc.y, u.x, u.y)) continue;
          hackables++;
          const [ux, uy] = this.lerpPos(u, alpha);
          ctx.strokeStyle = `rgba(255,255,255,${(0.35 * pulse).toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(ux, uy, u.radius * VIS + 7, 0, Math.PI * 2);
          ctx.stroke();
        }
        const best = hackables ? pickHackTarget(world, me) : null;
        if (best) {
          const [bx, by] = this.lerpPos(best, alpha);
          const r = best.radius * VIS + 11 + 2 * Math.sin(world.tick * 0.4);
          ctx.strokeStyle = this.color(me.id);
          ctx.lineWidth = 3;
          for (let k = 0; k < 4; k++) {
            const a0 = k * (Math.PI / 2) + Math.PI / 4 + world.tick * 0.04;
            ctx.beginPath();
            ctx.arc(bx, by, r, a0 - 0.35, a0 + 0.35);
            ctx.stroke();
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '700 13px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('⌁', bx, by - r - 5);
        }
      }
      this.hackTargetAvailable = hackables > 0;
      const strong = hackables > 0 || this.coachStep === 'hack';
      ctx.strokeStyle = rgba(this.color(me.id), strong ? 0.34 : 0.16);
      ctx.lineWidth = strong ? 2 : 1.5;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, hRange, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (world.tick - me.lastAimTick < 10) {
        const range = CONFIG.weapons[world.weaponsOf(me)[0] ?? 'pulse'].range;
        const gr = ctx.createLinearGradient(cx, cy, cx + Math.cos(me.aimAngle) * range, cy + Math.sin(me.aimAngle) * range);
        gr.addColorStop(0, rgba(this.color(me.id), 0.35));
        gr.addColorStop(1, rgba(this.color(me.id), 0));
        ctx.strokeStyle = gr;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(me.aimAngle) * range, cy + Math.sin(me.aimAngle) * range);
        ctx.stroke();
      }
    }

    // ---- projectiles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pr of world.projectiles) {
      if (!pr.active) continue;
      const x = pr.px + (pr.x - pr.px) * alpha;
      const y = pr.py + (pr.y - pr.py) * alpha;
      if (!inView(x, y)) continue;
      const big = pr.weapon === 'heavy' || pr.weapon === 'emp';
      const col = pr.weapon === 'emp' ? '#7FDBFF' : pr.weapon === 'heavy' ? '#FFB23E' : this.color(pr.owner);
      const bs = boltSprite(col, big);
      const size = big ? 9 : pr.weapon === 'unit' ? 4.5 : 6;
      drawSprite(bs.canvas, bs.ext, x, y, size, Math.atan2(pr.vy, pr.vx));
    }
    ctx.restore();

    fx.drawWorld(ctx);

    // ---- buildings (walls + parallax roofs) on top
    const fadeFor = (s: { x: number; y: number; w: number; h: number; height: number }): number => {
      if (!me || !me.alive || this.opts.demo) return 1;
      const c = world.core(me);
      const ox2 = (s.x + s.w / 2 - this.camX) * s.height * PARALLAX;
      const oy2 = (s.y + s.h / 2 - this.camY) * s.height * PARALLAX;
      const inside = c.x > s.x + ox2 - 20 && c.x < s.x + s.w + ox2 + 20 && c.y > s.y + oy2 - 20 && c.y < s.y + s.h + oy2 + 20;
      return inside ? 0.45 : 1;
    };
    city.drawBuildings(ctx, this.camX, this.camY, view, fadeFor, owners, reduced);

    // ---- screen-space overlay
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toScreen = (x: number, y: number): [number, number] => [(x - this.camX) * z + this.w / 2 + sx, (y - this.camY) * z + this.h / 2 + sy];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const p of world.players) {
      if (!p.alive) continue;
      const c = world.core(p);
      const [wx, wy] = this.lerpPos(c, alpha);
      const [px, py] = toScreen(wx, wy);
      const col = this.color(p.id);
      const on = px > -20 && px < this.w + 20 && py > -20 && py < this.h + 20;
      if (on) {
        const top = py - (c.radius + 14) * z - 10;
        this.hpBarScreen(px, top + 4, 44, c.hp / c.maxHp, col);
        const label = p.id === this.opts.localId && !this.opts.demo ? this.opts.youLabel : p.name;
        const glyph = this.opts.colorblind ? `${PLAYER_GLYPHS[p.id % PLAYER_GLYPHS.length]} ` : '';
        ctx.font = '800 11px system-ui, -apple-system, Segoe UI, sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4,8,20,0.9)';
        const bot = p.isAI && p.id !== this.opts.localId ? '🤖 ' : '';
        const text = `${glyph}${bot}${label} · ${CONFIG.tiers[p.tier]!.name} · ${world.score(p)}`;
        ctx.strokeText(text, px, top - 2);
        ctx.fillStyle = col;
        ctx.fillText(text, px, top - 2);
      } else if (!this.opts.demo && p.id !== this.opts.localId) {
        const [ex0, ey0] = this.edgePoint(px, py, 26);
        const ang = Math.atan2(py - this.h / 2, px - this.w / 2);
        // Offset stacked indicators sideways so numbers never overlap.
        const ex = ex0 - Math.sin(ang) * (p.id % 3) * 14;
        const ey = ey0 + Math.cos(ang) * (p.id % 3) * 14;
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-6, -8);
        ctx.lineTo(-6, 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.fillStyle = col;
        ctx.textBaseline = 'middle';
        ctx.fillText(String(world.score(p)), ex - Math.cos(ang) * 20, ey - Math.sin(ang) * 20);
        ctx.textBaseline = 'bottom';
      }
    }
    // Event label / countdown in the world, or an edge marker.
    if (ev && !this.opts.demo) {
      const [px, py] = toScreen(ev.x, ev.y);
      const col = EVENT_COLORS[ev.type] ?? '#FFB23E';
      const secs = Math.max(0, Math.ceil(((ev.phase === 'announce' ? ev.startTick : ev.endTick) - world.tick) / CONFIG.tickRate));
      if (px > 0 && px < this.w && py > 0 && py < this.h) {
        ctx.font = '900 14px system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(4,8,20,0.9)';
        const label = `${EVENT_ICONS[ev.type]} ${secs}s`;
        ctx.strokeText(label, px, py - 40 * z - 10);
        ctx.fillStyle = col;
        ctx.fillText(label, px, py - 40 * z - 10);
      } else {
        const [ex, ey] = this.edgePoint(px, py, 34);
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = col;
        ctx.fillText(`${EVENT_ICONS[ev.type]}`, ex, ey);
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.fillText(`${secs}s`, ex, ey + 16);
        ctx.textBaseline = 'bottom';
      }
    }
    fx.drawTexts(ctx, toScreen);
  }

  private hpBar(x: number, y: number, w: number, f: number, col: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 4);
    ctx.fillStyle = f > 0.35 ? col : '#FF4D6A';
    ctx.fillRect(x - w / 2, y, w * Math.max(0, f), 2);
  }

  private hpBarScreen(x: number, y: number, w: number, f: number, col: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
    ctx.fillStyle = f > 0.35 ? col : '#FF4D6A';
    ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, f)), 4);
  }

  /** Project an off-screen point onto the safe screen border (avoids HUD corners). */
  private edgePoint(sx: number, sy: number, pad: number): [number, number] {
    const left = pad + 10;
    const right = this.w - pad - 10;
    const top = 70 + pad;
    const bottom = this.h - 40 - pad;
    const cx = this.w / 2;
    const cy = (top + bottom) / 2;
    const dx = sx - cx;
    const dy = sy - cy;
    const kx = dx === 0 ? Infinity : (dx > 0 ? right - cx : left - cx) / dx;
    const ky = dy === 0 ? Infinity : (dy > 0 ? bottom - cy : top - cy) / dy;
    const k = Math.min(kx, ky, 1);
    return [cx + dx * k, cy + dy * k];
  }

  /** HUD minimap: static city + ownership, events, armies, view rectangle. */
  drawMinimap(m: CanvasRenderingContext2D, w: number, h: number, world: World, timeMs: number): void {
    if (!this.city) this.city = new CityArt(world.map);
    if (!this.miniBase || this.miniBase.width !== w) this.miniBase = this.city.minimapBase(w, h);
    const sx = w / world.map.width;
    const sy = h / world.map.height;
    m.clearRect(0, 0, w, h);
    m.drawImage(this.miniBase, 0, 0);
    for (const b of world.buildings) {
      const s = world.map.solids[b.solid]!;
      m.fillStyle = b.owner >= 0 ? this.color(b.owner) : '#FFD25A';
      m.globalAlpha = b.owner >= 0 ? 0.9 : 0.5;
      m.fillRect(s.x * sx, s.y * sy, s.w * sx, s.h * sy);
    }
    m.globalAlpha = 1;
    m.fillStyle = 'rgba(185,198,218,0.55)';
    for (const u of world.units) if (u.role === 'neutral' && u.active) m.fillRect(u.x * sx - 0.5, u.y * sy - 0.5, 1.5, 1.5);
    if (world.radar) {
      // Online: coarse server-side radar of every army (x/10, y/10, owner triples).
      const r = world.radar;
      for (let i = 0; i + 2 < r.length; i += 3) {
        m.fillStyle = rgba(this.color(r[i + 2]!), 0.7);
        m.fillRect(r[i]! * 10 * sx - 0.75, r[i + 1]! * 10 * sy - 0.75, 1.8, 1.8);
      }
    } else {
      for (const p of world.players) {
        if (p.followerCount === 0) continue;
        m.fillStyle = rgba(this.color(p.id), 0.7);
        for (let i = 0; i < p.followers.length; i += 2) {
          const u = world.unit(p.followers[i]!);
          if (u) m.fillRect(u.x * sx - 0.75, u.y * sy - 0.75, 1.8, 1.8);
        }
      }
    }
    // Portals (linked pairs) and pickups on the minimap.
    for (const q of world.portals) {
      const e2 = world.portals[q.exit];
      const col = PORTAL_COLORS[q.pair % PORTAL_COLORS.length]!;
      if (e2 && q.id < q.exit) {
        m.strokeStyle = rgba(col, 0.35);
        m.setLineDash([2, 3]);
        m.beginPath();
        m.moveTo(q.x * sx, q.y * sy);
        m.lineTo(e2.x * sx, e2.y * sy);
        m.stroke();
        m.setLineDash([]);
      }
      m.strokeStyle = col;
      m.lineWidth = 1.5;
      m.beginPath();
      m.arc(q.x * sx, q.y * sy, 3.2, 0, Math.PI * 2);
      m.stroke();
    }
    for (const q of world.pickups) {
      m.fillStyle = q.kind === 'crate' ? RARITY_COLORS[q.rarity]! : q.kind === 'capsule' ? '#8CFF5A' : '#7FDBFF';
      m.fillRect(q.x * sx - 1.5, q.y * sy - 1.5, 3, 3);
    }
    const ev = world.arenaEvent;
    if (ev && Math.sin(timeMs / 150) > -0.3) {
      m.fillStyle = EVENT_COLORS[ev.type] ?? '#FFB23E';
      m.font = '900 11px system-ui, sans-serif';
      m.textAlign = 'center';
      m.textBaseline = 'middle';
      m.fillText(EVENT_ICONS[ev.type] ?? '!', ev.x * sx, ev.y * sy);
    }
    for (const p of world.players) {
      if (!p.alive) continue;
      const c = world.core(p);
      m.save();
      m.translate(c.x * sx, c.y * sy);
      m.rotate(c.angle);
      m.fillStyle = this.color(p.id);
      m.strokeStyle = p.id === this.opts.localId ? '#FFFFFF' : 'rgba(0,0,0,0.8)';
      m.lineWidth = 1.2;
      m.beginPath();
      m.moveTo(6, 0);
      m.lineTo(-4, -4);
      m.lineTo(-2, 0);
      m.lineTo(-4, 4);
      m.closePath();
      m.fill();
      m.stroke();
      m.restore();
    }
    // View rectangle.
    m.strokeStyle = 'rgba(255,255,255,0.6)';
    m.lineWidth = 1;
    const vw = (this.w / this.zoom) * sx;
    const vh = (this.h / this.zoom) * sy;
    m.strokeRect(this.camX * sx - vw / 2, this.camY * sy - vh / 2, vw, vh);
  }
}

export function teamBody(color: string): string {
  return shade(color, -0.05);
}

export function classLabel(cls: UnitClass): string {
  return cls.toUpperCase();
}

export function isNeutral(u: Unit): boolean {
  return u.owner === NEUTRAL;
}

export { angleDiff };
