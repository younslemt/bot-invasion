/**
 * Client analytics: anonymous, queued, batched with sendBeacon to the game
 * server's /a endpoint when the page is served by it; otherwise kept locally
 * (capped). Disabled entirely by the "analytics" setting.
 */
import type { AnalyticsEvent, AnalyticsName } from '../shared/analytics.ts';

function rid(n: number): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

class Analytics {
  enabled = true;
  private queue: AnalyticsEvent[] = [];
  private readonly install: string;
  private readonly session = rid(8);
  private endpoint: string | null = null;

  constructor() {
    let id: string | null = null;
    try {
      id = localStorage.getItem('botinvasion.iid');
      if (!id) {
        id = rid(16);
        localStorage.setItem('botinvasion.iid', id);
      }
    } catch {
      id = rid(16);
    }
    this.install = id;
    if ((location.protocol === 'http:' || location.protocol === 'https:') && !/claude\.ai|claudeusercontent/.test(location.host)) this.endpoint = `${location.origin}/a`;
    setInterval(() => this.flush(), 15000);
    addEventListener('pagehide', () => this.flush());
  }

  track(n: AnalyticsName, p?: Record<string, string | number | boolean>): void {
    if (!this.enabled) return;
    this.queue.push({ n, t: Date.now(), i: this.install, s: this.session, p });
    if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
  }

  /** Events not yet sent (debug / tests). */
  pending(): readonly AnalyticsEvent[] {
    return this.queue;
  }

  flush(): void {
    if (!this.endpoint || !this.queue.length) return;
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
