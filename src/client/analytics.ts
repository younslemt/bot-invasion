/**
 * Client analytics — opt-in only.
 *
 * Events carry a random install id kept in localStorage, which makes them
 * pseudonymous (the same browser is recognised across visits). Under the
 * EU ePrivacy rules, storing such an identifier for statistics requires the
 * player's consent, so:
 *  - before a choice: events stay in memory only (nothing stored, nothing sent);
 *  - "accept": an install id is created and events are batched to /a;
 *  - "refuse" or later withdrawal: the queue and the id are deleted.
 * Only the game server's own /a endpoint is used; no third party.
 */
import type { AnalyticsEvent, AnalyticsName } from '../shared/analytics.ts';
import { isPortal } from './portal.ts';

export type Consent = 'unset' | 'yes' | 'no';
const CONSENT_KEY = 'botinvasion.consent';
const ID_KEY = 'botinvasion.iid';

function rid(n: number): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function read(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function write(k: string, v: string | null): void {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
}

class Analytics {
  private queue: AnalyticsEvent[] = [];
  private install: string | null = null;
  private readonly session = rid(8);
  private readonly endpoint: string | null = null;
  consent: Consent;

  constructor() {
    const c = read(CONSENT_KEY);
    this.consent = c === 'yes' || c === 'no' ? c : 'unset';
    if (this.consent === 'yes') this.install = read(ID_KEY) ?? this.newId();
    if (!isPortal && (location.protocol === 'http:' || location.protocol === 'https:') && !/claude\.ai|claudeusercontent/.test(location.host)) this.endpoint = `${location.origin}/a`;
    setInterval(() => this.flush(), 15000);
    addEventListener('pagehide', () => this.flush());
  }

  private newId(): string {
    const id = rid(16);
    write(ID_KEY, id);
    return id;
  }

  /** True when the game is served by a BOT INVASION server (the only case where statistics exist). */
  get available(): boolean {
    return this.endpoint !== null;
  }

  setConsent(c: 'yes' | 'no'): void {
    this.consent = c;
    write(CONSENT_KEY, c);
    if (c === 'yes') {
      this.install = read(ID_KEY) ?? this.newId();
      for (const e of this.queue) e.i = this.install;
      this.flush();
    } else {
      this.queue = [];
      this.install = null;
      write(ID_KEY, null);
    }
  }

  track(n: AnalyticsName, p?: Record<string, string | number | boolean>): void {
    if (this.consent === 'no') return;
    this.queue.push({ n, t: Date.now(), i: this.install ?? '0'.repeat(32), s: this.session, p });
    if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
  }

  /** Events not yet sent (debug / tests). */
  pending(): readonly AnalyticsEvent[] {
    return this.queue;
  }

  flush(): void {
    if (this.consent !== 'yes' || !this.endpoint || !this.queue.length) return;
    const batch = this.queue.splice(0, 50);
    try {
      const ok = navigator.sendBeacon?.(this.endpoint, JSON.stringify(batch));
      if (!ok) this.queue.unshift(...batch);
    } catch {
      this.queue.unshift(...batch);
    }
  }
}

export const analytics = new Analytics();
