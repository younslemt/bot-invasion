/**
 * Network protocol (JSON over WebSocket, permessage-deflate on the wire).
 * Shared by the authoritative server and the browser client.
 * Clients only ever send intentions (inputs, lobby actions); the server owns
 * the whole game state and streams interest-managed snapshots back.
 */
import type { Replay } from '../sim/replay.ts';
import type { ArenaEventType, GameEvent, MatchPhase, PersonalityKind, PlayerStats, RankEntry, UnitClass, WeaponId, Difficulty, PickupKind } from '../shared/types.ts';

export const PROTOCOL_VERSION = 1;
export const WS_PATH = '/ws';

/** Input buttons bitmask. */
export const BTN = { fire: 1, hack: 2, shield: 4, dash: 8, assist: 16, autoAim: 32, mega: 64 } as const;

export type ClientMsg =
  | { t: 'hello'; v: number; name: string; token?: string }
  | { t: 'quick' }
  /** Private room; creators can set the capacity (Creator Arena, 2–8). */
  | { t: 'create'; cap?: number; difficulty?: Difficulty }
  /** Revenge Challenge: after a match, open (or join) a private rematch room with the same opponents. */
  | { t: 'rematch' }
  /** Viral Replay: ask for the finished match's input log (re-simulated and rendered client-side). */
  | { t: 'replay' }
  | { t: 'join'; code: string }
  | { t: 'start' }
  | { t: 'leave' }
  /** Input: sequence number, move, aim, buttons bitmask. */
  | { t: 'i'; s: number; mx: number; my: number; ax: number; ay: number; b: number }
  | { t: 'ping'; c: number };

export interface LobbySlot {
  name: string;
  you: boolean;
  host: boolean;
  connected: boolean;
}

export interface MatchSetup {
  seed: number;
  players: { name: string; isAI: boolean; personality: PersonalityKind }[];
  you: number;
  durationSec: number;
  countdownSec: number;
  snapshotEvery: number;
  code: string;
  /** AI difficulty of this room (public rooms: COMMANDER). */
  difficulty: Difficulty;
  /** Teleport portals of this match: [x, y, exitId, pair] (absent before v0.4.3). */
  portals?: number[][];
}

export type ServerMsg =
  | { t: 'welcome'; token: string; name: string; resumed: boolean }
  | { t: 'lobby'; code: string; private: boolean; capacity: number; slots: LobbySlot[]; startsIn: number | null; host: boolean; difficulty: Difficulty }
  | ({ t: 'start'; resume: boolean } & MatchSetup)
  | WireSnapshot
  | { t: 'end'; ranking: RankEntry[]; stats: PlayerStats[] }
  | { t: 'error'; code: ErrorCode; msg: string }
  | { t: 'pong'; c: number; k: number }
  | { t: 'rematch'; code: string; from: string }
  | { t: 'replay'; data: Replay };

export type ErrorCode = 'version' | 'bad_message' | 'rate_limit' | 'room_not_found' | 'room_full' | 'not_host' | 'server_full' | 'already_in_room' | 'not_in_room' | 'server_error' | 'lobby_expired' | 'server_restart';

/** Interest-managed world snapshot. Numbers are quantised integers. */
export interface WireSnapshot {
  t: 's';
  /** Server tick. */
  k: number;
  ph: 0 | 1 | 2;
  /** bit 0 = final assault, bit 1 = overload. */
  fa: number;
  /** Last input sequence applied for this client (reconciliation). */
  ack: number;
  /** Players: [alive, tier, energy, followers, shieldLeft, dashLeft, hackTarget, hackProg%, aim*100, weaponIdx|-1, weaponLeft, bounty, ai, aimAge, fireAge, hp] */
  p: number[][];
  /** Local player extras: [shieldReadyIn, dashReadyIn, hackReadyIn] (ticks). */
  me: number[];
  /** Units: [id, cls*3+role, owner, x, y, angle*100, aim*100, hp, flags, ext1, ext2] */
  u: number[][];
  /** Projectiles: [x, y, vx, vy, owner, weaponIdx] */
  pr: number[][];
  /** Buildings: [owner, capturer, level%, contested] */
  b: number[][];
  /** Arena event: [id, typeIdx, x, y, active, startTick, endTick, progress%, capturer, targetId, contested] */
  ev: number[] | null;
  e: GameEvent[];
  /** Full stats (every ~1 s). */
  st?: PlayerStats[];
  /** Coarse radar of all armies (every ~0.5 s): x/10, y/10, owner triples. */
  rd?: number[];
  /** v0.4.3 pickups: [id, kindIdx, rarity, x, y, ticksLeft] */
  pk?: number[][];
}

export const PICKUP_KINDS: readonly PickupKind[] = ['crate', 'capsule', 'emp'];

export const CLS: readonly UnitClass[] = ['worker', 'soldier', 'hacker', 'guardian', 'medic', 'golden'];
export const WEAPONS: readonly WeaponId[] = ['pulse', 'twin', 'tri', 'rapid', 'heavy', 'emp', 'unit'];
export const EV_TYPES: readonly ArenaEventType[] = ['supplyDrop', 'goldenRobot', 'dataHeist', 'energyRush', 'bountyHunt'];
export const PHASES: readonly MatchPhase[] = ['countdown', 'playing', 'ended'];

export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  const clean = s.replace(/[^\p{L}\p{N}_\- ]/gu, '').trim().slice(0, 12);
  return clean || 'Bot-' + Math.floor(1000 + Math.random() * 9000);
}
