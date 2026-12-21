/** Landscape-first in-match HUD (DOM overlay). Touches the DOM only on change. */
import { BUFFS } from '../../shared/types.ts';
import { CONFIG } from '../../shared/config.ts';
import type { ArenaEventType } from '../../shared/types.ts';
import type { World } from '../../sim/world.ts';
import { EVENT_ICONS, type Renderer } from '../render/renderer.ts';
import { t, type StringKey } from '../strings.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

const EV_KEYS: Record<ArenaEventType, [StringKey, StringKey]> = {
  supplyDrop: ['evSupplyDrop', 'evSupplyDropHint'],
  goldenRobot: ['evGoldenRobot', 'evGoldenRobotHint'],
  dataHeist: ['evDataHeist', 'evDataHeistHint'],
  energyRush: ['evEnergyRush', 'evEnergyRushHint'],
  bountyHunt: ['evBountyHunt', 'evBountyHuntHint'],
};

export class Hud {
  readonly root: HTMLDivElement;
  readonly pauseBtn: HTMLButtonElement;
  readonly fireBtn: HTMLButtonElement;
  private readonly buffsEl: HTMLDivElement;
  readonly hackBtn: HTMLButtonElement;
  readonly shieldBtn: HTMLButtonElement;
  readonly dashBtn: HTMLButtonElement;
  readonly megaBtn: HTMLButtonElement;
  private readonly tierEl: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly enFill: HTMLDivElement;
  private readonly enVal: HTMLSpanElement;
  private readonly weaponEl: HTMLDivElement;
  private readonly timer: HTMLDivElement;
  private readonly army: HTMLSpanElement;
  private readonly rank: HTMLSpanElement;
  private readonly evBox: HTMLDivElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly mctx: CanvasRenderingContext2D;
  private readonly board: HTMLOListElement;
  private readonly center: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly feed: HTMLDivElement;
  private readonly fps: HTMLDivElement;
  private readonly net: HTMLDivElement;
  private cache = new Map<string, string>();
  private toastUntil = 0;
  private centerUntil = 0;
  private minimapAt = 0;
  private mw = 150;
  private mh = 108;

  /** Container for overlays owned by the session (onboarding coach). */
  get rootEl(): HTMLElement {
    return this.root;
  }

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud hidden');

    const status = el('div', 'status');
    this.pauseBtn = el('button', 'pause-btn', '<span></span><span></span>');
    this.pauseBtn.setAttribute('aria-label', t('paused'));
    const card = el('div', 'status-card');
    this.tierEl = el('div', 'tier', 'SCOUT');
    const hp = el('div', 'bar hp', '<i></i>');
    this.hpFill = hp.firstElementChild as HTMLDivElement;
    const en = el('div', 'bar en', '<i></i><span>60</span>');
    this.enFill = en.firstElementChild as HTMLDivElement;
    this.enVal = en.lastElementChild as HTMLSpanElement;
    this.weaponEl = el('div', 'weapon', 'PULSE');
    this.buffsEl = el('div', 'buffs');
    card.append(this.tierEl, hp, en, this.weaponEl, this.buffsEl);
    status.append(this.pauseBtn, card);

    const top = el('div', 'topc');
    const line = el('div', 'topline');
    this.timer = el('div', 'timer', '5:00');
    const armyBox = el('div', 'army');
    this.rank = el('span', 'rank', '#1');
    this.army = el('span', 'num', '1');
    armyBox.append(this.rank, this.army, el('span', 'lbl', t('robots')));
    line.append(this.timer, armyBox);
    this.evBox = el('div', 'evbox');
    top.append(line, this.evBox);

    const right = el('div', 'rightc');
    this.minimap = el('canvas', 'minimap');
    this.mctx = this.minimap.getContext('2d')!;
    this.board = el('ol', 'board');
    right.append(this.minimap, this.board);
    this.sizeMinimap();

    const ab = el('div', 'abilities');
    const btn = (cls: string, glyph: string, name: string, cost: number): HTMLButtonElement =>
      el('button', `ab ${cls}`, `<div class="cd"></div><span class="glyph">${glyph}</span><span class="name">${name}</span><span class="cost">⚡${cost}</span>`);
    this.fireBtn = el('button', 'ab ab-fire', `<span class="glyph">✦</span><span class="name">${t('fire')}</span>`);
    this.fireBtn.setAttribute('aria-label', t('fire'));
    this.hackBtn = btn('ab-hack', '⌁', t('hack'), CONFIG.hack.cost);
    this.shieldBtn = btn('ab-shield', '⬡', t('shield'), CONFIG.shield.cost);
    this.dashBtn = btn('ab-dash', '»', t('dash'), CONFIG.dash.cost);
    this.megaBtn = el('button', 'ab ab-mega', `<div class="cd"></div><span class="glyph">✺</span><span class="name">MEGA</span>`);
    this.megaBtn.setAttribute('aria-label', 'MEGA PULSE');
    ab.append(this.megaBtn, this.dashBtn, this.shieldBtn, this.hackBtn, this.fireBtn);

    this.center = el('div', 'center-msg');
    this.toastEl = el('div', 'toast');
    this.feed = el('div', 'feed');
    this.fps = el('div', 'fps');
    this.net = el('div', 'net');
    this.root.append(status, top, right, ab, this.center, this.toastEl, this.feed, this.fps, this.net);
    parent.append(this.root);
    window.addEventListener('resize', () => this.sizeMinimap());
  }

  private sizeMinimap(): void {
    const short = Math.min(window.innerWidth, window.innerHeight);
    this.mw = short < 420 ? 128 : 168;
    this.mh = Math.round((this.mw * CONFIG.world.height) / CONFIG.world.width);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.minimap.width = this.mw * dpr;
    this.minimap.height = this.mh * dpr;
    this.minimap.style.width = `${this.mw}px`;
    this.minimap.style.height = `${this.mh}px`;
    this.mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    if (on) {
      this.cache.clear();
      this.center.classList.remove('show');
      this.toastEl.classList.remove('show');
      this.feed.innerHTML = '';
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
    this.toastUntil = now + 1200;
  }

  centerMsg(html: string, now: number, ms: number, cls = ''): void {
    this.center.innerHTML = html;
    this.center.className = `center-msg show ${cls}`;
    this.centerUntil = now + ms;
  }

  /** Short kill-feed style line (top-left under the status card). */
  feedLine(html: string): void {
    const line = el('div', 'line', html);
    this.feed.prepend(line);
    while (this.feed.childElementCount > 4) this.feed.lastElementChild!.remove();
    setTimeout(() => line.classList.add('out'), 3200);
    setTimeout(() => line.remove(), 3700);
  }

  /** Online connection indicator (null = local match). */
  setNet(text: string | null, bad = false): void {
    this.set('net', `${text}|${bad}`, () => {
      this.net.textContent = text ?? '';
      this.net.style.display = text ? 'block' : 'none';
      this.net.classList.toggle('bad', bad);
    });
  }

  setFps(text: string | null): void {
    this.fps.textContent = text ?? '';
    this.fps.style.display = text ? 'block' : 'none';
  }

  update(w: World, localId: number, r: Renderer, now: number): void {
    const p = w.players[localId]!;
    const c = w.core(p);
    // Temporary boosts with remaining seconds.
    const active = BUFFS.map((b, i) => [b, Math.ceil(((p.buffs[i] ?? 0) - w.tick) / CONFIG.tickRate)] as const).filter(([, s]) => s > 0);
    this.set('buffs', active.map(([b, s]) => `${b}${s}`).join(','), () => {
      this.buffsEl.innerHTML = active.map(([b, s]) => `<span class="buff b-${b}">${t(`bf_${b}` as StringKey)} ${s}s</span>`).join('');
    });
    const tier = CONFIG.tiers[p.tier]!;
    const next = CONFIG.tiers[p.tier + 1];
    this.set('tier', `${p.tier}|${p.followerCount}`, () => {
      const prog = next ? Math.min(1, (p.followerCount - tier.min) / (next.min - tier.min)) : 1;
      this.tierEl.innerHTML = `<b>T${p.tier + 1}</b> ${tier.name}<em style="--p:${prog}"></em>`;
      this.tierEl.dataset.tier = String(p.tier);
    });
    const hpF = p.alive ? c.hp / c.maxHp : 0;
    this.set('hp', String(Math.round(hpF * 100)), () => {
      this.hpFill.style.width = `${hpF * 100}%`;
      this.hpFill.parentElement!.classList.toggle('low', hpF < 0.35);
    });
    const e = Math.round(p.energy);
    this.set('en', String(e), () => {
      this.enFill.style.width = `${(p.energy / CONFIG.energy.max) * 100}%`;
      this.enVal.textContent = String(e);
    });
    const weapons = w.weaponsOf(p);
    const ov = p.weaponOverride && w.tick < p.weaponOverrideUntil ? Math.ceil((p.weaponOverrideUntil - w.tick) / CONFIG.tickRate) : 0;
    this.set('weapon', `${weapons.join('+')}|${ov}`, () => {
      this.weaponEl.textContent = weapons.map((x) => x.toUpperCase()).join(' + ') + (ov ? ` · ${ov}s` : '');
      this.weaponEl.classList.toggle('special', ov > 0);
    });

    const secs = Math.ceil(w.timeLeftSec);
    this.set('timer', `${secs}|${w.finalAssault}`, () => {
      this.timer.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      this.timer.classList.toggle('final', w.finalAssault);
    });
    const ranking = w.getRanking();
    const mine = ranking.find((x) => x.playerId === localId)!;
    this.set('rank', String(mine.rank), () => {
      this.rank.textContent = `#${mine.rank}`;
      this.rank.classList.toggle('first', mine.rank === 1);
    });
    this.set('army', String(mine.robots), () => {
      this.army.textContent = String(mine.robots);
      this.army.classList.remove('bump');
      void this.army.offsetWidth;
      this.army.classList.add('bump');
    });
    this.set('board', ranking.map((x) => `${x.playerId}:${x.robots}`).join(','), () => {
      this.board.innerHTML = ranking
        .map((x) => {
          const me = x.playerId === localId ? ' class="me"' : '';
          return `<li${me}><i style="background:${r.color(x.playerId)}"></i><span>${x.playerId === localId ? t('you') : x.name}</span><b>${x.robots}</b></li>`;
        })
        .join('');
    });

    // Event banner with countdown.
    const ev = w.arenaEvent;
    if (ev) {
      const target = ev.phase === 'announce' ? ev.startTick : ev.endTick;
      const left = Math.max(0, Math.ceil((target - w.tick) / CONFIG.tickRate));
      const [nameK, hintK] = EV_KEYS[ev.type];
      const prog = ev.type === 'dataHeist' && ev.progress > 0 ? Math.round(ev.progress * 100) : -1;
      this.set('ev', `${ev.id}|${ev.phase}|${left}|${prog}|${ev.contested}`, () => {
        const when = ev.phase === 'announce' ? `${t('inSec')} ${left}s` : `${left}s`;
        const extra = prog >= 0 ? `<em class="prog"><i style="width:${prog}%;background:${ev.capturer >= 0 ? r.color(ev.capturer) : '#35E8FF'}"></i></em>` : '';
        this.evBox.innerHTML = `<span class="ic">${EVENT_ICONS[ev.type]}</span><b>${t(nameK)}</b><span class="when">${when}</span><span class="hint">${t(hintK)}</span>${extra}`;
        this.evBox.className = `evbox show ${ev.phase} ev-${ev.type}`;
      });
    } else {
      this.set('ev', 'none', () => {
        this.evBox.className = 'evbox';
      });
    }

    const ab = (btn: HTMLButtonElement, readyAt: number, cdSec: number, cost: number, activeUntil: number, key: string, extraActive = false): void => {
      const cdLeft = Math.max(0, readyAt - w.tick) / CONFIG.tickRate;
      const frac = cdLeft > 0 ? Math.min(1, cdLeft / cdSec) : 0;
      const active = w.tick < activeUntil || extraActive;
      const poor = p.energy < cost;
      this.set(key, `${Math.round(frac * 40)}|${active}|${poor}|${p.alive}`, () => {
        (btn.firstElementChild as HTMLElement).style.setProperty('--p', String(frac));
        btn.classList.toggle('active', active);
        btn.classList.toggle('poor', poor && frac === 0);
        btn.disabled = !p.alive;
      });
    };
    ab(this.hackBtn, p.hackReadyAt, CONFIG.hack.cooldownSec, CONFIG.hack.cost, 0, 'hack', p.hackTarget >= 0);
    ab(this.shieldBtn, p.shieldReadyAt, CONFIG.shield.cooldownSec, CONFIG.shield.cost, p.shieldUntil, 'shield');
    ab(this.dashBtn, p.dashReadyAt, CONFIG.dash.cooldownSec, CONFIG.dash.cost, p.dashUntil, 'dash');
    // MEGA PULSE: the dark wedge shrinks as the charge fills; glows when ready.
    const mf = Math.min(1, p.megaCharge / CONFIG.mega.max);
    this.set('mega', `${Math.round(mf * 40)}|${p.alive}`, () => {
      (this.megaBtn.firstElementChild as HTMLElement).style.setProperty('--p', String(1 - mf));
      this.megaBtn.classList.toggle('ready', mf >= 1);
      this.megaBtn.disabled = !p.alive;
    });
    // The HACK button glows when a robot can be stolen right now.
    this.set('hackTarget', String(r.hackTargetAvailable), () => this.hackBtn.classList.toggle('target', r.hackTargetAvailable));

    if (now > this.toastUntil) this.toastEl.classList.remove('show');
    if (now > this.centerUntil) this.center.classList.remove('show');
    if (now - this.minimapAt > 100) {
      this.minimapAt = now;
      r.drawMinimap(this.mctx, this.mw, this.mh, w, now);
    }
  }
}
