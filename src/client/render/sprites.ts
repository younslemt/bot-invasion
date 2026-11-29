/**
 * Procedural robot sprites, baked once into offscreen canvases and reused
 * (one drawImage per robot per frame). The same function draws the
 * collection cards. Swap this module for an atlas loader when professional
 * art arrives: the renderer only asks for `getSprite(...)`.
 */
import type { RobotKind } from '../../shared/types.ts';
import { shade } from './palette.ts';

export type EyeState = 'open' | 'blink' | 'happy' | 'dizzy';
export type SpriteKind = RobotKind | 'virus' | 'healer' | 'ghost' | 'bomb' | 'chaos' | 'overlord';

const PX_PER_UNIT = 2.6;
/** Sprite canvas half-extent in body radii. */
const EXTENT = 1.9;

const cache = new Map<string, HTMLCanvasElement>();

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** World size of the canvas for a robot of radius r: r * EXTENT * 2. */
  extent: number;
}

export function getSprite(kind: SpriteKind, body: string, eye: string, radius: number, eyes: EyeState, core: boolean): Sprite {
  const key = `${kind}|${body}|${eye}|${radius}|${eyes}|${core ? 1 : 0}`;
  let c = cache.get(key);
  if (!c) {
    const size = Math.ceil(radius * EXTENT * 2 * PX_PER_UNIT);
    c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.translate(size / 2, size / 2);
    ctx.scale((radius * PX_PER_UNIT), (radius * PX_PER_UNIT));
    drawRobot(ctx, kind, body, eye, eyes, core);
    cache.set(key, c);
  }
  return { canvas: c, extent: EXTENT };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function polygon(ctx: CanvasRenderingContext2D, n: number, r: number, rot: number): void {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

/** Draw a robot in unit space (body radius = 1, centred on the origin). */
export function drawRobot(ctx: CanvasRenderingContext2D, kind: SpriteKind, body: string, eye: string, eyes: EyeState, core: boolean): void {
  const outline = 'rgba(4,8,20,0.9)';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Ground shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 1.05, 0.85, 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createLinearGradient(-0.6, -1, 0.6, 1);
  grad.addColorStop(0, shade(body, 0.35));
  grad.addColorStop(0.55, body);
  grad.addColorStop(1, shade(body, -0.35));

  // Kind-specific accessories behind the body.
  if (kind === 'speed') {
    ctx.fillStyle = shade(body, -0.25);
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.09;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 0.65, -0.1);
      ctx.lineTo(s * 1.45, 0.45);
      ctx.lineTo(s * 0.7, 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  if (kind === 'magnet') {
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#FF4D5E';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.09;
      roundRect(ctx, s * 0.55 - 0.18, -1.55, 0.36, 0.8, 0.12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F2F5FF';
      roundRect(ctx, s * 0.55 - 0.18, -1.62, 0.36, 0.3, 0.1);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Antenna(s).
  if (kind !== 'magnet') {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.2;
    const tips = core ? [-0.38, 0.38] : [0.15];
    for (const tx of tips) {
      ctx.beginPath();
      ctx.moveTo(tx * 0.6, -0.8);
      ctx.lineTo(tx, -1.38);
      ctx.stroke();
      ctx.strokeStyle = shade(body, -0.2);
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(tx * 0.6, -0.8);
      ctx.lineTo(tx, -1.38);
      ctx.stroke();
      ctx.fillStyle = eye;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.08;
      ctx.beginPath();
      ctx.arc(tx, -1.42, 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.2;
    }
  }

  // Body silhouette.
  ctx.fillStyle = grad;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.12;
  switch (kind) {
    case 'shield':
    case 'healer':
      polygon(ctx, 6, 1.08, Math.PI / 6);
      break;
    case 'speed':
      ctx.beginPath();
      ctx.ellipse(0, 0.02, 0.95, 0.9, 0, 0, Math.PI * 2);
      break;
    case 'bomb':
    case 'magnet':
    case 'ghost':
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      break;
    case 'virus':
      polygon(ctx, 8, 1.05, Math.PI / 8);
      break;
    case 'chaos':
      polygon(ctx, 5, 1.12, -Math.PI / 2);
      break;
    case 'overlord':
      roundRect(ctx, -1.05, -0.95, 2.1, 1.95, 0.35);
      break;
    default:
      roundRect(ctx, -1, -0.92, 2, 1.88, 0.55);
  }
  ctx.fill();
  ctx.stroke();

  if (kind === 'shield') {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.07;
    polygon(ctx, 6, 0.86, Math.PI / 6);
    ctx.stroke();
  }

  // Highlight.
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.beginPath();
  ctx.ellipse(-0.45, -0.58, 0.32, 0.14, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Visor.
  ctx.fillStyle = '#0A1022';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 0.05;
  roundRect(ctx, -0.66, -0.42, 1.32, 0.72, 0.3);
  ctx.fill();
  ctx.stroke();

  // Eyes.
  ctx.fillStyle = eye;
  ctx.strokeStyle = eye;
  ctx.shadowColor = eye;
  ctx.shadowBlur = 0.35 * 2.6 * 6;
  const ex = 0.3;
  const ey = -0.06;
  switch (eyes) {
    case 'open':
      for (const s of [-1, 1]) {
        roundRect(ctx, s * ex - 0.11, ey - 0.2, 0.22, 0.4, 0.1);
        ctx.fill();
      }
      break;
    case 'blink':
      for (const s of [-1, 1]) {
        roundRect(ctx, s * ex - 0.13, ey - 0.03, 0.26, 0.07, 0.03);
        ctx.fill();
      }
      break;
    case 'happy':
      ctx.lineWidth = 0.1;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * ex, ey + 0.08, 0.14, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      break;
    case 'dizzy':
      ctx.lineWidth = 0.08;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * ex - 0.11, ey - 0.11);
        ctx.lineTo(s * ex + 0.11, ey + 0.11);
        ctx.moveTo(s * ex + 0.11, ey - 0.11);
        ctx.lineTo(s * ex - 0.11, ey + 0.11);
        ctx.stroke();
      }
      break;
  }
  ctx.shadowBlur = 0;

  if (kind === 'bomb') {
    ctx.fillStyle = '#FFD23E';
    ctx.beginPath();
    ctx.arc(0.55, -1.0, 0.18, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'overlord') {
    ctx.fillStyle = '#FFD23E';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(-0.55, -0.9);
    ctx.lineTo(-0.45, -1.35);
    ctx.lineTo(-0.15, -1.05);
    ctx.lineTo(0, -1.45);
    ctx.lineTo(0.15, -1.05);
    ctx.lineTo(0.45, -1.35);
    ctx.lineTo(0.55, -0.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** Render a sprite at an arbitrary pixel size (UI cards, logo). */
export function renderPortrait(kind: SpriteKind, body: string, eye: string, sizePx: number, eyes: EyeState = 'open'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = Math.round(sizePx * dpr);
  c.style.width = c.style.height = `${sizePx}px`;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2 + c.height * 0.05);
  const s = c.width / (EXTENT * 2);
  ctx.scale(s, s);
  drawRobot(ctx, kind, body, eye, eyes, false);
  return c;
}
