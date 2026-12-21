/**
 * Portal builds (CrazyGames, itch.io…): one code base, a build-time flag.
 *
 *   node scripts/build.mjs --portal=crazygames   → dist-portal/crazygames/
 *   node scripts/build.mjs --portal=itch         → dist-portal/itch/
 *
 * In a portal build the game is a self-contained solo game: no service worker,
 * no own statistics, no online mode, no link to another playable web version.
 * On CrazyGames the v3 SDK is used for: gameplay start/stop events, device
 * type and locale (system info), the platform's audio mute setting, the Data
 * module (progress saved to the player's account) and happytime on unlocks.
 * No ads are requested (Basic Launch).
 */
declare const __PORTAL__: string;

export type PortalId = '' | 'crazygames' | 'itch';
export const PORTAL: PortalId = (typeof __PORTAL__ !== 'undefined' ? __PORTAL__ : '') as PortalId;
export const isPortal = PORTAL !== '';

interface CGSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}
interface CGSdk {
  init(): Promise<void>;
  game: {
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart?(): void;
    loadingStop?(): void;
    happytime?(): void;
    settings?: CGSettings;
    addSettingsChangeListener?(l: (s: CGSettings) => void): void;
  };
  user?: { systemInfo?: { device?: { type?: string }; locale?: string; countryCode?: string } };
  data?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
}

let sdk: CGSdk | null = null;
let playing = false;
let muted = false;
const muteListeners: ((m: boolean) => void)[] = [];

function readSdk(): CGSdk | undefined {
  return (window as unknown as { CrazyGames?: { SDK?: CGSdk } }).CrazyGames?.SDK;
}

async function initSdk(g: CGSdk): Promise<void> {
  await g.init();
  sdk = g;
  muted = !!g.game.settings?.muteAudio;
  g.game.addSettingsChangeListener?.((s) => {
    muted = !!s.muteAudio;
    for (const l of muteListeners) l(muted);
  });
  if (playing) g.game.gameplayStart();
}

/**
 * Load and initialise the CrazyGames SDK. Resolves when ready, or after
 * `timeoutMs` (the game never waits longer: it then runs without the SDK).
 * Init preloads the player's saved data, so it runs before the game boots.
 */
export function initPortal(timeoutMs = 4000): Promise<void> {
  if (PORTAL !== 'crazygames') return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => resolve();
    const timer = setTimeout(done, timeoutMs);
    const finish = (): void => {
      clearTimeout(timer);
      done();
    };
    const existing = readSdk();
    if (existing) {
      initSdk(existing).then(finish, finish);
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
    s.async = true;
    s.onload = (): void => {
      const g = readSdk();
      if (!g) return finish();
      initSdk(g).then(finish, finish);
    };
    s.onerror = finish;
    document.head.appendChild(s);
  });
}

/** Gameplay is running (match started or resumed). */
export function gameplayStart(): void {
  if (playing) return;
  playing = true;
  try {
    sdk?.game.gameplayStart();
  } catch {
    /* ignore */
  }
}

/** Gameplay stopped (pause menu, results, main menu). */
export function gameplayStop(): void {
  if (!playing) return;
  playing = false;
  try {
    sdk?.game.gameplayStop();
  } catch {
    /* ignore */
  }
}

export function portalPlaying(): boolean {
  return playing;
}

/** Celebration on the site for rare achievements (new unlocks). */
export function portalHappyTime(): void {
  try {
    sdk?.game.happytime?.();
  } catch {
    /* ignore */
  }
}

/** The platform asks the game to be silent (overrides the in-game sound toggle). */
export function portalMuted(): boolean {
  return muted;
}
export function onPortalMute(l: (m: boolean) => void): void {
  muteListeners.push(l);
}

/** Device type from the SDK system info ('desktop' | 'tablet' | 'mobile'), or null. */
export function portalDevice(): string | null {
  try {
    return sdk?.user?.systemInfo?.device?.type ?? null;
  } catch {
    return null;
  }
}

/** Player locale from the SDK system info (e.g. 'fr-FR'), or null. */
export function portalLocale(): string | null {
  try {
    return sdk?.user?.systemInfo?.locale ?? null;
  } catch {
    return null;
  }
}

/**
 * Progress storage: the CrazyGames Data module when available (saved to the
 * player's account, synced across devices; guests use local storage inside
 * the SDK), otherwise the browser's localStorage.
 */
export const portalStore = {
  get(key: string): string | null {
    if (sdk?.data) {
      try {
        return sdk.data.getItem(key);
      } catch {
        /* dataModuleDisabled → local fallback */
      }
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    if (sdk?.data) {
      try {
        sdk.data.setItem(key, value);
        return;
      } catch {
        /* dataModuleDisabled / dataLimitExceeded → local fallback */
      }
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* private mode */
    }
  },
};
