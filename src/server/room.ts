/**
 * A match room: lobby → playing → ended. Owns one authoritative World,
 * applies validated client inputs once per tick, streams interest-managed
 * snapshots, substitutes AI for disconnected players and lets them resume.
 */
import { randomInt } from 'node:crypto';
import { CONFIG } from '../shared/config.ts';
import type { GameEvent } from '../shared/types.ts';
import { World, type PlayerSetup } from '../sim/world.ts';
import { encodeSnapshot } from '../net/codec.ts';
import type { Difficulty } from '../shared/types.ts';
import { BTN, type ClientMsg, type LobbySlot, type MatchSetup, type ServerMsg } from '../net/protocol.ts';
import { AI_ROSTER } from '../shared/roster.ts';
import { quantise, ReplayRecorder, type Replay } from '../sim/replay.ts';

export interface Conn {
  send(msg: ServerMsg): void;
  close(code: number, reason: string): void;
}

export interface Member {
  token: string;
  name: string;
  conn: Conn | null;
  playerId: number;
  host: boolean;
  lastSeq: number;
  held: number;
  latch: number;
  mx: number;
  my: number;
  ax: number;
  ay: number;
  disconnectedAt: number;
}

export interface RoomOptions {
  capacity: number;
  /** Quick-match rooms start this long after creation (AI fills empty slots). */
  quickWaitMs: number;
  /** …or this soon once full. */
  fullStartMs: number;
  durationSec: number;
  countdownSec: number;
  snapshotEvery: number;
  /** Remove the room this long after the match ends / after everyone left. */
  linger: number;
  /** AI difficulty: public rooms always COMMANDER; private rooms as chosen by the host. */
  difficulty: Difficulty;
}

export type RoomState = 'lobby' | 'playing' | 'ended';

export class Room {
  state: RoomState = 'lobby';
  readonly members: Member[] = [];
  startAt: number | null;
  world: World | null = null;
  setup: MatchSetup | null = null;
  private pending: GameEvent[] = [];
  private recorder: ReplayRecorder | null = null;
  /** Deterministic input log of the finished match (sent on request; no video on the server). */
  replay: Replay | null = null;
  private acc = 0;
  private lastStep = 0;
  endedAt = 0;
  /** Revenge Challenge: private room opened from this one after the match. */
  rematchCode: string | null = null;
  emptySince = 0;
  private lastLobbySec = -1;
  readonly createdAt: number;

  constructor(
    readonly code: string,
    readonly isPrivate: boolean,
    readonly opts: RoomOptions,
    now: number,
  ) {
    this.createdAt = now;
    this.startAt = isPrivate ? null : now + opts.quickWaitMs;
  }

  get humans(): number {
    return this.members.length;
  }

  get connectedHumans(): number {
    return this.members.filter((m) => m.conn).length;
  }

  canJoin(): boolean {
    return this.state === 'lobby' && this.members.length < this.opts.capacity;
  }

  join(m: Member, now: number): void {
    m.host = this.members.length === 0;
    this.members.push(m);
    if (this.members.length >= this.opts.capacity && this.startAt !== null) this.startAt = Math.min(this.startAt, now + this.opts.fullStartMs);
    if (this.members.length >= this.opts.capacity && this.isPrivate) this.startAt = now + this.opts.fullStartMs;
    this.broadcastLobby(now);
  }

  /** Leave during the lobby: the slot is freed (host passes on). */
  leaveLobby(m: Member, now: number): void {
    const i = this.members.indexOf(m);
    if (i < 0) return;
    this.members.splice(i, 1);
    if (m.host && this.members[0]) this.members[0].host = true;
    this.broadcastLobby(now);
  }

  hostStart(m: Member, now: number): boolean {
    if (!m.host || this.state !== 'lobby') return false;
    this.startAt = now;
    return true;
  }

  broadcastLobby(now: number): void {
    for (const m of this.members) {
      if (!m.conn) continue;
      const slots: LobbySlot[] = this.members.map((o) => ({ name: o.name, you: o === m, host: o.host, connected: !!o.conn }));
      m.conn.send({
        t: 'lobby',
        code: this.code,
        private: this.isPrivate,
        capacity: this.opts.capacity,
        slots,
        startsIn: this.startAt === null ? null : Math.max(0, Math.ceil((this.startAt - now) / 1000)),
        host: m.host,
        difficulty: this.opts.difficulty,
      });
    }
  }

  private start(now: number): void {
    const players: PlayerSetup[] = this.members.map((m) => ({ name: m.name, isAI: false, personality: 'opportunist' }));
    let k = 0;
    while (players.length < this.opts.capacity) {
      const ai = AI_ROSTER[k++ % AI_ROSTER.length]!;
      players.push({ name: ai.name, isAI: true, personality: ai.personality });
    }
    const seed = randomInt(1, 2 ** 31 - 1);
    this.world = new World({ seed, players, durationSec: this.opts.durationSec, countdownSec: this.opts.countdownSec, difficulty: this.opts.difficulty });
    this.members.forEach((m, i) => {
      m.playerId = i;
      if (!m.conn) this.world!.setAIControl(i, true);
    });
    this.setup = {
      seed,
      players: players.map((p) => ({ name: p.name, isAI: p.isAI, personality: p.personality ?? 'opportunist' })),
      you: -1,
      durationSec: this.opts.durationSec,
      countdownSec: this.opts.countdownSec,
      snapshotEvery: this.opts.snapshotEvery,
      code: this.code,
      difficulty: this.opts.difficulty,
      portals: this.world.portals.map((q) => [q.x, q.y, q.exit, q.pair]),
    };
    this.recorder = new ReplayRecorder({ seed, players: this.setup.players, durationSec: this.opts.durationSec, countdownSec: this.opts.countdownSec, difficulty: this.opts.difficulty }, players.length);
    this.members.forEach((m, i) => {
      if (!m.conn) this.recorder!.toggle(0, i, true);
    });
    this.state = 'playing';
    this.lastStep = now;
    for (const m of this.members) m.conn?.send({ t: 'start', resume: false, ...this.setup, you: m.playerId });
  }

  /** Called by the server loop. */
  update(now: number): void {
    if (this.state === 'lobby') {
      if (this.startAt !== null && now >= this.startAt && this.members.length > 0) this.start(now);
      else if (Math.floor(now / 1000) !== this.lastLobbySec) {
        this.lastLobbySec = Math.floor(now / 1000);
        this.broadcastLobby(now);
      }
      return;
    }
    if (this.state !== 'playing' || !this.world) return;
    const dtMs = 1000 / CONFIG.tickRate;
    this.acc += now - this.lastStep;
    this.lastStep = now;
    let steps = 0;
    while (this.acc >= dtMs && steps < 4) {
      this.stepOnce();
      this.acc -= dtMs;
      steps++;
      if (this.state !== 'playing') return;
    }
    if (steps === 4) this.acc = 0;
  }

  private stepOnce(): void {
    const w = this.world!;
    for (const m of this.members) {
      if (!m.conn) continue;
      const b = m.held | m.latch;
      w.setInput(m.playerId, {
        mx: m.mx,
        my: m.my,
        ax: m.ax,
        ay: m.ay,
        fire: (m.held & BTN.fire) !== 0,
        hack: (b & BTN.hack) !== 0,
        shield: (b & BTN.shield) !== 0,
        dash: (b & BTN.dash) !== 0,
        mega: (b & BTN.mega) !== 0,
        assist: (m.held & BTN.assist) !== 0,
        autoAim: (m.held & BTN.autoAim) !== 0,
      });
      m.latch = 0;
    }
    this.recorder?.record(w);
    w.step();
    for (const e of w.events) this.pending.push(e);
    if (w.tick % this.opts.snapshotEvery === 0 || w.phase === 'ended') {
      const stats = w.tick % 30 === 0;
      const radar = w.tick % 16 === 0;
      for (const m of this.members) {
        if (!m.conn) continue;
        m.conn.send(encodeSnapshot(w, m.playerId, m.lastSeq, this.pending, stats, radar));
      }
      this.pending = [];
    }
    if (w.phase === 'ended') {
      this.state = 'ended';
      this.endedAt = Date.now();
      this.replay = this.recorder?.finish(w) ?? null;
      const msg: ServerMsg = { t: 'end', ranking: w.getRanking(), stats: w.players.map((p) => ({ ...p.stats })) };
      for (const m of this.members) m.conn?.send(msg);
    }
  }

  /** Validated input from a member (see server for shape checks). */
  input(m: Member, msg: Extract<ClientMsg, { t: 'i' }>): void {
    if (this.state !== 'playing') return;
    if (msg.s <= m.lastSeq) return; // stale / replayed
    m.lastSeq = msg.s;
    // Quantised to 1/100 so replays stay small; applied identically live and in replay.
    m.mx = quantise(msg.mx);
    m.my = quantise(msg.my);
    m.ax = quantise(msg.ax);
    m.ay = quantise(msg.ay);
    // Rising edges between ticks are latched so short taps are never lost.
    m.latch |= msg.b & ~m.held;
    m.held = msg.b;
  }

  disconnect(m: Member, now: number): void {
    m.conn = null;
    m.disconnectedAt = now;
    if (this.state === 'lobby') {
      this.leaveLobby(m, now);
      return;
    }
    if (this.state === 'playing' && this.world) {
      this.world.setAIControl(m.playerId, true);
      this.recorder?.toggle(this.world.tick, m.playerId, true);
    }
  }

  resume(m: Member, conn: Conn, now: number): void {
    m.conn = conn;
    m.held = m.latch = 0;
    if (this.state === 'lobby') {
      this.broadcastLobby(now);
      return;
    }
    if (this.state === 'playing' && this.world && this.setup) {
      this.world.setAIControl(m.playerId, false);
      this.recorder?.toggle(this.world.tick, m.playerId, false);
      conn.send({ t: 'start', resume: true, ...this.setup, you: m.playerId });
    }
    if (this.state === 'ended' && this.world) conn.send({ t: 'end', ranking: this.world.getRanking(), stats: this.world.players.map((p) => ({ ...p.stats })) });
  }

  /** True when the room can be discarded. */
  isDead(now: number): boolean {
    if (this.state === 'lobby') return this.members.length === 0;
    if (this.state === 'ended') return now - this.endedAt > this.opts.linger;
    if (this.connectedHumans === 0) {
      if (!this.emptySince) this.emptySince = now;
      return now - this.emptySince > this.opts.linger;
    }
    this.emptySince = 0;
    return false;
  }
}

export function makeCode(taken: Set<string>): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[randomInt(0, A.length)];
    if (!taken.has(c)) return c;
  }
}
