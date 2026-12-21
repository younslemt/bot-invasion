import { isPortal } from './portal.ts';
/**
 * Progressive Web App glue: service worker registration (only when the page
 * is served by the game server), update detection, install prompt.
 *
 * The service worker caches the game page for offline solo play but is
 * network-first, never touches /ws, /a, /admin, /metrics or /health, and a
 * new version is announced to the player instead of silently mixing an old
 * client with a newer server (the server also refuses mismatched protocol
 * versions with a clear message).
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

export function servedByGameServer(): boolean {
  if (isPortal) return false;
  return (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') && !/claude\.ai|claudeusercontent/.test(location.host);
}

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function canInstall(): boolean {
  return !!deferred && !isStandalone();
}

export function onInstallAvailable(fn: () => void): void {
  listeners.add(fn);
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}

export function initPwa(onUpdate: () => void): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    for (const fn of listeners) fn();
  });
  if (!('serviceWorker' in navigator) || !servedByGameServer()) return;
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      const watch = (w: ServiceWorker | null): void => {
        if (!w) return;
        w.addEventListener('statechange', () => {
          // A new worker installed while an old one controls the page → a newer client exists.
          if (w.state === 'installed' && navigator.serviceWorker.controller) onUpdate();
        });
      };
      watch(reg.installing);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      // Check for a new version when the player comes back to the tab.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    })
    .catch(() => undefined);
}

/** Activate the waiting worker (if any) and reload onto the new version. */
export async function applyUpdate(): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  reg?.waiting?.postMessage('skipWaiting');
  setTimeout(() => location.reload(), 300);
}
