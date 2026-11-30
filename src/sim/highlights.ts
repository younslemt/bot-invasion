/**
 * Viral highlight detection: re-simulates a replay and scores every tick
 * from the focus player's point of view (steals and chains, commander
 * kills, evolutions, event wins, comebacks, last-second overload plays),
 * then picks the best non-overlapping 12-second windows for vertical clips.
 */
import { CONFIG } from '../shared/config.ts';
import type { GameEvent } from '../shared/types.ts';
import { ReplayPlayer, type Replay } from './replay.ts';

export type HighlightKind = 'chain' | 'steal' | 'kill' | 'evolve' | 'event' | 'comeback' | 'victory' | 'battle';

export interface Highlight {
  startTick: number;
  endTick: number;
  score: number;
  kind: HighlightKind;
  /** Short caption key data (rendered by the client in the player's language). */
  detail: number;
  /** World position of the key moment (NaN = follow the player). */
  x: number;
  y: number;
}

export const CLIP_SECONDS = 12;

interface Mark {
  tick: number;
  score: number;
  kind: HighlightKind;
  detail: number;
  x: number;
  y: number;
}

export function scoreEvent(e: GameEvent, me: number): Omit<Mark, 'tick' | 'x' | 'y'> | null {
  switch (e.t) {
    case 'hackSuccess':
      if (e.player !== me) return null;
      return e.chain > 0 ? { score: 8 + e.chain * 5, kind: 'chain', detail: e.chain + 1 } : { score: 4, kind: 'steal', detail: 1 };
    case 'commanderDown':
      return e.by === me ? { score: 10 + Math.min(10, e.lost * 0.4), kind: 'kill', detail: e.lost } : null;
    case 'evolve':
      return e.player === me && e.up ? { score: 3 + e.tier * 1.5, kind: 'evolve', detail: e.tier } : null;
    case 'eventWon':
      return e.player === me ? { score: 9, kind: 'event', detail: 0 } : null;
    case 'destroyed':
      return e.by === me ? { score: 0.7, kind: 'battle', detail: 1 } : null;
    case 'capture':
      return e.player === me ? { score: 4, kind: 'event', detail: 1 } : null;
    default:
      return null;
  }
}

/**
 * Incremental scanner (lets a phone re-simulate a 3-minute match in slices
 * without freezing the UI); `detectHighlights` is the synchronous wrapper.
 */
export class HighlightScanner {
  private readonly pl: ReplayPlayer;
  private readonly marks: Mark[] = [];
  private readonly rankAt: number[] = [];

  constructor(
    readonly replay: Replay,
    readonly me: number,
  ) {
    this.pl = new ReplayPlayer(replay);
  }

  get progress(): number {
    return Math.min(1, this.pl.world.tick / Math.max(1, this.replay.endTick));
  }

  get done(): boolean {
    return this.pl.done;
  }

  /** Simulate up to `ticks` more ticks; returns true when finished. */
  advance(ticks: number): boolean {
    const w = this.pl.world;
    const me = this.me;
    for (let n = 0; n < ticks && !this.pl.done; n++) {
      this.pl.step();
      const c = w.core(w.players[me]!);
      for (const e of w.events) {
        const s = scoreEvent(e, me);
        if (!s) continue;
        const mult = w.overload ? 1.6 : w.finalAssault ? 1.25 : 1;
        const pos = 'x' in e && typeof e.x === 'number' ? { x: e.x, y: (e as { y: number }).y } : { x: c.x, y: c.y };
        this.marks.push({ tick: w.tick, ...s, score: s.score * mult, ...pos });
      }
      if (w.tick % 30 === 0) this.rankAt[w.tick] = w.getRanking().find((r) => r.playerId === me)!.rank;
    }
    return this.pl.done;
  }

  /** Final ranking of the re-simulated match. */
  get finalRank(): number {
    return this.pl.world.getRanking().find((r) => r.playerId === this.me)!.rank;
  }

  result(max = 3): Highlight[] {
    const w = this.pl.world;
    const me = this.me;
    const marks = [...this.marks];
    const rankAt = this.rankAt;
    const endTick = w.tick;
    // Comebacks: two places or more gained within ~10 s.
    for (let t = Math.max(300, (this.replay.setup.countdownSec + 20) * CONFIG.tickRate); t < rankAt.length; t += 30) {
      const before = rankAt[t - 300];
      const now = rankAt[t];
      if (before && now && before - now >= 2) marks.push({ tick: t, score: 6 + (before - now) * 3, kind: 'comeback', detail: now, x: NaN, y: NaN });
    }
    if (this.finalRank === 1) marks.push({ tick: endTick - 5, score: 12, kind: 'victory', detail: 1, x: NaN, y: NaN });

    const len = CLIP_SECONDS * CONFIG.tickRate;
    const minStart = this.replay.setup.countdownSec * CONFIG.tickRate;
    const out: Highlight[] = [];
    const used: [number, number][] = [];
    const sorted = [...marks].sort((a, b) => b.score - a.score || a.tick - b.tick);
    for (const m of sorted) {
      if (out.length >= max) break;
      // The window ends ~3 s after the key moment so the payoff is visible.
      let end = Math.min(endTick, m.tick + 3 * CONFIG.tickRate);
      let start = Math.max(minStart, end - len);
      end = Math.min(endTick, start + len);
      start = Math.max(0, end - len);
      if (used.some(([a, b]) => start < b && end > a)) continue;
      const score = marks.filter((k) => k.tick >= start && k.tick <= end).reduce((sum, k) => sum + k.score, 0);
      used.push([start, end]);
      out.push({ startTick: start, endTick: end, score, kind: m.kind, detail: m.detail, x: m.x, y: m.y });
    }
    if (!out.length) out.push({ startTick: Math.max(0, endTick - len), endTick, score: 0, kind: 'battle', detail: 0, x: NaN, y: NaN });
    void me;
    return out.sort((a, b) => b.score - a.score);
  }
}

export function detectHighlights(replay: Replay, me: number, max = 3): Highlight[] {
  const sc = new HighlightScanner(replay, me);
  while (!sc.advance(1000));
  return sc.result(max);
}
