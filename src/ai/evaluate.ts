/**
 * Headless agent evaluation: the agent(s) play short deterministic matches
 * against the reference bots, entirely on the player's device. Incremental
 * so the browser UI stays responsive; deterministic so two players
 * evaluating the same spec get the same numbers (fair comparisons).
 */
import { CONFIG } from '../shared/config.ts';
import type { PersonalityKind } from '../shared/types.ts';
import { World, type PlayerSetup } from '../sim/world.ts';
import type { AgentBrain } from './commander-ai.ts';
import { scoreOf, type EvalResult } from './agent.ts';

export const REFERENCE_BOTS: readonly { name: string; personality: PersonalityKind }[] = [
  { name: 'REF-RAZOR', personality: 'aggressive' },
  { name: 'REF-MOGUL', personality: 'expansionist' },
  { name: 'REF-GLITCH', personality: 'hacker' },
  { name: 'REF-BASTION', personality: 'defender' },
];

export const EVAL_SEEDS = [101, 202, 303, 404, 505, 606, 707, 808];

export interface Contestant {
  name: string;
  brain: AgentBrain;
}

interface Acc {
  ranks: number[];
  wins: number;
  army: number;
  stolen: number;
  buildings: number;
  deaths: number;
  kills: number;
  events: number;
  finalGain: number;
}

const emptyAcc = (): Acc => ({ ranks: [], wins: 0, army: 0, stolen: 0, buildings: 0, deaths: 0, kills: 0, events: 0, finalGain: 0 });

export class Evaluator {
  private idx = 0;
  private world: World | null = null;
  private armyAtFinal: number[] = [];
  private readonly acc: Acc[];
  private readonly totalTicks: number;
  private doneTicks = 0;

  constructor(
    readonly contestants: Contestant[],
    readonly seeds: number[] = EVAL_SEEDS.slice(0, 3),
    readonly durationSec = 90,
  ) {
    this.acc = contestants.map(emptyAcc);
    this.totalTicks = seeds.length * (durationSec + 1) * CONFIG.tickRate;
  }

  get progress(): number {
    return Math.min(1, this.doneTicks / this.totalTicks);
  }

  get done(): boolean {
    return this.idx >= this.seeds.length;
  }

  private newWorld(): World {
    const seed = this.seeds[this.idx]!;
    // Seats rotate with the seed so no contestant always gets the same spawn.
    const players: PlayerSetup[] = [];
    const k = this.contestants.length;
    for (let i = 0; i < k + REFERENCE_BOTS.length && i < 5; i++) {
      if (i < k) players.push({ name: this.contestants[i]!.name, isAI: true, personality: 'opportunist', brain: this.contestants[i]!.brain });
      else players.push({ name: REFERENCE_BOTS[i - k]!.name, isAI: true, personality: REFERENCE_BOTS[i - k]!.personality });
    }
    const rot = this.idx % players.length;
    const seated = [...players.slice(rot), ...players.slice(0, rot)];
    this.armyAtFinal = [];
    // TITAN execution for every seat (agents and reference bots alike): a stable, demanding benchmark.
    return new World({ seed, players: seated, durationSec: this.durationSec, countdownSec: 1, difficulty: 'titan' });
  }

  private seatOf(w: World, c: number): number {
    return w.players.findIndex((p) => p.name === this.contestants[c]!.name && p.id >= 0);
  }

  /** Simulate up to `ticks` ticks; returns true when every match is done. */
  advance(ticks: number): boolean {
    for (let n = 0; n < ticks && !this.done; n++) {
      if (!this.world) this.world = this.newWorld();
      const w = this.world;
      w.step();
      this.doneTicks++;
      if (w.finalAssault && !this.armyAtFinal.length) this.armyAtFinal = this.contestants.map((_, c) => w.score(w.players[this.seatOf(w, c)]!));
      if (w.phase === 'ended') {
        const ranking = w.getRanking();
        this.contestants.forEach((_, c) => {
          const id = this.seatOf(w, c);
          const p = w.players[id]!;
          const r = ranking.find((x) => x.playerId === id)!;
          const a = this.acc[c]!;
          a.ranks.push(r.rank);
          if (r.rank === 1) a.wins++;
          a.army += r.robots;
          a.stolen += p.stats.stolen;
          a.buildings += p.stats.buildingsCaptured;
          a.deaths += p.stats.deaths;
          a.kills += p.stats.kills;
          a.events += p.stats.eventsWon;
          a.finalGain += Math.max(0, r.robots - (this.armyAtFinal[c] ?? r.robots));
        });
        this.idx++;
        this.world = null;
      }
    }
    return this.done;
  }

  results(): EvalResult[] {
    return this.acc.map((a) => {
      const n = Math.max(1, a.ranks.length);
      const r = {
        matches: a.ranks.length,
        avgRank: a.ranks.reduce((s, x) => s + x, 0) / n,
        winRate: a.wins / n,
        avgArmy: a.army / n,
        avgStolen: a.stolen / n,
        avgBuildings: a.buildings / n,
        avgDeaths: a.deaths / n,
        avgKills: a.kills / n,
        avgEvents: a.events / n,
        finalGain: a.finalGain / n,
      };
      return { ...r, score: scoreOf(r) };
    });
  }
}

export function evaluateSync(contestants: Contestant[], seeds?: number[], durationSec?: number): EvalResult[] {
  const e = new Evaluator(contestants, seeds, durationSec);
  while (!e.advance(2000));
  return e.results();
}
