/** In-match HUD (DOM overlay). Only touches the DOM when a value changes. */
import { CONFIG } from '../../shared/config.ts';
import type { World } from '../../sim/world.ts';
import { t } from '../strings.ts';
import type { Renderer } from '../render/renderer.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export class Hud {
  readonly root: HTMLDivElement;
  readonly pauseBtn: HTMLButtonElement;
  readonly shieldBtn: HTMLButtonElement;
  readonly boostBtn: HTMLButtonElement;
  private readonly timer: HTMLDivElement;
  private readonly rank: HTMLSpanElement;
  private readonly count: HTMLSpanElement;
  private readonly banner: HTMLDivElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly mctx: CanvasRenderingContext2D;
  private readonly board: HTMLOListElement;
  private readonly energyFill: HTMLDivElement;
  private readonly energyVal: HTMLDivElement;
  private readonly center: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly fps: HTMLDivElement;
  private cache = new Map<string, string>();
  private toastUntil = 0;
  private bannerUntil = 0;
  private centerUntil = 0;
  private minimapAt = 0;
  private readonly mapSize = 104;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud hidden');
    const top = el('div', 'hud-top');
    const left = el('div', 'hud-left');
    this.pauseBtn = el('button', 'pause-btn', '<span></span><span></span>');
    this.pauseBtn.setAttribute('aria-label', t('paused'));
    this.timer = el('div', 'timer', '3:00');
    left.append(this.pauseBtn, this.timer);

    const mid = el('div', 'hud-center');
    const count = el('div', 'count');
    this.rank = el('span', 'rank', '#1');
    this.count = el('span', 'num', '1');
    count.append(this.rank, this.count, el('span', 'lbl', t('robots')));
    this.banner = el('div', 'banner');
    mid.append(count, this.banner);

    const right = el('div', 'hud-right');
    this.minimap = el('canvas', 'minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.minimap.width = this.minimap.height = this.mapSize * dpr;
    this.minimap.style.width = this.minimap.style.height = `${this.mapSize}px`;
    this.mctx = this.minimap.getContext('2d')!;
    this.mctx.scale(dpr, dpr);
    this.board = el('ol', 'board');
    right.append(this.minimap, this.board);
    top.append(left, mid, right);

    const bottom = el('div', 'hud-bottom');
    const energy = el('div', 'energy');
    const bar = el('div', 'bar');
    this.energyFill = el('div', 'fill');
    bar.append(this.energyFill);
    this.energyVal = el('div', 'val', '60');
    energy.append(el('div', 'ico', '⚡'), bar, this.energyVal);

    const abilities = el('div', 'abilities');
    this.boostBtn = el(
      'button',
      'ab ab-boost',
      `<div class="cd"></div><span class="glyph">»</span><span class="name">${t('overclock')}</span><span class="cost">⚡${CONFIG.abilities.overclock.cost}</span>`,
    );
    this.shieldBtn = el(
      'button',
      'ab ab-shield',
      `<div class="cd"></div><span class="glyph">⬡</span><span class="name">${t('shield')}</span><span class="cost">⚡${CONFIG.abilities.shield.cost}</span>`,
    );
    abilities.append(this.boostBtn, this.shieldBtn);
    bottom.append(energy, abilities);

    this.center = el('div', 'center-msg');
    this.hint = el('div', 'hint');
    this.toastEl = el('div', 'toast');
    this.fps = el('div', 'fps');
    this.root.append(top, bottom, this.center, this.hint, this.toastEl, this.fps);
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    if (on) {
      this.cache.clear();
      this.banner.classList.remove('show');
      this.center.classList.remove('show');
      this.toastEl.classList.remove('show');
      this.hint.classList.remove('show');
    }
  }

  private set(key: string, value: string, apply: () => void): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply();
  }

  toast(text: string, now: number): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastUntil = now + 1300;
  }

  bannerMsg(text: string, kind: 'warn' | 'event' | 'frenzy', now: number, ms = 3200): void {
    this.banner.textContent = text;
    this.banner.className = `banner show ${kind}`;
    this.bannerUntil = now + ms;
  }

  centerMsg(html: string, now: number, ms: number, cls = ''): void {
    this.center.innerHTML = html;
    this.center.className = `center-msg show ${cls}`;
    this.centerUntil = now + ms;
  }

  hintMsg(text: string | null): void {
    this.set('hint', text ?? '', () => {
      if (text) {
        this.hint.textContent = text;
        this.hint.classList.add('show');
      } else this.hint.classList.remove('show');
    });
  }

  setFps(text: string | null): void {
    this.fps.textContent = text ?? '';
    this.fps.style.display = text ? 'block' : 'none';
  }

  update(world: World, localId: number, renderer: Renderer, now: number): void {
    const p = world.players[localId]!;
    const secs = Math.ceil(world.timeLeftSec);
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    this.set('timer', `${mm}:${ss}|${world.frenzy}`, () => {
      this.timer.textContent = `${mm}:${ss}`;
      this.timer.classList.toggle('frenzy', world.frenzy);
    });

    const ranking = world.getRanking();
    const mine = ranking.find((r) => r.playerId === localId)!;
    this.set('rank', String(mine.rank), () => {
      this.rank.textContent = `#${mine.rank}`;
      this.rank.classList.toggle('first', mine.rank === 1);
    });
    this.set('count', String(mine.robots), () => {
      this.count.textContent = String(mine.robots);
      this.count.classList.remove('bump');
      void this.count.offsetWidth;
      this.count.classList.add('bump');
    });

    const boardKey = ranking.map((r) => `${r.playerId}:${r.robots}`).join(',');
    this.set('board', boardKey, () => {
      this.board.innerHTML = ranking
        .map((r) => {
          const col = renderer.color(r.playerId);
          const me = r.playerId === localId ? ' me' : '';
          const name = r.playerId === localId ? t('you') : r.name;
          return `<li class="${me}"><i style="background:${col}"></i><span>${name}</span><b>${r.robots}</b></li>`;
        })
        .join('');
    });

    const e = Math.round(p.energy);
    this.set('energy', String(e), () => {
      this.energyFill.style.width = `${(p.energy / CONFIG.energy.max) * 100}%`;
      this.energyVal.textContent = String(e);
    });

    const ab = (btn: HTMLButtonElement, readyAt: number, cdSec: number, cost: number, activeUntil: number, key: string): void => {
      const cdLeft = Math.max(0, readyAt - world.tick) / CONFIG.tickRate;
      const frac = cdLeft > 0 ? cdLeft / cdSec : 0;
      const active = world.tick < activeUntil;
      const affordable = p.energy >= cost;
      const state = `${Math.round(frac * 40)}|${active}|${affordable}|${p.alive}`;
      this.set(key, state, () => {
        (btn.firstElementChild as HTMLElement).style.setProperty('--p', String(frac));
        btn.classList.toggle('cooling', frac > 0);
        btn.classList.toggle('active', active);
        btn.classList.toggle('poor', !affordable && frac === 0);
        btn.disabled = !p.alive;
      });
    };
    ab(this.shieldBtn, p.shieldReadyAt, CONFIG.abilities.shield.cooldownSec, CONFIG.abilities.shield.cost, p.shieldUntil, 'shieldBtn');
    ab(this.boostBtn, p.boostReadyAt, CONFIG.abilities.overclock.cooldownSec, CONFIG.abilities.overclock.cost, p.boostUntil, 'boostBtn');

    if (now > this.toastUntil) this.toastEl.classList.remove('show');
    if (now > this.bannerUntil) this.banner.classList.remove('show');
    if (now > this.centerUntil) this.center.classList.remove('show');

    if (now - this.minimapAt > 120) {
      this.minimapAt = now;
      renderer.drawMinimap(this.mctx, this.mapSize, world);
    }
  }
}
