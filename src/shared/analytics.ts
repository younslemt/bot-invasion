/**
 * Analytics event schema + metric computations (shared by client and server).
 * Anonymous by design: a random install id, no names, no device fingerprint.
 * The server keeps aggregates in memory (and optionally a JSONL file); no
 * third-party service is involved.
 */

export const ANALYTICS_EVENTS = [
  'app_open',
  'match_start',
  'match_end',
  'invite_share',
  'invite_open',
  'rematch_request',
  'rematch_accept',
  'replay_generated',
  'replay_shared',
  'daily_played',
  'agent_eval',
  'academy_mission',
] as const;

export type AnalyticsName = (typeof ANALYTICS_EVENTS)[number];

export interface AnalyticsEvent {
  /** Event name. */
  n: AnalyticsName;
  /** Client timestamp (ms). */
  t: number;
  /** Anonymous install id (32 hex). */
  i: string;
  /** Session id (per page load). */
  s: string;
  /** Small flat properties. */
  p?: Record<string, string | number | boolean>;
}

export function validEvent(o: unknown): o is AnalyticsEvent {
  if (typeof o !== 'object' || o === null) return false;
  const e = o as Record<string, unknown>;
  if (!ANALYTICS_EVENTS.includes(e.n as AnalyticsName)) return false;
  if (typeof e.t !== 'number' || !Number.isFinite(e.t)) return false;
  if (typeof e.i !== 'string' || !/^[a-f0-9]{16,32}$/.test(e.i)) return false;
  if (typeof e.s !== 'string' || e.s.length > 40) return false;
  if (e.p !== undefined) {
    if (typeof e.p !== 'object' || e.p === null) return false;
    const entries = Object.entries(e.p as Record<string, unknown>);
    if (entries.length > 12) return false;
    for (const [k, v] of entries) {
      if (k.length > 24) return false;
      if (!['string', 'number', 'boolean'].includes(typeof v)) return false;
      if (typeof v === 'string' && v.length > 64) return false;
    }
  }
  return true;
}

const DAY = 86_400_000;
const dayOf = (ms: number): number => Math.floor(ms / DAY);

/** In-memory aggregate store with the product metrics used by the team. */
export class MetricsStore {
  private counts = new Map<string, number>();
  private firstDay = new Map<string, number>();
  private activeDays = new Map<string, Set<number>>();
  private sessions = new Map<string, { start: number; end: number; matches: number }>();

  ingest(e: AnalyticsEvent): void {
    this.counts.set(e.n, (this.counts.get(e.n) ?? 0) + 1);
    const d = dayOf(e.t);
    if (!this.firstDay.has(e.i) || this.firstDay.get(e.i)! > d) this.firstDay.set(e.i, d);
    let days = this.activeDays.get(e.i);
    if (!days) this.activeDays.set(e.i, (days = new Set()));
    days.add(d);
    const key = `${e.i}:${e.s}`;
    const s = this.sessions.get(key) ?? { start: e.t, end: e.t, matches: 0 };
    s.start = Math.min(s.start, e.t);
    s.end = Math.max(s.end, e.t);
    if (e.n === 'match_end') s.matches++;
    this.sessions.set(key, s);
  }

  count(n: AnalyticsName): number {
    return this.counts.get(n) ?? 0;
  }

  /** Share of installs first seen on day D that came back on day D+n (cohorts old enough only). */
  retention(n: number, today = dayOf(Date.now())): number | null {
    let cohort = 0;
    let back = 0;
    for (const [id, d0] of this.firstDay) {
      if (d0 + n > today) continue;
      cohort++;
      if (this.activeDays.get(id)!.has(d0 + n)) back++;
    }
    return cohort ? back / cohort : null;
  }

  summary(today = dayOf(Date.now())): Record<string, number | null> {
    const installs = this.firstDay.size;
    const sessions = [...this.sessions.values()];
    const matches = this.count('match_end');
    const invitesSent = this.count('invite_share');
    const invitesOpened = this.count('invite_open');
    const losses = this.count('match_end'); // denominators refined client-side by mode/rank props
    return {
      installs,
      d1: this.retention(1, today),
      d7: this.retention(7, today),
      d30: this.retention(30, today),
      matchesPerPlayer: installs ? matches / installs : 0,
      avgSessionMin: sessions.length ? sessions.reduce((a, s) => a + (s.end - s.start), 0) / sessions.length / 60000 : 0,
      invitesSent,
      inviteConversion: invitesSent ? invitesOpened / invitesSent : null,
      /** K = invites per user × conversion = new users brought per existing user. */
      kFactor: installs ? invitesOpened / installs : null,
      replaysGenerated: this.count('replay_generated'),
      replaysShared: this.count('replay_shared'),
      rematchRate: losses ? this.count('rematch_request') / losses : null,
      dailyPlays: this.count('daily_played'),
      agentEvals: this.count('agent_eval'),
    };
  }
}
