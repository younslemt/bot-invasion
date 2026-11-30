/** Screen flow: splash → menu → matchmaking → match → results (+ collection, profile, settings). */
import { CONFIG, type UnitClass } from '../../shared/config.ts';
import { Sfx } from '../audio.ts';
import { AI_ROSTER, GameSession, type MatchResult } from '../game.ts';
import { PLAYER_COLORS, PLAYER_COLORS_CB } from '../render/palette.ts';
import { Renderer } from '../render/renderer.ts';
import { renderPortrait } from '../render/sprites.ts';
import { levelFromXp, loadProfile, loadSettings, saveProfile, saveSettings, type Profile, type Settings } from '../storage.ts';
import { getLang, setLang, t, type StringKey } from '../strings.ts';
import { Hud } from './hud.ts';
import { defaultServerUrl, NetClient, normaliseServer } from '../net.ts';
import type { MatchSetup, ServerMsg } from '../../net/protocol.ts';
import { analytics } from '../analytics.ts';

type ScreenName = 'splash' | 'menu' | 'matchmaking' | 'game' | 'results' | 'collection' | 'profile' | 'settings' | 'online' | 'lobby';

const CLASSES: UnitClass[] = ['worker', 'soldier', 'hacker', 'guardian', 'medic', 'golden'];
const ROADMAP = ['SCOUT-X', 'SNIPER', 'BOMBER', 'ENGINEER', 'JAMMER', 'HEAVY'];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export class App {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly touchLayer: HTMLDivElement;
  private readonly sticks: { left: HTMLElement; right: HTMLElement };
  private readonly screen: HTMLDivElement;
  private readonly pauseEl: HTMLDivElement;
  private readonly rotateEl: HTMLDivElement;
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
  private portraitOk = false;
  private net: NetClient | null = null;
  private netNotice = '';
  private lastWasOnline = false;
  private dailyMode = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    const lp = this.params.get('lang');
    if (lp === 'fr' || lp === 'en') this.settings.lang = lp;
    setLang(this.settings.lang);
    this.sfx.enabled = this.settings.sound;
    this.sfx.setVolume(this.settings.volume);
    this.profile = loadProfile();

    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game';
    this.touchLayer = document.createElement('div');
    this.touchLayer.className = 'touch-layer hidden';
    const stick = (cls: string): HTMLElement => {
      const base = document.createElement('div');
      base.className = `stick ${cls}`;
      const knob = document.createElement('div');
      knob.className = 'knob';
      base.append(knob);
      return base;
    };
    this.sticks = { left: stick('move'), right: stick('aim') };
    this.screen = document.createElement('div');
    this.screen.className = 'screen';
    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'pause-overlay hidden';
    this.rotateEl = document.createElement('div');
    this.rotateEl.className = 'rotate hidden';
    root.append(this.canvas, this.touchLayer, this.sticks.left, this.sticks.right);
    this.hud = new Hud(root);
    root.append(this.screen, this.pauseEl, this.rotateEl);

    this.renderer = new Renderer(this.canvas, { reducedFx: this.settings.reducedFx, colorblind: this.settings.colorblind, localId: 0, demo: true, youLabel: t('you') });
    const onResize = (): void => {
      this.renderer.resize();
      this.checkOrientation();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.session && this.current === 'game') this.openPause();
    });
    this.hud.pauseBtn.addEventListener('click', () => this.openPause());
    root.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    window.addEventListener('keydown', () => this.sfx.unlock(), { capture: true });
    this.root.classList.toggle('reduced', this.settings.reducedFx);
    (window as unknown as { __APP?: App }).__APP = this;
  }

  boot(): void {
    this.startDemo();
    analytics.track('app_open', { via: this.params.get('join') ? 'invite' : 'direct' });
    const join = this.params.get('join');
    if (join && /^[A-Za-z0-9]{4}$/.test(join)) {
      analytics.track('invite_open', { code: join.toUpperCase() });
      this.goMenu();
      this.showOnline();
      this.netAction({ t: 'join', code: join.toUpperCase() });
      return;
    }
    if (this.params.get('autoplay') === '1' || this.params.get('skipintro') === '1') {
      this.goMenu();
      if (this.params.get('autoplay') === '1') this.startMatch();
      return;
    }
    this.showSplash();
  }

  private checkOrientation(): void {
    const portrait = window.innerHeight > window.innerWidth && Math.min(window.innerWidth, window.innerHeight) < 700;
    const show = portrait && !this.portraitOk && (this.current === 'game' || this.current === 'matchmaking');
    this.rotateEl.classList.toggle('hidden', !show);
    if (show && !this.rotateEl.innerHTML) {
      this.rotateEl.innerHTML = `<div class="phone"></div><h2>${t('rotate')}</h2><p>${t('rotateSub')}</p><button class="sec-btn">${t('playPortrait')}</button>`;
      this.rotateEl.querySelector('button')!.addEventListener('click', () => {
        this.portraitOk = true;
        this.checkOrientation();
      });
    }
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

  private set(name: ScreenName, html: string): void {
    this.clearTimers();
    this.current = name;
    this.screen.className = `screen screen-${name}`;
    this.screen.innerHTML = html;
    this.screen.style.display = name === 'game' ? 'none' : '';
    this.checkOrientation();
  }

  private on(selector: string, fn: (e: Event) => void): void {
    this.screen.querySelectorAll(selector).forEach((n) =>
      n.addEventListener('click', (e) => {
        this.sfx.play('click');
        fn(e);
      }),
    );
  }

  private startDemo(): void {
    this.demo?.stop();
    this.demo = new GameSession({
      seed: (Date.now() & 0xffff) + 7,
      durationSec: 600,
      demo: true,
      autoplay: true,
      firstMatch: false,
      playerName: 'demo',
      players: 5,
      settings: { ...this.settings, reducedFx: true },
      renderer: this.renderer,
      touchLayer: this.touchLayer,
      sticks: this.sticks,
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
    bots.append(renderPortrait({ cls: 'soldier' }, cols[1]!, 76), renderPortrait({ tier: 3 }, cols[0]!, 120), renderPortrait({ cls: 'guardian' }, cols[2]!, 76));
    const go = (): void => this.goMenu();
    this.screen.querySelector('.splash-inner')!.addEventListener('click', go);
    this.later(2600, go);
  }

  goMenu(): void {
    if (this.session) {
      this.session.stop();
      this.session = null;
      if (this.net) this.net.send({ t: 'leave' });
    }
    this.hud.show(false);
    this.touchLayer.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    if (!this.demo) this.startDemo();
    const lvl = levelFromXp(this.profile.xp);
    this.set(
      'menu',
      `<div class="menu-top">
         <button class="chip" data-go="profile"><b>${esc(this.profile.name)}</b><span>${t('level')} ${lvl.level}</span></button>
         <button class="icon-btn" data-go="settings" aria-label="${t('settings')}">⚙</button>
       </div>
       <div class="menu-main">
         <div class="menu-left">
           <h1 class="logo small"><span>BOT</span><span>INVASION</span></h1>
           <p class="tagline">${t('tagline')}</p>
           <div class="btn-row">
             <button class="play-btn" data-go="play">${t('play')}</button>
             <button class="online-btn" data-go="online">${t('online')}</button>
           </div>
           <p class="mode-label">${t('quickPlay')}</p>
         </div>
         <ol class="howto">
           <li><i class="ht ht1"></i>${t('howTo1')}</li>
           <li><i class="ht ht2"></i>${t('howTo2')}</li>
           <li><i class="ht ht3"></i>${t('howTo3')}</li>
           <li><i class="ht ht4"></i>${t('howTo4')}</li>
         </ol>
       </div>
       <div class="menu-bottom">
         <button class="sec-btn" data-go="collection">${t('collection')}</button>
         <button class="sec-btn" data-go="profile">${t('profile')}</button>
         <button class="sec-btn" data-go="settings">${t('settings')}</button>
         <span class="version">${t('version')}</span>
       </div>`,
    );
    this.on('[data-go="play"]', () => this.goMatchmaking());
    this.on('[data-go="online"]', () => this.showOnline());
    this.on('[data-go="collection"]', () => this.showCollection());
    this.on('[data-go="profile"]', () => this.showProfile());
    this.on('[data-go="settings"]', () => this.showSettings());
  }

  private goMatchmaking(): void {
    const cols = this.colors();
    const n = CONFIG.match.playerCount;
    const names = [this.profile.name, ...AI_ROSTER.slice(0, n - 1).map((a) => a.name)];
    this.set(
      'matchmaking',
      `<div class="mm">
        <h2>${t('searching')}</h2>
        <div class="mm-slots">${names
          .map((nm, i) => `<div class="mm-slot" style="--c:${cols[i]}"><div class="mm-por"></div><span>${i === 0 ? t('you') : esc(nm)}</span><em>${i === 0 ? '' : `IA · ${AI_ROSTER[i - 1]!.personality}`}</em></div>`)
          .join('')}</div>
        <p class="badge-local">${t('localMode')}</p>
      </div>`,
    );
    const slots = Array.from(this.screen.querySelectorAll<HTMLElement>('.mm-slot'));
    slots.forEach((s, i) => {
      s.querySelector('.mm-por')!.append(renderPortrait({ tier: 0 }, cols[i]!, 56));
      this.later(200 + i * 300, () => {
        s.classList.add('in');
        this.sfx.play('click');
      });
    });
    this.later(200 + slots.length * 300 + 450, () => this.startMatch());
  }

  startMatch(): void {
    analytics.track('match_start', { mode: 'solo' });
    this.stopDemo();
    this.set('game', '');
    this.hud.show(true);
    this.touchLayer.classList.remove('hidden');
    const seedParam = Number(this.params.get('seed'));
    const durParam = Number(this.params.get('duration'));
    const playersParam = Number(this.params.get('players'));
    this.session = new GameSession({
      seed: Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9) + 1,
      durationSec: Number.isFinite(durParam) && durParam > 0 ? Math.max(10, Math.min(900, durParam)) : undefined,
      demo: false,
      autoplay: this.params.get('autoplay') === '1',
      firstMatch: this.profile.matches === 0,
      playerName: this.profile.name,
      players: Number.isFinite(playersParam) && playersParam >= 2 && playersParam <= 8 ? playersParam : CONFIG.match.playerCount,
      settings: this.settings,
      renderer: this.renderer,
      touchLayer: this.touchLayer,
      sticks: this.sticks,
      hud: this.hud,
      sfx: this.sfx,
      debug: this.params.get('debug') === '1',
      scenario: this.params.get('scenario'),
      onEnd: (r) => this.showResults(r),
      onPauseRequest: () => (this.session?.paused ? this.closePause() : this.openPause()),
    });
    this.session.start();
  }

  private openPause(): void {
    if (!this.session || this.current !== 'game') return;
    this.session.setPaused(true);
    const onlineNote = this.net && this.current === 'game' && this.session?.online ? `<p class="notice">${t('menuOnline')}</p>` : '';
    this.pauseEl.innerHTML = `<div class="panel"><h2>${t('paused')}</h2>${onlineNote}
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
    this.lastWasOnline = !!this.session?.online;
    const myId = this.session?.playerId ?? 0;
    analytics.track('match_end', { mode: this.lastWasOnline ? 'online' : this.dailyMode ? 'daily' : 'solo', rank: r.localRank, army: r.finalArmy });
    // Rewards are cosmetic progression only (XP): no currency, no gameplay advantage.
    const placeBonus = [80, 45, 25, 10, 0][r.localRank - 1] ?? 0;
    const xp = 25 + r.finalArmy + r.stats.stolen * 3 + r.stats.buildingsCaptured * 8 + r.stats.eventsWon * 12 + r.stats.highestTier * 6 + placeBonus;
    const before = levelFromXp(this.profile.xp);
    this.profile.xp += xp;
    this.profile.matches++;
    if (r.localRank === 1) this.profile.wins++;
    this.profile.bestNetwork = Math.max(this.profile.bestNetwork, r.stats.peak);
    this.profile.totalCaptured += r.stats.recruited;
    this.profile.totalStolen += r.stats.stolen;
    saveProfile(this.profile);
    const after = levelFromXp(this.profile.xp);

    this.session?.stop();
    this.session = null;
    this.hud.show(false);
    this.touchLayer.classList.add('hidden');
    this.startDemo();

    const cols = this.colors();
    const ord = getLang() === 'fr' ? (r.localRank === 1 ? 're' : 'e') : (['st', 'nd', 'rd'][r.localRank - 1] ?? 'th');
    const title = r.localRank === 1 ? t('rank1') : `${r.localRank}${ord} ${t('rankN')}`;
    const stat = (k: StringKey, v: number | string): string => `<div class="stat"><b>${v}</b><span>${t(k)}</span></div>`;
    this.set(
      'results',
      `<div class="results ${r.localRank === 1 ? 'win' : ''}">
        <div class="res-left">
          <h2 class="res-title">${title}</h2>
          <ol class="podium">${r.ranking
            .map((e) => `<li class="${e.playerId === myId ? 'me' : ''}"><span class="pos">${e.rank}</span><i style="background:${cols[e.playerId]}"></i><span class="nm">${e.playerId === myId ? t('you') : `${e.isAI ? '🤖 ' : ''}${esc(e.name)}`}</span><b>${e.robots}</b></li>`)
            .join('')}</ol>
          <p class="tiebreak">${t('tieBreak')}</p>
        </div>
        <div class="res-right">
          <div class="stats">
            ${stat('finalArmy', r.finalArmy)}${stat('recruited', r.stats.recruited)}${stat('stolen', r.stats.stolen)}
            ${stat('destroyedStat', r.stats.destroyed)}${stat('buildings', r.stats.buildingsCaptured)}${stat('eventsWon', r.stats.eventsWon)}
            ${stat('topTier', CONFIG.tiers[r.stats.highestTier]!.name)}${stat('kills', r.stats.kills)}
          </div>
          <div class="rewards">
            <div class="xp-line"><b>+${xp} ${t('xp')}</b><span>${t('level')} ${after.level}${after.level > before.level ? ' ▲' : ''}</span></div>
            <div class="xp-bar"><div class="xp-fill" style="width:${(after.into / after.need) * 100}%"></div></div>
          </div>
          <div class="res-actions">
            ${this.lastWasOnline ? `<button class="online-btn" data-go="revenge">⚔ ${t('revenge')}</button>` : ''}
            <button class="play-btn" data-go="again">${t('playAgain')}</button>
            <button class="sec-btn" data-go="menu">${t('menu')}</button>
          </div>
        </div>
      </div>`,
    );
    const wasOnline = this.lastWasOnline;
    this.on('[data-go="revenge"]', () => {
      analytics.track('rematch_request', {});
      this.net?.send({ t: 'rematch' });
    });
    this.on('[data-go="again"]', () => (wasOnline ? this.showOnline() : this.goMatchmaking()));
    this.on('[data-go="menu"]', () => this.goMenu());
  }

  private showCollection(): void {
    const cols = this.colors();
    this.set(
      'collection',
      `<div class="page">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('collectionTitle')}</h2></header>
        <h3 class="sect">${t('classes')}</h3>
        <div class="cards">${CLASSES.map(
          (c) => `<div class="card" data-c="${c}"><div class="por"></div><h3>${t(('cls_' + c) as StringKey)}</h3>
            <span class="rar">${CONFIG.classes[c].hp} PV</span><p>${t(('cls_' + c + '_desc') as StringKey)}</p></div>`,
        ).join('')}${ROADMAP.map((n) => `<div class="card locked"><div class="por"></div><h3>${n}</h3><p class="soon">${t('comingSoon')}</p></div>`).join('')}</div>
        <h3 class="sect">${t('tiers')}</h3>
        <div class="cards tiers">${CONFIG.tiers
          .map((tr, i) => `<div class="card tier-card"><div class="por"></div><h3>${tr.name}</h3><span class="rar">${tr.min}+ ${t('followers')}</span><p>${tr.hp} PV · ${tr.weapons.join(' + ').toUpperCase()} · hack ×${tr.hackPower}</p><em class="tl">T${i + 1}</em></div>`)
          .join('')}</div>
      </div>`,
    );
    const cards = Array.from(this.screen.querySelectorAll<HTMLElement>('.cards:not(.tiers) .card'));
    cards.forEach((card, i) => {
      const c = CLASSES[i];
      card.querySelector('.por')!.append(c ? renderPortrait({ cls: c }, c === 'golden' ? '#FFC83D' : cols[i % 5]!, 72) : renderPortrait({ cls: 'worker' }, '#2A3350', 72, '#3C4A72'));
    });
    this.screen.querySelectorAll<HTMLElement>('.tiers .card').forEach((card, i) => card.querySelector('.por')!.append(renderPortrait({ tier: i }, cols[0]!, 80)));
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
          <div class="pf">
            <label>${t('playerName')}<input class="name-input" maxlength="12" value="${esc(p.name)}" /></label>
            <div class="xp-line"><b>${t('level')} ${lvl.level}</b><span>${lvl.into} / ${lvl.need} ${t('xp')}</span></div>
            <div class="xp-bar"><div class="xp-fill" style="width:${(lvl.into / lvl.need) * 100}%"></div></div>
          </div>
        </div>
        <div class="stats">${stat('matches', p.matches)}${stat('wins', p.wins)}${stat('bestArmy', p.bestNetwork)}${stat('recruited', p.totalCaptured)}${stat('totalStolen', p.totalStolen)}</div>
      </div>`,
    );
    this.screen.querySelector('.por')!.append(renderPortrait({ tier: Math.min(7, Math.floor(lvl.level / 3)) }, this.colors()[0]!, 96));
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
    const tog = (key: 'sound' | 'haptics' | 'reducedFx' | 'colorblind' | 'swapSticks', label: StringKey): string =>
      `<label class="toggle"><span>${t(label)}</span><input type="checkbox" data-k="${key}" ${s[key] ? 'checked' : ''}/><i></i></label>`;
    this.set(
      'settings',
      `<div class="page">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('settingsTitle')}</h2></header>
        <div class="settings">
          ${tog('sound', 'sound')}
          <label class="toggle"><span>${t('volume')}</span><input type="range" min="0" max="100" value="${Math.round(s.volume * 100)}" data-r="volume" /></label>
          ${tog('haptics', 'haptics')}${tog('reducedFx', 'reducedFx')}${tog('colorblind', 'colorblind')}${tog('swapSticks', 'swapSticks')}
          <label class="toggle"><span>${t('fireThreshold')} <b class="thr">${Math.round(s.fireThreshold * 100)}%</b></span><input type="range" min="15" max="80" value="${Math.round(s.fireThreshold * 100)}" data-r="fireThreshold" /></label>
          <div class="toggle"><span>${t('language')}</span><div class="seg"><button data-lang="fr" class="${s.lang === 'fr' ? 'on' : ''}">FR</button><button data-lang="en" class="${s.lang === 'en' ? 'on' : ''}">EN</button></div></div>
          <p class="help">${t('controlsHelp')}</p>
        </div>
      </div>`,
    );
    this.screen.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const k = inp.dataset.k as 'sound' | 'haptics' | 'reducedFx' | 'colorblind' | 'swapSticks';
        this.settings[k] = inp.checked;
        this.applySettings(k === 'colorblind' || k === 'reducedFx');
      }),
    );
    this.screen.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const v = Number(inp.value) / 100;
        if (inp.dataset.r === 'volume') this.settings.volume = v;
        else {
          this.settings.fireThreshold = v;
          this.screen.querySelector('.thr')!.textContent = `${inp.value}%`;
        }
        this.applySettings(false);
      }),
    );
    this.screen.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
      b.addEventListener('click', () => {
        this.settings.lang = b.dataset.lang === 'en' ? 'en' : 'fr';
        this.applySettings(true);
        this.showSettings();
      }),
    );
    this.on('[data-go="back"]', () => this.goMenu());
  }

  // ------------------------------------------------------------ online

  private serverUrl(): string | null {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('botinvasion.server');
    } catch {
      /* ignore */
    }
    return defaultServerUrl() ?? (saved ? normaliseServer(saved) : null);
  }

  private ensureNet(url: string): NetClient {
    if (this.net && this.net.url === url && this.net.status !== 'closed') return this.net;
    this.net?.close();
    const net = new NetClient(url, this.profile.name);
    net.handlers.status = (st) => {
      this.netNotice = st === 'open' ? t('connected') : st === 'reconnecting' ? t('reconnecting') : st === 'connecting' ? t('connecting') : t('offline');
      const el = this.screen.querySelector('.netstate');
      if (el) {
        el.textContent = this.netNotice;
        el.className = `netstate ${st === 'open' ? 'ok' : st === 'closed' ? 'bad' : ''}`;
      }
    };
    net.handlers.message = (m) => this.onNetMessage(m);
    this.net = net;
    net.connect();
    return net;
  }

  private pendingAction: import('../../net/protocol.ts').ClientMsg | null = null;

  /** Send a lobby action once the connection is welcomed. */
  private netAction(msg: import('../../net/protocol.ts').ClientMsg): void {
    const url = this.serverUrl();
    if (!url) {
      this.showOnline(t('noServer'));
      return;
    }
    const net = this.ensureNet(url);
    if (net.status === 'open' && net.token) net.send(msg);
    else this.pendingAction = msg;
  }

  private onNetMessage(m: ServerMsg): void {
    switch (m.t) {
      case 'welcome':
        if (this.pendingAction) {
          this.net?.send(this.pendingAction);
          this.pendingAction = null;
        }
        break;
      case 'lobby':
        this.showLobby(m);
        break;
      case 'start':
        if (this.session?.online && m.resume) break;
        this.startOnlineMatch(m);
        break;
      case 'end':
        this.session?.finishOnline(m.ranking, m.stats);
        break;
      case 'rematch': {
        if (this.current !== 'results') break;
        const btn = this.screen.querySelector<HTMLButtonElement>('[data-go="revenge"]');
        if (btn) {
          btn.textContent = `⚔ ${m.from} ${t('revengeOffer')}`;
          btn.classList.add('offer');
          btn.onclick = () => {
            analytics.track('rematch_accept', {});
            this.net?.send({ t: 'rematch' });
          };
        }
        break;
      }
      case 'error': {
        const key = (`err_${m.code}` as StringKey) in { err_room_not_found: 1, err_room_full: 1, err_version: 1, err_server_full: 1 } ? (`err_${m.code}` as StringKey) : 'err_generic';
        if (this.current === 'online' || this.current === 'lobby') this.showOnline(t(key));
        break;
      }
      default:
        break;
    }
  }

  showOnline(notice = ''): void {
    const url = this.serverUrl();
    const shown = url ? url.replace(/^wss?:\/\//, '').replace(/\/ws$/, '') : '';
    this.set(
      'online',
      `<div class="page online">
        <header><button class="icon-btn" data-go="back">‹</button><h2>${t('onlineTitle')}</h2><span class="netstate">${this.net ? this.netNotice : ''}</span></header>
        ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
        ${!url ? `<p class="notice">${t('noServer')}</p>` : ''}
        <div class="row"><span class="netstate">${t('server')}</span><input class="srv" placeholder="192.168.1.20:8080" value="${esc(shown)}" /></div>
        <div class="opts">
          <button class="opt go" data-o="quick"><b>${t('quickOnline')}</b><span>${t('quickOnlineSub')}</span></button>
          <div class="opt"><b>${t('createRoom')}</b><span>${t('createRoomSub')}</span>
            <div class="row"><label class="netstate">${t('seats')} <select class="cap">${[2, 3, 4, 5, 6, 7, 8].map((n) => `<option ${n === 5 ? 'selected' : ''}>${n}</option>`).join('')}</select></label><button class="sec-btn" data-o="create">${t('createRoom')}</button></div></div>
          <div class="opt"><b>${t('joinRoom')}</b><div class="row"><input class="code" maxlength="4" placeholder="${t('roomCode')}" /><button class="sec-btn" data-o="join">${t('joinRoom')}</button></div></div>
        </div>
      </div>`,
    );
    const srv = this.screen.querySelector<HTMLInputElement>('.srv')!;
    srv.addEventListener('change', () => {
      try {
        localStorage.setItem('botinvasion.server', srv.value.trim());
      } catch {
        /* ignore */
      }
    });
    const saveSrv = (): void => {
      if (srv.value.trim() && !defaultServerUrl()) {
        try {
          localStorage.setItem('botinvasion.server', srv.value.trim());
        } catch {
          /* ignore */
        }
      }
    };
    this.on('[data-o="quick"]', () => {
      saveSrv();
      this.netAction({ t: 'quick' });
    });
    this.on('[data-o="create"]', () => {
      saveSrv();
      const cap = Number(this.screen.querySelector<HTMLSelectElement>('.cap')?.value ?? 5);
      this.netAction({ t: 'create', cap });
    });
    this.on('[data-o="join"]', () => {
      saveSrv();
      const code = this.screen.querySelector<HTMLInputElement>('.code')!.value.trim().toUpperCase();
      if (/^[A-Z0-9]{4}$/.test(code)) this.netAction({ t: 'join', code });
    });
    this.on('[data-go="back"]', () => {
      this.net?.send({ t: 'leave' });
      this.goMenu();
    });
  }

  private showLobby(m: Extract<ServerMsg, { t: 'lobby' }>): void {
    const cols = this.colors();
    const rows: string[] = [];
    for (let i = 0; i < m.capacity; i++) {
      const sl = m.slots[i];
      rows.push(
        sl
          ? `<li><i style="background:${cols[i]}"></i><span>${esc(sl.name)}${sl.you ? ` (${t('you')})` : ''}</span><em>${sl.host ? t('host') : ''}${sl.connected ? '' : ' ⚠'}</em></li>`
          : `<li class="ai"><i style="background:${cols[i]}"></i><span>🤖 ${t('aiFill')}</span><em></em></li>`,
      );
    }
    const link = `${location.origin}${location.pathname}?join=${m.code}`;
    const when = m.startsIn !== null ? `${t('startsIn')} ${m.startsIn}s` : m.host ? '' : t('waitingHost');
    this.set(
      'lobby',
      `<div class="lobby">
        <div class="codebox"><span>${t('lobbyTitle')}</span><b>${m.code}</b><span class="netstate">${t('shareCode')}</span>
          <div class="acts" style="justify-content:center"><button class="sec-btn" data-l="share">🔗 ${t('shareLink')}</button></div></div>
        <div><ol>${rows.join('')}</ol>
          <div class="acts">${m.host ? `<button class="play-btn" data-l="start">${t('startNow')}</button>` : ''}<span class="netstate">${when}</span><button class="sec-btn" data-l="leave">${t('leave')}</button></div></div>
      </div>`,
    );
    this.on('[data-l="start"]', () => this.net?.send({ t: 'start' }));
    this.on('[data-l="leave"]', () => {
      this.net?.send({ t: 'leave' });
      this.showOnline();
    });
    this.on('[data-l="share"]', () => void this.shareLink(link, m.code));
  }

  private async shareLink(link: string, code: string): Promise<void> {
    const text = `${t('challengeText')} ${code}`;
    analytics.track('invite_share', { channel: 'share' in navigator ? 'native' : 'copy' });
    try {
      if (navigator.share) {
        await navigator.share({ title: 'BOT INVASION', text, url: link });
        return;
      }
    } catch {
      /* fall back to copy */
    }
    try {
      await navigator.clipboard.writeText(`${text} ${link}`);
      this.flash(t('linkCopied'));
    } catch {
      this.flash(link);
    }
  }

  private flash(text: string): void {
    const n = document.createElement('div');
    n.className = 'flash';
    n.textContent = text;
    this.root.append(n);
    setTimeout(() => n.remove(), 2600);
  }

  private startOnlineMatch(setup: MatchSetup): void {
    if (!this.net) return;
    analytics.track('match_start', { mode: 'online', humans: setup.players.filter((p) => !p.isAI).length });
    this.session?.stop();
    this.stopDemo();
    this.set('game', '');
    this.hud.show(true);
    this.touchLayer.classList.remove('hidden');
    this.session = new GameSession({
      seed: setup.seed,
      demo: false,
      autoplay: false,
      firstMatch: this.profile.matches === 0,
      playerName: this.profile.name,
      players: setup.players.length,
      settings: this.settings,
      renderer: this.renderer,
      touchLayer: this.touchLayer,
      sticks: this.sticks,
      hud: this.hud,
      sfx: this.sfx,
      debug: this.params.get('debug') === '1',
      online: { client: this.net, setup },
      onEnd: (r) => this.showResults(r),
      onPauseRequest: () => (this.pauseEl.classList.contains('hidden') ? this.openPause() : this.closePause()),
    });
    this.session.start();
  }

  private applySettings(restartDemo: boolean): void {
    saveSettings(this.settings);
    setLang(this.settings.lang);
    this.sfx.enabled = this.settings.sound;
    this.sfx.setVolume(this.settings.volume);
    this.root.classList.toggle('reduced', this.settings.reducedFx);
    if (restartDemo) this.startDemo();
  }
}
