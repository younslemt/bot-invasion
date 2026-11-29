/** Screen flow: splash → menu → matchmaking → match → results (+ collection, profile, settings). */
import { CONFIG } from '../../shared/config.ts';
import { Sfx } from '../audio.ts';
import { AI_NAMES, GameSession, type MatchResult } from '../game.ts';
import { PLAYER_COLORS, PLAYER_COLORS_CB } from '../render/palette.ts';
import { Renderer } from '../render/renderer.ts';
import { renderPortrait, type SpriteKind } from '../render/sprites.ts';
import { levelFromXp, loadProfile, loadSettings, saveProfile, saveSettings, type Profile, type Settings } from '../storage.ts';
import { getLang, setLang, t, type StringKey } from '../strings.ts';
import { Hud } from './hud.ts';

type ScreenName = 'splash' | 'menu' | 'matchmaking' | 'game' | 'results' | 'collection' | 'profile' | 'settings';

interface KindInfo {
  kind: SpriteKind;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  available: boolean;
  stats?: [string, number][];
}

const KINDS: KindInfo[] = [
  { kind: 'bot01', rarity: 'common', available: true, stats: [['SPD', 3], ['DEF', 3], ['UTL', 2]] },
  { kind: 'speed', rarity: 'rare', available: true, stats: [['SPD', 5], ['DEF', 2], ['UTL', 3]] },
  { kind: 'shield', rarity: 'rare', available: true, stats: [['SPD', 2], ['DEF', 5], ['UTL', 3]] },
  { kind: 'magnet', rarity: 'rare', available: true, stats: [['SPD', 3], ['DEF', 2], ['UTL', 5]] },
  { kind: 'virus', rarity: 'epic', available: false },
  { kind: 'healer', rarity: 'rare', available: false },
  { kind: 'ghost', rarity: 'epic', available: false },
  { kind: 'bomb', rarity: 'epic', available: false },
  { kind: 'chaos', rarity: 'legendary', available: false },
  { kind: 'overlord', rarity: 'legendary', available: false },
];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export class App {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly touchLayer: HTMLDivElement;
  private readonly stick: { base: HTMLElement; knob: HTMLElement };
  private readonly screen: HTMLDivElement;
  private readonly pauseEl: HTMLDivElement;
  private readonly hud: Hud;
  private readonly renderer: Renderer;
  private readonly sfx = new Sfx();
  private settings: Settings;
  private profile: Profile;
  private session: GameSession | null = null;
  private demo: GameSession | null = null;
  private current: ScreenName = 'splash';
  private readonly params = new URLSearchParams(window.location.search);
  private timers: number[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    const lp = this.params.get('lang');
    if (lp === 'fr' || lp === 'en') this.settings.lang = lp;
    setLang(this.settings.lang);
    this.sfx.enabled = this.settings.sound;
    this.profile = loadProfile();

    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game';
    this.touchLayer = document.createElement('div');
    this.touchLayer.className = 'touch-layer hidden';
    const base = document.createElement('div');
    base.className = 'stick';
    const knob = document.createElement('div');
    knob.className = 'knob';
    base.append(knob);
    this.stick = { base, knob };
    this.screen = document.createElement('div');
    this.screen.className = 'screen';
    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'pause-overlay hidden';
    root.append(this.canvas, this.touchLayer, base);
    this.hud = new Hud(root);
    root.append(this.screen, this.pauseEl);

    this.renderer = new Renderer(this.canvas, { reducedFx: this.settings.reducedFx, colorblind: this.settings.colorblind, localId: 0, demo: true, youLabel: t('you') });
    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.session && this.current === 'game') this.openPause();
    });
    this.hud.pauseBtn.addEventListener('click', () => this.openPause());
    root.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    root.addEventListener('keydown', () => this.sfx.unlock(), { capture: true });
    this.root.classList.toggle('reduced', this.settings.reducedFx);
    (window as unknown as { __APP?: App }).__APP = this;
  }

  boot(): void {
    this.startDemo();
    if (this.params.get('autoplay') === '1' || this.params.get('skipintro') === '1') {
      this.goMenu();
      if (this.params.get('autoplay') === '1') this.startMatch();
      return;
    }
    this.showSplash();
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private clearTimers(): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
  }

  private colors(): string[] {
    return this.settings.colorblind ? PLAYER_COLORS_CB : PLAYER_COLORS;
  }

  private set(name: ScreenName, html: string, cls = ''): void {
    this.clearTimers();
    this.current = name;
    this.screen.className = `screen screen-${name} ${cls}`;
    this.screen.innerHTML = html;
    this.screen.style.display = name === 'game' ? 'none' : '';
  }

  private on(selector: string, fn: (e: Event) => void): void {
    this.screen.querySelectorAll(selector).forEach((n) =>
      n.addEventListener('click', (e) => {
        this.sfx.play('click');
        fn(e);
      }),
    );
  }

  // ------------------------------------------------------------ demo background

  private startDemo(): void {
    this.demo?.stop();
    this.demo = new GameSession({
      seed: (Date.now() & 0xffff) + 7,
      durationSec: 600,
      demo: true,
      autoplay: true,
      firstMatch: false,
      playerName: 'demo',
      settings: { ...this.settings, reducedFx: true },
      renderer: this.renderer,
      canvas: this.canvas,
      touchLayer: this.touchLayer,
      stick: this.stick,
      hud: null,
      sfx: null,
      debug: false,
      onEnd: () => this.startDemo(),
    });
    this.demo.start();
  }

  private stopDemo(): void {
    this.demo?.stop();
    this.demo = null;
  }

  // ------------------------------------------------------------ screens

  private showSplash(): void {
    this.set(
      'splash',
      `<div class="splash-inner" role="button" tabindex="0">
        <div class="logo-bots"></div>
        <h1 class="logo"><span>BOT</span><span>INVASION</span></h1>
        <p class="tagline">${t('tagline')}</p>
        <p class="tap">${t('tapToStart')}</p>
      </div>`,
    );
    const bots = this.screen.querySelector('.logo-bots')!;
    const cols = this.colors();
    (['speed', 'bot01', 'magnet'] as SpriteKind[]).forEach((k, i) => bots.append(renderPortrait(k, cols[i]!, '#F4FBFF', i === 1 ? 110 : 80)));
    const go = (): void => this.goMenu();
    this.screen.querySelector('.splash-inner')!.addEventListener('click', go);
    this.later(2600, go);
  }

  goMenu(): void {
    if (this.session) {
      this.session.stop();
      this.session = null;
    }
    this.hud.show(false);
    this.touchLayer.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    if (!this.demo) this.startDemo();
    const lvl = levelFromXp(this.profile.xp);
    this.set(
      'menu',
      `<div class="menu-top">
         <button class="chip profile-chip" data-go="profile"><b>${esc(this.profile.name)}</b><span>${t('level')} ${lvl.level}</span></button>
         <button class="icon-btn" data-go="settings" aria-label="${t('settings')}">⚙</button>
       </div>
       <div class="menu-center">
         <h1 class="logo small"><span>BOT</span><span>INVASION</span></h1>
         <p class="tagline">${t('tagline')}</p>
         <div class="menu-bots"></div>
         <button class="play-btn" data-go="play">${t('play')}</button>
         <p class="mode-label">${t('quickPlay')}</p>
         <ol class="howto">
           <li><i class="ht ht1"></i>${t('howTo1')}</li>
           <li><i class="ht ht2"></i>${t('howTo2')}</li>
           <li><i class="ht ht3"></i>${t('howTo3')}</li>
         </ol>
       </div>
       <div class="menu-bottom">
         <button class="sec-btn" data-go="collection">${t('collection')}</button>
         <button class="sec-btn" data-go="profile">${t('profile')}</button>
         <button class="sec-btn" data-go="settings">${t('settings')}</button>
       </div>
       <p class="version">${t('version')}</p>`,
    );
    const bots = this.screen.querySelector('.menu-bots')!;
    const cols = this.colors();
    (['bot01', 'speed', 'shield', 'magnet'] as SpriteKind[]).forEach((k, i) => {
      const c = renderPortrait(k, cols[i]!, '#F4FBFF', 64);
      c.style.animationDelay = `${i * 0.18}s`;
      bots.append(c);
    });
    this.on('[data-go="play"]', () => this.goMatchmaking());
    this.on('[data-go="collection"]', () => this.showCollection());
    this.on('[data-go="profile"]', () => this.showProfile());
    this.on('[data-go="settings"]', () => this.showSettings());
  }

  private goMatchmaking(): void {
    const cols = this.colors();
    const names = [this.profile.name, ...AI_NAMES.slice(0, CONFIG.match.playerCount - 1)];
    this.set(
      'matchmaking',
      `<div class="mm">
        <h2>${t('searching')}</h2>
        <div class="mm-slots">${names
          .map(
            (n, i) =>
              `<div class="mm-slot" data-i="${i}" style="--c:${cols[i]}"><div class="mm-por"></div><span>${i === 0 ? t('you') : esc(n)}</span><em>${i === 0 ? '' : 'IA'}</em></div>`,
          )
          .join('')}</div>
        <p class="badge-local">${t('localMode')}</p>
      </div>`,
    );
    const slots = Array.from(this.screen.querySelectorAll<HTMLElement>('.mm-slot'));
    slots.forEach((s, i) => {
      s.querySelector('.mm-por')!.append(renderPortrait('bot01', cols[i]!, '#F4FBFF', 54, 'happy'));
      this.later(250 + i * 380, () => {
        s.classList.add('in');
        this.sfx.play('click');
      });
    });
    this.later(250 + slots.length * 380 + 450, () => this.startMatch());
  }

  startMatch(): void {
    this.stopDemo();
    this.set('game', '');
    this.hud.show(true);
    this.touchLayer.classList.remove('hidden');
    const seedParam = Number(this.params.get('seed'));
    const durParam = Number(this.params.get('duration'));
    this.session = new GameSession({
      seed: Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9) + 1,
      durationSec: Number.isFinite(durParam) && durParam > 0 ? Math.max(10, Math.min(600, durParam)) : undefined,
      demo: false,
      autoplay: this.params.get('autoplay') === '1',
      firstMatch: this.profile.matches === 0,
      playerName: this.profile.name,
      settings: this.settings,
      renderer: this.renderer,
      canvas: this.canvas,
      touchLayer: this.touchLayer,
      stick: this.stick,
      hud: this.hud,
      sfx: this.sfx,
      debug: this.params.get('debug') === '1',
      onEnd: (r) => this.showResults(r),
      onPauseRequest: () => (this.session?.paused ? this.closePause() : this.openPause()),
    });
    this.session.start();
  }

  private openPause(): void {
    if (!this.session || this.current !== 'game') return;
    this.session.setPaused(true);
    this.pauseEl.innerHTML = `<div class="panel"><h2>${t('paused')}</h2>
      <button class="play-btn" data-p="resume">${t('resume')}</button>
      <button class="sec-btn" data-p="quit">${t('quit')}</button>
      <p class="help">${t('controlsHelp')}</p></div>`;
    this.pauseEl.classList.remove('hidden');
    this.pauseEl.querySelector('[data-p="resume"]')!.addEventListener('click', () => this.closePause());
    this.pauseEl.querySelector('[data-p="quit"]')!.addEventListener('click', () => this.goMenu());
  }

  private closePause(): void {
    this.pauseEl.classList.add('hidden');
    this.session?.setPaused(false);
  }

  private showResults(r: MatchResult): void {
    // Rewards are cosmetic progression only (XP). No currency, no gameplay advantage.
    const placeBonus = [60, 30, 15, 0][r.localRank - 1] ?? 0;
    const xp = 20 + r.finalNetwork + r.stats.converted * 2 + r.stats.defenses * 5 + placeBonus;
    const before = levelFromXp(this.profile.xp);
    this.profile.xp += xp;
    this.profile.matches++;
    if (r.localRank === 1) this.profile.wins++;
    this.profile.bestNetwork = Math.max(this.profile.bestNetwork, r.stats.peak);
    this.profile.totalCaptured += r.stats.captured;
    this.profile.totalConverted += r.stats.converted;
    saveProfile(this.profile);
    const after = levelFromXp(this.profile.xp);

    this.session?.stop();
    this.session = null;
    this.hud.show(false);
    this.touchLayer.classList.add('hidden');
    this.startDemo();

    const cols = this.colors();
    const title = r.localRank === 1 ? t('rank1') : `${r.localRank}${getLang() === 'fr' ? 'e' : ['st', 'nd', 'rd', 'th'][r.localRank - 1] ?? 'th'} ${t('rankN')}`;
    const stat = (k: StringKey, v: number): string => `<div class="stat"><b>${v}</b><span>${t(k)}</span></div>`;
    this.set(
      'results',
      `<div class="results ${r.localRank === 1 ? 'win' : ''}">
        <h2 class="res-title">${title}</h2>
        <ol class="podium">${r.ranking
          .map(
            (e) =>
              `<li class="${e.playerId === 0 ? 'me' : ''}"><span class="pos">${e.rank}</span><i style="background:${cols[e.playerId]}"></i><span class="nm">${e.playerId === 0 ? t('you') : esc(e.name)}</span><b>${e.robots}</b></li>`,
          )
          .join('')}</ol>
        <p class="tiebreak">${t('tieBreak')}</p>
        <div class="stats">
          ${stat('finalNetwork', r.finalNetwork)}
          ${stat('peakNetwork', r.stats.peak)}
          ${stat('captured', r.stats.captured)}
          ${stat('convertedStat', r.stats.converted)}
          ${stat('defenses', r.stats.defenses)}
          ${stat('bestChain', r.stats.bestChain)}
        </div>
        <div class="rewards">
          <h3>${t('rewards')}</h3>
          <div class="xp-line"><b>+${xp} ${t('xp')}</b><span>${t('level')} ${after.level}${after.level > before.level ? ' ▲' : ''}</span></div>
          <div class="xp-bar"><div class="xp-fill" style="width:${(after.into / after.need) * 100}%"></div></div>
        </div>
        <div class="res-actions">
          <button class="play-btn" data-go="again">${t('playAgain')}</button>
          <button class="sec-btn" data-go="menu">${t('menu')}</button>
        </div>
      </div>`,
    );
    this.on('[data-go="again"]', () => this.goMatchmaking());
    this.on('[data-go="menu"]', () => this.goMenu());
  }

  private showCollection(): void {
    const cols = this.colors();
    this.set(
      'collection',
      `<div class="page">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('collectionTitle')}</h2></header>
        <div class="cards">${KINDS.map(
          (k) => `<div class="card ${k.available ? '' : 'locked'} r-${k.rarity}" data-k="${k.kind}">
            <div class="por"></div>
            <h3>${t(('kind_' + k.kind) as StringKey)}</h3>
            <span class="rar">${t(('rarity_' + k.rarity) as StringKey)}</span>
            ${k.available ? `<p>${t(('kind_' + k.kind + '_desc') as StringKey)}</p>` : `<p class="soon">${t('comingSoon')}</p>`}
            ${k.stats ? `<div class="bars">${k.stats.map(([n, v]) => `<div><span>${n}</span><i style="--v:${v / 5}"></i></div>`).join('')}</div>` : ''}
          </div>`,
        ).join('')}</div>
      </div>`,
    );
    this.screen.querySelectorAll<HTMLElement>('.card').forEach((c, i) => {
      const k = KINDS[i]!;
      c.querySelector('.por')!.append(renderPortrait(k.kind, k.available ? cols[i % 4]! : '#2A3350', k.available ? '#F4FBFF' : '#3C4A72', 76));
    });
    this.on('[data-go="back"]', () => this.goMenu());
  }

  private showProfile(): void {
    const lvl = levelFromXp(this.profile.xp);
    const p = this.profile;
    const stat = (k: StringKey, v: number): string => `<div class="stat"><b>${v}</b><span>${t(k)}</span></div>`;
    this.set(
      'profile',
      `<div class="page">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('profileTitle')}</h2></header>
        <div class="profile-head">
          <div class="por"></div>
          <label>${t('playerName')}<input class="name-input" maxlength="12" value="${esc(p.name)}" /></label>
          <div class="xp-line"><b>${t('level')} ${lvl.level}</b><span>${lvl.into} / ${lvl.need} ${t('xp')}</span></div>
          <div class="xp-bar"><div class="xp-fill" style="width:${(lvl.into / lvl.need) * 100}%"></div></div>
        </div>
        <div class="stats">
          ${stat('matches', p.matches)}${stat('wins', p.wins)}${stat('bestNetwork', p.bestNetwork)}
          ${stat('captured', p.totalCaptured)}${stat('totalConverted', p.totalConverted)}
        </div>
      </div>`,
    );
    this.screen.querySelector('.por')!.append(renderPortrait('bot01', this.colors()[0]!, '#F4FBFF', 90, 'happy'));
    const input = this.screen.querySelector<HTMLInputElement>('.name-input')!;
    input.addEventListener('change', () => {
      const v = input.value.replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 12);
      if (v) {
        this.profile.name = v;
        saveProfile(this.profile);
      }
      input.value = this.profile.name;
    });
    this.on('[data-go="back"]', () => this.goMenu());
  }

  private showSettings(): void {
    const s = this.settings;
    const tog = (key: keyof Settings, label: StringKey): string =>
      `<label class="toggle"><span>${t(label)}</span><input type="checkbox" data-k="${key}" ${s[key] ? 'checked' : ''}/><i></i></label>`;
    this.set(
      'settings',
      `<div class="page">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('settingsTitle')}</h2></header>
        <div class="settings">
          ${tog('sound', 'sound')}${tog('haptics', 'haptics')}${tog('reducedFx', 'reducedFx')}${tog('colorblind', 'colorblind')}
          <div class="toggle"><span>${t('language')}</span><div class="seg"><button data-lang="fr" class="${s.lang === 'fr' ? 'on' : ''}">FR</button><button data-lang="en" class="${s.lang === 'en' ? 'on' : ''}">EN</button></div></div>
          <p class="help">${t('controlsHelp')}</p>
        </div>
      </div>`,
    );
    this.screen.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const k = inp.dataset.k as 'sound' | 'haptics' | 'reducedFx' | 'colorblind';
        this.settings[k] = inp.checked;
        this.applySettings();
      }),
    );
    this.screen.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
      b.addEventListener('click', () => {
        this.settings.lang = b.dataset.lang === 'en' ? 'en' : 'fr';
        this.applySettings();
        this.showSettings();
      }),
    );
    this.on('[data-go="back"]', () => this.goMenu());
  }

  private applySettings(): void {
    saveSettings(this.settings);
    setLang(this.settings.lang);
    this.sfx.enabled = this.settings.sound;
    this.root.classList.toggle('reduced', this.settings.reducedFx);
    this.startDemo();
  }
}
