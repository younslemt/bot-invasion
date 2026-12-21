/**
 * Deterministic replays without video recording.
 *
 * A replay is the match setup (seed, players, durations) + the inputs that
 * humans actually applied each tick (stored only when they change) + AI
 * substitution toggles. Because the simulation and the AIs are deterministic,
 * re-simulating reproduces the exact match (verified with the final hash).
 * A 3-minute match weighs a few dozen KB; clips are rendered on the
 * player's own device only when they ask for one.
 */
import type { Difficulty, PersonalityKind, PlayerInput } from '../shared/types.ts';
import { World } from './world.ts';

export const REPLAY_VERSION = 1;

export interface ReplaySetup {
  seed: number;
  players: { name: string; isAI: boolean; personality: PersonalityKind }[];
  durationSec: number;
  countdownSec: number;
  /** Absent in replays recorded before v0.4.2 (= COMMANDER). */
  difficulty?: Difficulty;
}

export interface Replay {
  v: number;
  setup: ReplaySetup;
  /** inputs[player] = [tick, mx, my, ax, ay, bits][] (only changes). */
  inputs: number[][][];
  /** [tick, player, isAI] */
  ai: number[][];
  endTick: number;
  hash: string;
}

const bits = (i: PlayerInput): number => (i.fire ? 1 : 0) | (i.hack ? 2 : 0) | (i.shield ? 4 : 0) | (i.dash ? 8 : 0) | (i.assist ? 16 : 0) | (i.autoAim ? 32 : 0) | (i.mega ? 64 : 0);

/** Round to 1/100: inputs are quantised *before* being applied so replays stay compact and exact. */
export function quantise(v: number): number {
  return Math.round(v * 100) / 100;
}

export function quantiseInput(i: PlayerInput): PlayerInput {
  return { ...i, mx: quantise(i.mx), my: quantise(i.my), ax: quantise(i.ax), ay: quantise(i.ay) };
}

export class ReplayRecorder {
  private readonly inputs: number[][][];
  private readonly last: string[];
  private readonly ai: number[][] = [];

  constructor(
    private readonly setup: ReplaySetup,
    players: number,
  ) {
    this.inputs = Array.from({ length: players }, () => []);
    this.last = Array.from({ length: players }, () => '');
  }

  /** Call right before world.step(), after inputs were applied. */
  record(w: World): void {
    for (const p of w.players) {
      if (p.isAI) continue;
      const i = p.input;
      const row = [w.tick, i.mx, i.my, i.ax, i.ay, bits(i)];
      const key = row.slice(1).join(',');
      if (key !== this.last[p.id]) {
        this.inputs[p.id]!.push(row);
        this.last[p.id] = key;
      }
    }
  }

  /** AI substitution changes (disconnect / reconnect), recorded at the tick they take effect. */
  toggle(tick: number, player: number, isAI: boolean): void {
    this.ai.push([tick, player, isAI ? 1 : 0]);
    this.last[player] = '';
  }

  finish(w: World): Replay {
    return { v: REPLAY_VERSION, setup: this.setup, inputs: this.inputs, ai: this.ai, endTick: w.tick, hash: w.hash() };
  }
}

/** Re-simulate a replay tick by tick. `onTick` returning true stops early. */
export class ReplayPlayer {
  readonly world: World;
  private readonly cursor: number[];
  private aiCursor = 0;

  constructor(readonly replay: Replay) {
    const s = replay.setup;
    this.world = new World({ seed: s.seed, players: s.players.map((p) => ({ ...p })), durationSec: s.durationSec, countdownSec: s.countdownSec, difficulty: s.difficulty });
    this.cursor = replay.inputs.map(() => 0);
  }

  get done(): boolean {
    return this.world.phase === 'ended' || this.world.tick >= this.replay.endTick;
  }

  step(): void {
    const w = this.world;
    const r = this.replay;
    while (this.aiCursor < r.ai.length && r.ai[this.aiCursor]![0]! <= w.tick) {
      const [, pid, ai] = r.ai[this.aiCursor++]!;
      w.setAIControl(pid!, ai === 1);
    }
    r.inputs.forEach((rows, pid) => {
      const p = w.players[pid];
      if (!p || p.isAI) return;
      let c = this.cursor[pid]!;
      while (c + 1 < rows.length && rows[c + 1]![0]! <= w.tick) c++;
      this.cursor[pid] = c;
      const row = rows[c];
      if (!row || row[0]! > w.tick) return;
      const b = row[5]!;
      // Recorded values are already sanitised: apply verbatim (re-normalising could flip low bits).
      p.input = { mx: row[1]!, my: row[2]!, ax: row[3]!, ay: row[4]!, fire: (b & 1) !== 0, hack: (b & 2) !== 0, shield: (b & 4) !== 0, dash: (b & 8) !== 0, assist: (b & 16) !== 0, autoAim: (b & 32) !== 0, mega: (b & 64) !== 0 };
    });
    w.step();
  }

  /** Fast-forward (no rendering) until a tick. */
  seek(tick: number): void {
    while (!this.done && this.world.tick < tick) this.step();
  }
}

/** Full re-simulation; returns the final world (tests compare hash with replay.hash). */
export function runReplay(replay: Replay): World {
  const pl = new ReplayPlayer(replay);
  while (!pl.done) pl.step();
  return pl.world;
}
