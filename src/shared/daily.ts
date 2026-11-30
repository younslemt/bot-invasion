/**
 * Daily Challenge: one seed and one objective per UTC day, identical for
 * every player in the world, played locally against the AIs (zero server
 * cost). The score is computed from the match statistics, and the result is
 * shared as a link `?daily=YYYY-MM-DD` that replays exactly the same match setup.
 */
import type { PlayerStats } from './types.ts';

export type DailyObjective = 'army' | 'stolen' | 'kills' | 'buildings' | 'chain' | 'peak' | 'events';

export const DAILY_OBJECTIVES: readonly DailyObjective[] = ['army', 'stolen', 'chain', 'buildings', 'kills', 'peak', 'events'];

/** Points per unit of the objective metric (balanced so a good run is ~300–600 points). */
const WEIGHT: Record<DailyObjective, number> = { army: 4, stolen: 9, kills: 40, buildings: 45, chain: 60, peak: 3, events: 90 };
const RANK_BONUS = [150, 90, 50, 20, 0, 0, 0, 0];

export interface DailyChallenge {
  date: string;
  seed: number;
  objective: DailyObjective;
}

export function isDailyDate(s: string | null): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** FNV-1a: stable 31-bit seed from the date string. */
export function dailySeed(date: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < date.length; i++) {
    h ^= date.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 2147483646) + 1;
}

export function dailyChallenge(date: string): DailyChallenge {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  return { date, seed: dailySeed(date), objective: DAILY_OBJECTIVES[((day % DAILY_OBJECTIVES.length) + DAILY_OBJECTIVES.length) % DAILY_OBJECTIVES.length]! };
}

export function objectiveMetric(o: DailyObjective, stats: PlayerStats, finalArmy: number): number {
  switch (o) {
    case 'army':
      return finalArmy;
    case 'stolen':
      return stats.stolen;
    case 'kills':
      return stats.kills;
    case 'buildings':
      return stats.buildingsCaptured;
    case 'chain':
      return stats.bestChain;
    case 'peak':
      return stats.peak;
    case 'events':
      return stats.eventsWon;
  }
}

export function dailyScore(o: DailyObjective, stats: PlayerStats, finalArmy: number, rank: number): number {
  return Math.round(objectiveMetric(o, stats, finalArmy) * WEIGHT[o] + (RANK_BONUS[rank - 1] ?? 0));
}
