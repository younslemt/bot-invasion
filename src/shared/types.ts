/** Shared data model used by the simulation, the AI, the client and (later) the server. */

export type RobotKind = 'bot01' | 'speed' | 'shield' | 'magnet';
export const ROBOT_KINDS: readonly RobotKind[] = ['bot01', 'speed', 'shield', 'magnet'];

export type RobotRole = 'neutral' | 'follower' | 'core';

export const NEUTRAL = -1;

export interface Robot {
  id: number;
  kind: RobotKind;
  role: RobotRole;
  /** Owning player id, or NEUTRAL (-1). */
  owner: number;
  /** Hidden robots are crashed cores waiting to respawn. */
  active: boolean;
  x: number;
  y: number;
  /** Position at the previous tick (client interpolation). */
  px: number;
  py: number;
  vx: number;
  vy: number;
  /** Formation slot index inside the owner's network, -1 when not a follower. */
  slot: number;
  /** Neutral: which player is currently connecting it, and progress 0..1. */
  connectBy: number;
  connectProgress: number;
  /** Tick until which the robot cannot be converted (anti ping-pong). */
  immuneUntil: number;
  /** Tick until which a neutral is dazed and cannot be connected. */
  stunUntil: number;
  wanderAngle: number;
  bornTick: number;
  /** Tick of last ownership change (FX). */
  changedTick: number;
}

export interface PlayerInput {
  /** Desired movement direction; magnitude is clamped to 1. */
  mx: number;
  my: number;
  /** Ability buttons. Activation happens on the rising edge. */
  shield: boolean;
  overclock: boolean;
}

export interface PlayerStats {
  captured: number;
  converted: number;
  lost: number;
  defenses: number;
  crashesDealt: number;
  crashesTaken: number;
  peak: number;
  bestChain: number;
}

export interface Personality {
  aggression: number;
  caution: number;
  greed: number;
}

export interface Player {
  id: number;
  name: string;
  isAI: boolean;
  /** For future online play: false when the human client is disconnected. */
  connected: boolean;
  personality: Personality;
  coreId: number;
  alive: boolean;
  respawnAtTick: number;
  energy: number;
  shieldUntil: number;
  shieldReadyAt: number;
  boostUntil: number;
  boostReadyAt: number;
  chainReadyAt: number;
  /** slots[0..followerCount-1] are always filled with robot ids (compact). */
  slots: number[];
  followerCount: number;
  kindCounts: Record<RobotKind, number>;
  input: PlayerInput;
  prevShield: boolean;
  prevOverclock: boolean;
  /** Current infection attempt by this player's core. */
  infectTarget: number;
  infectProgress: number;
  /** Being crashed by another core. */
  crashBy: number;
  crashProgress: number;
  stats: PlayerStats;
}

export type ArenaEventType = 'migration' | 'surge' | 'rareDrop';

export interface ArenaEvent {
  type: ArenaEventType;
  x: number;
  y: number;
  phase: 'warning' | 'active';
  warnTick: number;
  startTick: number;
  endTick: number;
  spawned: number;
}

export type MatchPhase = 'countdown' | 'playing' | 'ended';

/** One-tick notifications for presentation (audio, FX). Never used for game logic. */
export type GameEvent =
  | { t: 'connect'; robot: number; player: number }
  | { t: 'convert'; robot: number; from: number; to: number }
  | { t: 'chain'; player: number; count: number; x: number; y: number }
  | { t: 'drop'; robot: number; from: number }
  | { t: 'shield'; player: number }
  | { t: 'overclock'; player: number }
  | { t: 'denied'; player: number; reason: 'energy' | 'cooldown' }
  | { t: 'defense'; player: number }
  | { t: 'crash'; victim: number; by: number; x: number; y: number; lost: number }
  | { t: 'respawn'; player: number }
  | { t: 'lowEnergy'; player: number }
  | { t: 'arenaWarn'; type: ArenaEventType; x: number; y: number }
  | { t: 'arenaStart'; type: ArenaEventType; x: number; y: number }
  | { t: 'arenaEnd'; type: ArenaEventType }
  | { t: 'phase'; phase: MatchPhase }
  | { t: 'frenzy' };

export interface RankEntry {
  playerId: number;
  name: string;
  rank: number;
  robots: number;
  peak: number;
  converted: number;
  captured: number;
}
