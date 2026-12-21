/**
 * Portal builds (CrazyGames, itch.io…): one code base, a build-time flag.
 *
 *   node scripts/build.mjs --portal=crazygames   → dist-portal/crazygames/
 *   node scripts/build.mjs --portal=itch         → dist-portal/itch/
 *
 * In a portal build the game is a self-contained solo game: no service worker,
 * no own statistics, no online mode, no link to another playable web version
 * (portal rules), English by default unless the browser is French.
 * On CrazyGames the v3 SDK is loaded and told when gameplay starts and stops.
 */
declare const __PORTAL__: string;

export type PortalId = '' | 'crazygames' | 'itch';
export const PORTAL: PortalId = (typeof __PORTAL__ !== 'undefined' ? __PORTAL__ : '') as PortalId;
export const isPortal = PORTAL !== '';

interface CGSdk {
  init(): Promise<void>;
  game: { gameplayStart(): void; gameplayStop(): void; loadingStart?(): void; loadingStop?(): void };
}

let sdk: CGSdk | null = null;
let playing = false;

/** Load and initialise the CrazyGames SDK (no-op elsewhere; never blocks the game). */
export function initPortal(): void {
  if (PORTAL !== 'crazygames') return;
  const s = document.createElement('script');
  s.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
  s.async = true;
  s.onload = (): void => {
    const g = (window as unknown as { CrazyGames?: { SDK?: CGSdk } }).CrazyGames?.SDK;
    if (!g) return;
    g.init()
      .then(() => {
        sdk = g;
        if (playing) sdk.game.gameplayStart();
      })
      .catch(() => {
        /* outside CrazyGames (local preview): play without the SDK */
      });
  };
  document.head.appendChild(s);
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

/** Gameplay stopped (pause, results, menu). */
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
