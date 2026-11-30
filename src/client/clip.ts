/**
 * Viral Replay, client side: re-simulates the match from its input log,
 * finds the best moments and records a vertical 9:16 clip (540×960, ~13 s)
 * entirely on the player's device (canvas.captureStream + MediaRecorder).
 * The server never records video: it only keeps the input log.
 */
import { CONFIG } from '../shared/config.ts';
import type { GameEvent } from '../shared/types.ts';
import { HighlightScanner, type Highlight } from '../sim/highlights.ts';
import { ReplayPlayer, type Replay } from '../sim/replay.ts';
import { Fx } from './render/fx.ts';
import { Renderer } from './render/renderer.ts';
import { t } from './strings.ts';

export const CLIP_W = 540;
export const CLIP_H = 960;
const END_CARD_FRAMES = 36;

export interface ScanResult {
  highlights: Highlight[];
  finalRank: number;
}

/** Re-simulate in slices so the UI stays responsive. */
export async function scanHighlights(replay: Replay, me: number, onProgress: (p: number) => void): Promise<ScanResult> {
  const sc = new HighlightScanner(replay, me);
  for (;;) {
    const t0 = performance.now();
    let done = false;
    while (!done && performance.now() - t0 < 28) done = sc.advance(15);
    onProgress(sc.progress);
    if (done) break;
    await new Promise((r) => setTimeout(r, 0));
  }
  return { highlights: sc.result(3), finalRank: sc.finalRank };
}

export function caption(h: Highlight): string {
  const n = String(h.detail);
  switch (h.kind) {
    case 'chain':
      return t('hlChain').replace('{n}', n);
    case 'steal':
      return t('hlSteal');
    case 'kill':
      return t('hlKill');
    case 'evolve':
      return t('hlEvolve').replace('{n}', CONFIG.tiers[h.detail]?.name ?? n);
    case 'event':
      return t('hlEvent');
    case 'comeback':
      return t('hlComeback').replace('{n}', n);
    case 'victory':
      return t('hlVictory');
    default:
      return t('hlBattle');
  }
}

function pickMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}

export interface ClipOptions {
  colorblind: boolean;
  finalRank: number;
  link: string;
  /** Element that shows the clip while it is recorded (the canvas is appended to it). */
  preview?: HTMLElement;
  onProgress?: (p: number) => void;
}

export interface ClipResult {
  blob: Blob;
  ext: 'mp4' | 'webm' | 'png';
  video: boolean;
}

function fxFor(fx: Fx, e: GameEvent, color: (id: number) => string): void {
  switch (e.t) {
    case 'shot':
      fx.flash(e.x, e.y, e.angle, color(e.player), 1);
      break;
    case 'destroyed':
      fx.debris(e.x, e.y, color(e.owner), 8);
      fx.burst(e.x, e.y, '#FFB347', 10, 160);
      break;
    case 'hackSuccess':
      fx.ring(e.x, e.y, color(e.player), 6, 46, 0.5, 3);
      if (e.chain > 0) fx.text(e.x, e.y - 30, `x${e.chain + 1}`, '#FFE66D', 22, 1);
      break;
    case 'commanderDown':
      fx.burst(e.x, e.y, '#FF5A5A', 40, 320, 3, 0.8);
      fx.ring(e.x, e.y, '#FFFFFF', 10, 140, 0.7, 5);
      fx.addShake(10);
      break;
    default:
  }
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

function overlay(ctx: CanvasRenderingContext2D, h: Highlight, progress: number, link: string, frameInClip: number): void {
  const W = CLIP_W;
  const H = CLIP_H;
  // Top band: brand + replay tag.
  const g = ctx.createLinearGradient(0, 0, 0, 150);
  g.addColorStop(0, 'rgba(6,10,22,0.92)');
  g.addColorStop(1, 'rgba(6,10,22,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 150);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7FDBFF';
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillText('BOT INVASION', W / 2, 58);
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('Connect. Infect. Conquer.', W / 2, 84);
  ctx.fillStyle = '#FF4D6D';
  roundRect(ctx, 18, 20, 86, 26, 6);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText(`● ${t('replayTag')}`, 61, 38);
  // Caption pops in.
  const pop = Math.min(1, frameInClip / 10);
  ctx.save();
  ctx.translate(W / 2, 168);
  ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
  ctx.globalAlpha = pop;
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  const cap = caption(h);
  ctx.strokeText(cap, 0, 0);
  ctx.fillStyle = '#FFE66D';
  ctx.fillText(cap, 0, 0);
  ctx.restore();
  // Bottom band: slogan + CTA + progress.
  const b = ctx.createLinearGradient(0, H - 190, 0, H);
  b.addColorStop(0, 'rgba(6,10,22,0)');
  b.addColorStop(1, 'rgba(6,10,22,0.95)');
  ctx.fillStyle = b;
  ctx.fillRect(0, H - 190, W, 190);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText('One Bot. One Army. One Winner.', W / 2, H - 92);
  ctx.fillStyle = '#7FDBFF';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(t('clipCta'), W / 2, H - 62);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(link, W / 2, H - 38);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0, H - 6, W, 6);
  ctx.fillStyle = '#FF4D6D';
  ctx.fillRect(0, H - 6, W * progress, 6);
}

function endCard(ctx: CanvasRenderingContext2D, rank: number, link: string, k: number): void {
  const W = CLIP_W;
  const H = CLIP_H;
  ctx.fillStyle = `rgba(6,10,22,${Math.min(0.92, k * 2)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = Math.min(1, k * 2.5);
  ctx.textAlign = 'center';
  ctx.fillStyle = rank === 1 ? '#FFE66D' : '#FFFFFF';
  ctx.font = '900 120px system-ui, sans-serif';
  ctx.fillText(`#${rank}`, W / 2, H / 2 - 60);
  ctx.fillStyle = '#7FDBFF';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText('BOT INVASION', W / 2, H / 2 + 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('One Bot. One Army. One Winner.', W / 2, H / 2 + 62);
  ctx.fillStyle = '#FF4D6D';
  roundRect(ctx, W / 2 - 200, H / 2 + 100, 400, 58, 14);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 16px system-ui, sans-serif';
  ctx.fillText(t('clipCta'), W / 2, H / 2 + 135, 380);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(link, W / 2, H / 2 + 190);
  ctx.globalAlpha = 1;
}

/** Render one highlight into a 9:16 clip in real time (≈13 s). */
export async function recordClip(replay: Replay, h: Highlight, me: number, o: ClipOptions): Promise<ClipResult> {
  const canvas = document.createElement('canvas');
  canvas.width = CLIP_W;
  canvas.height = CLIP_H;
  canvas.className = 'clip-canvas';
  o.preview?.replaceChildren(canvas);
  const renderer = new Renderer(canvas, { reducedFx: false, colorblind: o.colorblind, localId: me, demo: false, youLabel: replay.setup.players[me]?.name ?? '' }, { w: CLIP_W, h: CLIP_H });
  renderer.zoomMul = 1.35;
  const ctx = canvas.getContext('2d')!;
  const fx = new Fx();
  const color = (id: number): string => renderer.color(id);
  const pl = new ReplayPlayer(replay);
  // Settle the camera one second before the clip starts.
  pl.seek(Math.max(0, h.startTick - CONFIG.tickRate));
  renderer.snapCamera(pl.world);
  while (!pl.done && pl.world.tick < h.startTick) {
    pl.step();
    renderer.render(pl.world, 1, fx, 1 / CONFIG.tickRate, performance.now());
  }

  const mime = pickMime();
  const total = h.endTick - h.startTick + END_CARD_FRAMES;
  let chunks: Blob[] = [];
  let rec: MediaRecorder | null = null;
  const stream = mime && 'captureStream' in canvas ? canvas.captureStream(CONFIG.tickRate) : null;
  if (stream && mime) {
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_500_000 });
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.start(250);
  }

  let poster: Blob | null = null;
  const keyFrame = Math.max(0, h.endTick - h.startTick - 3 * CONFIG.tickRate);
  await new Promise<void>((resolve) => {
    let frame = 0;
    const t0 = performance.now();
    const loop = (): void => {
      // Advance in wall-clock time so the recorded clip plays at real speed.
      const target = Math.min(total, Math.floor(((performance.now() - t0) / 1000) * CONFIG.tickRate) + 1);
      while (frame < target) {
        const inClip = frame < h.endTick - h.startTick;
        if (inClip && !pl.done) {
          pl.step();
          for (const e of pl.world.events) fxFor(fx, e, color);
        }
        frame++;
      }
      const dt = 1 / CONFIG.tickRate;
      fx.update(dt);
      renderer.render(pl.world, 1, fx, dt, performance.now());
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const clipFrames = h.endTick - h.startTick;
      if (frame <= clipFrames) overlay(ctx, h, frame / clipFrames, o.link, frame);
      else endCard(ctx, o.finalRank, o.link, (frame - clipFrames) / END_CARD_FRAMES);
      o.onProgress?.(frame / total);
      if (!poster && frame >= keyFrame) {
        poster = new Blob([]); // placeholder so we only grab once
        canvas.toBlob((b) => {
          if (b) poster = b;
        }, 'image/png');
      }
      if (frame >= total) resolve();
      else requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });

  if (rec) {
    await new Promise<void>((r) => {
      rec!.onstop = () => r();
      rec!.stop();
    });
    stream?.getTracks().forEach((tr) => tr.stop());
    const type = mime!.split(';')[0]!;
    const blob = new Blob(chunks, { type });
    chunks = [];
    return { blob, ext: type === 'video/mp4' ? 'mp4' : 'webm', video: true };
  }
  const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return { blob: png ?? (poster as Blob | null) ?? new Blob([], { type: 'image/png' }), ext: 'png', video: false };
}

/** Native share sheet with the file when supported (mobile → TikTok / Reels / Shorts), else download. */
export async function shareClip(clip: ClipResult, text: string, url: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const name = `bot-invasion-${Date.now()}.${clip.ext}`;
  const file = new File([clip.blob], name, { type: clip.blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if ('share' in navigator && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, url });
      return 'shared';
    } catch (e) {
      // User dismissed the sheet → stop; share not permitted (e.g. embedded frame) → save instead.
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
    }
  }
  return (await downloadClip(clip, name)) ? 'downloaded' : 'cancelled';
}

interface DownloadsNs {
  save(r: { filename: string; data: Blob }): Promise<{ status: string }>;
}
let downloadsNs: Promise<DownloadsNs | null> | null = null;
/** Inside a claude.ai artifact, file saves go through the host's `downloads` capability. */
export function hostDownloads(): Promise<DownloadsNs | null> {
  if (!downloadsNs) {
    const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
    downloadsNs = c?.use ? c.use('downloads').then((x) => (x as DownloadsNs | null) ?? null).catch(() => null) : Promise.resolve(null);
  }
  return downloadsNs;
}

export async function downloadClip(clip: ClipResult, name = `bot-invasion-${Date.now()}.${clip.ext}`): Promise<boolean> {
  const host = await hostDownloads();
  if (host) {
    try {
      await host.save({ filename: name, data: clip.blob });
      return true;
    } catch {
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(clip.blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  return true;
}
