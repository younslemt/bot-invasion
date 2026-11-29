/**
 * Procedural top-down robot sprites, baked once into offscreen canvases.
 *
 * Every robot has: a soft ground shadow (unrotated), a chassis with treads
 * (rotates with movement, 2 tread frames), and a head/turret with a glowing
 * sensor visor (rotates with aim). Classes and commander tiers have distinct
 * silhouettes; team identity is carried by the chassis colour and trims.
 * Sprites face +X (angle 0). Swap this module for an atlas loader when
 * professional art arrives: the renderer only calls the getters below.
 */
import type { UnitClass } from '../../shared/config.ts';
import { shade } from './palette.ts';

const PX = 3;
const EXT = 2.3;
const cache = new Map<string, HTMLCanvasElement>();

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Half-size in body radii. */
  ext: number;
}

function bake(key: string, radius: number, ext: number, draw: (g: CanvasRenderingContext2D) => void): Sprite {
  let c = cache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const size = Math.ceil(radius * ext * 2 * PX);
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.translate(size / 2, size / 2);
    g.scale(radius * PX, radius * PX);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    draw(g);
    cache.set(key, c);
  }
  return { canvas: c, ext };
}

const OUT = 'rgba(3,6,16,0.92)';

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

function poly(g: CanvasRenderingContext2D, pts: [number, number][]): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

function metal(g: CanvasRenderingContext2D, base: string): CanvasGradient {
  const gr = g.createLinearGradient(-0.8, -1, 0.8, 1);
  gr.addColorStop(0, shade(base, 0.35));
  gr.addColorStop(0.5, base);
  gr.addColorStop(1, shade(base, -0.4));
  return gr;
}

function treads(g: CanvasRenderingContext2D, len: number, y: number, w: number, frame: number): void {
  for (const s of [-1, 1]) {
    g.fillStyle = '#151a26';
    g.strokeStyle = OUT;
    g.lineWidth = 0.08;
    rr(g, -len, s * y - w / 2, len * 2, w, w * 0.45);
    g.fill();
    g.stroke();
    g.strokeStyle = 'rgba(150,165,190,0.55)';
    g.lineWidth = 0.06;
    const step = 0.28;
    for (let x = -len + step * (frame ? 0.5 : 0) + 0.08; x < len - 0.05; x += step) {
      g.beginPath();
      g.moveTo(x, s * y - w / 2 + 0.05);
      g.lineTo(x, s * y + w / 2 - 0.05);
      g.stroke();
    }
  }
}

function visor(g: CanvasRenderingContext2D, x: number, w: number, h: number, eye: string): void {
  g.fillStyle = '#070b18';
  rr(g, x - w / 2, -h / 2, w, h, h * 0.45);
  g.fill();
  g.fillStyle = eye;
  g.shadowColor = eye;
  g.shadowBlur = 6;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(x + w * 0.12, s * h * 0.22, w * 0.18, h * 0.16, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.shadowBlur = 0;
}

/** Soft round shadow, shared by everything. */
export function shadowSprite(): Sprite {
  return bake('shadow', 1, 1.6, (g) => {
    const gr = g.createRadialGradient(0, 0, 0.2, 0, 0, 1.5);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 1.5, 0, Math.PI * 2);
    g.fill();
  });
}

// --------------------------------------------------------------------- units

export function unitBody(cls: UnitClass, body: string, trim: string, radius: number, frame: number): Sprite {
  return bake(`b|${cls}|${body}|${trim}|${radius}|${frame}`, radius, EXT, (g) => {
    const m = metal(g, body);
    g.strokeStyle = OUT;
    g.lineWidth = 0.1;
    switch (cls) {
      case 'soldier':
        treads(g, 0.85, 0.72, 0.34, frame);
        g.fillStyle = m;
        poly(g, [
          [1.0, 0],
          [0.5, 0.68],
          [-0.75, 0.62],
          [-0.95, 0],
          [-0.75, -0.62],
          [0.5, -0.68],
        ]);
        g.fill();
        g.stroke();
        g.fillStyle = trim;
        poly(g, [
          [0.75, 0],
          [0.35, 0.4],
          [0.25, 0],
          [0.35, -0.4],
        ]);
        g.fill();
        break;
      case 'guardian':
        treads(g, 0.9, 0.82, 0.36, frame);
        g.fillStyle = m;
        poly(g, Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * Math.PI * 2) * 1.0, Math.sin((i / 6) * Math.PI * 2) * 1.0] as [number, number]));
        g.fill();
        g.stroke();
        // Front shield plate.
        g.fillStyle = trim;
        g.beginPath();
        g.arc(0, 0, 1.12, -0.95, 0.95);
        g.arc(0, 0, 0.86, 0.95, -0.95, true);
        g.closePath();
        g.fill();
        g.stroke();
        break;
      case 'hacker':
        treads(g, 0.7, 0.66, 0.3, frame);
        g.fillStyle = m;
        g.beginPath();
        g.arc(0, 0, 0.82, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.strokeStyle = trim;
        g.lineWidth = 0.07;
        g.beginPath();
        g.moveTo(-0.6, -0.3);
        g.lineTo(-0.2, -0.3);
        g.lineTo(0, -0.5);
        g.moveTo(-0.6, 0.3);
        g.lineTo(-0.2, 0.3);
        g.lineTo(0, 0.5);
        g.stroke();
        break;
      case 'medic':
        treads(g, 0.75, 0.66, 0.3, frame);
        g.fillStyle = metal(g, '#E8EEF8');
        rr(g, -0.85, -0.6, 1.7, 1.2, 0.4);
        g.fill();
        g.stroke();
        g.fillStyle = trim;
        rr(g, -0.85, -0.6, 0.35, 1.2, 0.2);
        g.fill();
        break;
      case 'golden':
        treads(g, 0.95, 0.8, 0.38, frame);
        g.fillStyle = metal(g, '#FFC83D');
        poly(g, [
          [1.05, 0],
          [0.55, 0.78],
          [-0.8, 0.7],
          [-1.05, 0],
          [-0.8, -0.7],
          [0.55, -0.78],
        ]);
        g.fill();
        g.stroke();
        g.fillStyle = trim;
        g.beginPath();
        g.arc(-0.35, 0, 0.22, 0, Math.PI * 2);
        g.fill();
        break;
      default:
        // worker
        treads(g, 0.78, 0.66, 0.3, frame);
        g.fillStyle = m;
        rr(g, -0.8, -0.6, 1.6, 1.2, 0.45);
        g.fill();
        g.stroke();
        g.fillStyle = shade(body, -0.25);
        rr(g, -0.75, -0.38, 0.45, 0.76, 0.12);
        g.fill();
        g.fillStyle = trim;
        rr(g, 0.42, -0.5, 0.22, 1.0, 0.1);
        g.fill();
    }
    // Top highlight.
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath();
    g.ellipse(-0.25, -0.35, 0.35, 0.14, -0.3, 0, Math.PI * 2);
    g.fill();
  });
}

export function unitHead(cls: UnitClass, body: string, eye: string, radius: number): Sprite {
  return bake(`h|${cls}|${body}|${eye}|${radius}`, radius, EXT, (g) => {
    g.strokeStyle = OUT;
    g.lineWidth = 0.09;
    const dome = metal(g, shade(body, cls === 'medic' ? 0.6 : 0.12));
    if (cls === 'soldier' || cls === 'golden') {
      // Gun barrel.
      g.fillStyle = '#2a3142';
      rr(g, 0.1, -0.13, cls === 'golden' ? 1.35 : 1.15, 0.26, 0.08);
      g.fill();
      g.stroke();
      g.fillStyle = '#9aa6bd';
      rr(g, cls === 'golden' ? 1.2 : 1.0, -0.16, 0.22, 0.32, 0.06);
      g.fill();
    }
    if (cls === 'hacker') {
      // Antenna dish behind the head.
      g.strokeStyle = '#9aa6bd';
      g.lineWidth = 0.1;
      g.beginPath();
      g.arc(-0.55, 0, 0.32, Math.PI * 0.55, Math.PI * 1.45);
      g.stroke();
      g.fillStyle = eye;
      g.beginPath();
      g.arc(-0.62, 0, 0.09, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = OUT;
      g.lineWidth = 0.09;
    }
    g.fillStyle = dome;
    g.beginPath();
    g.arc(0, 0, cls === 'guardian' ? 0.48 : 0.44, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    if (cls === 'medic') {
      g.fillStyle = '#FF4D6A';
      g.fillRect(-0.24, -0.07, 0.3, 0.14);
      g.fillRect(-0.16, -0.15, 0.14, 0.3);
    }
    visor(g, 0.2, 0.36, 0.5, eye);
  });
}

// --------------------------------------------------------------------- commanders

export function commanderBody(tier: number, body: string, trim: string, radius: number, frame: number): Sprite {
  return bake(`cb|${tier}|${body}|${trim}|${radius}|${frame}`, radius, EXT + 0.2, (g) => {
    const m = metal(g, body);
    const dark = shade(body, -0.45);
    g.strokeStyle = OUT;
    g.lineWidth = 0.08;
    const heavy = tier >= 5;
    treads(g, heavy ? 0.95 : 0.85, heavy ? 0.82 : 0.74, heavy ? 0.36 : 0.3, frame);
    // Shoulder plates (Hunter+).
    if (tier >= 1) {
      g.fillStyle = dark;
      for (const s of [-1, 1]) {
        poly(g, [
          [0.55, s * 0.55],
          [0.2, s * 1.02],
          [-0.55, s * 1.0],
          [-0.6, s * 0.55],
        ]);
        g.fill();
        g.stroke();
      }
    }
    // Fins / spikes (Warlord+).
    if (tier >= 3) {
      g.fillStyle = trim;
      for (const s of [-1, 1]) {
        poly(g, [
          [-0.4, s * 0.95],
          [-1.25, s * (tier >= 4 ? 1.35 : 1.15)],
          [-0.85, s * 0.6],
        ]);
        g.fill();
        g.stroke();
      }
    }
    // Chassis.
    g.fillStyle = m;
    if (tier === 0) {
      poly(g, [
        [1.05, 0],
        [0.3, 0.62],
        [-0.85, 0.5],
        [-0.7, 0],
        [-0.85, -0.5],
        [0.3, -0.62],
      ]);
    } else if (tier < 5) {
      poly(g, [
        [1.0, 0],
        [0.55, 0.72],
        [-0.7, 0.75],
        [-1.0, 0.3],
        [-1.0, -0.3],
        [-0.7, -0.75],
        [0.55, -0.72],
      ]);
    } else {
      rr(g, -1.05, -0.85, 2.05, 1.7, 0.35);
    }
    g.fill();
    g.stroke();
    // Armour panel lines + team stripe.
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(-0.6, -0.45);
    g.lineTo(0.45, -0.45);
    g.moveTo(-0.6, 0.45);
    g.lineTo(0.45, 0.45);
    g.stroke();
    g.fillStyle = trim;
    rr(g, -0.95, -0.12, 0.5, 0.24, 0.08);
    g.fill();
    // Reactor core glow.
    g.fillStyle = '#ffffff';
    g.shadowColor = trim;
    g.shadowBlur = 10;
    g.beginPath();
    g.arc(-0.45, 0, tier >= 6 ? 0.2 : 0.14, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    // Omega halo.
    if (tier >= 7) {
      g.strokeStyle = trim;
      g.lineWidth = 0.07;
      g.setLineDash([0.18, 0.12]);
      g.beginPath();
      g.arc(0, 0, 1.45, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.beginPath();
    g.ellipse(-0.1, -0.4, 0.45, 0.13, -0.2, 0, Math.PI * 2);
    g.fill();
  });
}

export function commanderTurret(tier: number, body: string, eye: string, radius: number): Sprite {
  return bake(`ct|${tier}|${body}|${eye}|${radius}`, radius, EXT + 0.2, (g) => {
    g.strokeStyle = OUT;
    g.lineWidth = 0.07;
    const guns = tier >= 4 ? 3 : tier >= 2 ? 2 : 1;
    const len = 1.05 + Math.min(tier, 4) * 0.06;
    for (let i = 0; i < guns; i++) {
      const y = guns === 1 ? 0 : guns === 2 ? (i === 0 ? -0.22 : 0.22) : (i - 1) * 0.28;
      g.fillStyle = '#262d3d';
      rr(g, 0.15, y - 0.09, len, 0.18, 0.06);
      g.fill();
      g.stroke();
      g.fillStyle = eye;
      g.fillRect(len + 0.05, y - 0.06, 0.08, 0.12);
    }
    if (tier >= 5) {
      // Heavy cannon on the left shoulder.
      g.fillStyle = '#3a4256';
      rr(g, -0.3, 0.42, 1.25, 0.3, 0.1);
      g.fill();
      g.stroke();
      g.fillStyle = '#FFB23E';
      g.fillRect(0.9, 0.48, 0.1, 0.18);
    }
    if (tier >= 7) {
      g.fillStyle = '#5A8CFF';
      rr(g, -0.3, -0.72, 1.0, 0.26, 0.1);
      g.fill();
      g.stroke();
    }
    const dome = metal(g, shade(body, 0.18));
    g.fillStyle = dome;
    g.beginPath();
    g.arc(0, 0, 0.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    visor(g, 0.22, 0.42, 0.56, eye);
    // Antenna (Commander+).
    if (tier >= 2) {
      g.strokeStyle = '#aab4c8';
      g.lineWidth = 0.06;
      g.beginPath();
      g.moveTo(-0.2, -0.3);
      g.lineTo(-0.7, -0.75);
      g.stroke();
      g.fillStyle = eye;
      g.beginPath();
      g.arc(-0.7, -0.75, 0.09, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// --------------------------------------------------------------------- effects & items

export function boltSprite(color: string, big: boolean): Sprite {
  return bake(`bolt|${color}|${big}`, 1, 3, (g) => {
    g.globalCompositeOperation = 'lighter';
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, big ? 1.6 : 1.2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(0, 0, big ? 1.6 : 2.6, big ? 1.6 : 0.8, 0, 0, Math.PI * 2);
    g.fill();
  });
}

export function glowSprite(color: string): Sprite {
  return bake(`glow|${color}`, 1, 1.05, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
  });
}

export function crateSprite(): Sprite {
  return bake('supply', 1, 1.6, (g) => {
    g.fillStyle = '#2b3448';
    g.strokeStyle = '#FFB23E';
    g.lineWidth = 0.1;
    rr(g, -1, -1, 2, 2, 0.2);
    g.fill();
    g.stroke();
    g.strokeStyle = 'rgba(255,178,62,0.7)';
    g.beginPath();
    g.moveTo(-1, -1);
    g.lineTo(1, 1);
    g.moveTo(1, -1);
    g.lineTo(-1, 1);
    g.stroke();
    g.fillStyle = '#FFB23E';
    g.beginPath();
    g.arc(0, 0, 0.35, 0, Math.PI * 2);
    g.fill();
  });
}

/** Portrait for menus / collection: full robot, head aligned, facing up-right. */
export function renderPortrait(kind: { cls?: UnitClass; tier?: number }, body: string, sizePx: number, eye = '#F4FBFF'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = Math.round(sizePx * dpr);
  c.style.width = c.style.height = `${sizePx}px`;
  const g = c.getContext('2d')!;
  g.translate(c.width / 2, c.height / 2);
  g.rotate(-Math.PI / 2 + 0.35);
  const scale = c.width / (2 * 2.6);
  const trim = shade(body, 0.45);
  const parts = kind.tier !== undefined ? [commanderBody(kind.tier, body, trim, 20, 0), commanderTurret(kind.tier, body, eye, 20)] : [unitBody(kind.cls ?? 'worker', body, trim, 12, 0), unitHead(kind.cls ?? 'worker', body, eye, 12)];
  for (const sp of parts) {
    const s = sp.ext * scale;
    g.drawImage(sp.canvas, -s, -s, s * 2, s * 2);
  }
  return c;
}
