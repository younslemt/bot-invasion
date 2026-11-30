/** Shared data model: simulation, AI, client and (later) the authoritative server. */
import type { UnitClass, WeaponId } from './config.ts';

export type { UnitClass, WeaponId };

export type UnitRole = 'neutral' | 'follower' | 'commander' | 'dead';

export const NEUTRAL = -1;

export interface Unit {
  id: number;
  cls: UnitClass;
  role: UnitRole;
  /** Owning player id, or NEUTRAL (-1). */
  owner: number;
  /** False for destroyed units and for commanders waiting to respawn. */
  active: boolean;
  x: number;
  y: number;
  /** Position at the previous tick (render interpolation). */
  px: number;
  py: number;
  vx: number;
  vy: number;
  /** Body facing (radians) and turret/sensor aim (radians). */
  angle: number;
  aim: number;
  hp: number;
  maxHp: number;
  radius: number;
  /** Index in the owner's follower list, -1 otherwise. */
  slot: number;
  /** Network link: id of the friendly unit this one relays through (commander id at the root). */
  link: number;
  /** Formation target. */
  tx: number;
  ty: number;
  connectBy: number;
  connectProgress: number;
  immuneUntil: number;
  /** Neutral dazed / EMP-disabled until this tick. */
  stunUntil: number;
  fireReadyAt: number;
  targetId: number;
  /** Medic heal target (render + logic). */
  healId: number;
  lastHitTick: number;
  bornTick: number;
  changedTick: number;
  /** Neutral wander goal. */
  gx: number;
  gy: number;
  stuckTicks: number;
  farTicks: number;
  /** Armed worker escort (commander tier perk). */
  armed: boolean;
  /** Distance travelled (tread animation). */
  odo: number;
}

export interface PlayerInput {
  /** Movement direction, magnitude clamped to 1 (analog). */
  mx: number;
  my: number;
  /** Aim direction (any length > 0 means aiming). */
  ax: number;
  ay: number;
  fire: boolean;
  /** Abilities trigger on the rising edge. */
  hack: boolean;
  shield: boolean;
  dash: boolean;
  /** Optional soft aim assist (same rule for every human who enables it). */
  assist?: boolean;
  /** Mobile FIRE button without a drag: the server aims at the best visible enemy in range. */
  autoAim?: boolean;
}

export interface PlayerStats {
  recruited: number;
  stolen: number;
  destroyed: number;
  lost: number;
  kills: number;
  deaths: number;
  buildingsCaptured: number;
  eventsWon: number;
  highestTier: number;
  peak: number;
  bestChain: number;
  defenses: number;
  damageDealt: number;
}

export type PersonalityKind = 'aggressive' | 'opportunist' | 'expansionist' | 'defender' | 'hacker';

/** Solo / private-room AI difficulty (decision-making only; never stats). */
export type Difficulty = 'recruit' | 'commander' | 'titan' | 'omega';

export interface Player {
  id: number;
  name: string;
  isAI: boolean;
  connected: boolean;
  personality: PersonalityKind;
  coreId: number;
  alive: boolean;
  respawnAtTick: number;
  energy: number;
  shieldUntil: number;
  shieldReadyAt: number;
  dashUntil: number;
  dashReadyAt: number;
  dashX: number;
  dashY: number;
  /** Ordered follower ids; followers[0..followerCount-1] valid. */
  followers: number[];
  followerCount: number;
  classCounts: Record<UnitClass, number>;
  tier: number;
  tierDownSince: number;
  weaponReady: Record<string, number>;
  weaponOverride: WeaponId | null;
  weaponOverrideUntil: number;
  input: PlayerInput;
  prevHack: boolean;
  prevShield: boolean;
  prevDash: boolean;
  /** Last aim angle (kept when the stick is released). */
  aimAngle: number;
  lastAimTick: number;
  lastFireTick: number;
  lastMoveAngle: number;
  hackTarget: number;
  hackProgress: number;
  hackLostTicks: number;
  hackReadyAt: number;
  chainReadyAt: number;
  lastDamageTick: number;
  /** Owner of the last damage taken (−1 none) — lets AIs retaliate when provoked. */
  lastDamagedBy: number;
  /** Seat originally taken by a human (stays true while an AI substitutes after a disconnect). */
  humanSeat: boolean;
  /** Current auto-aim target (sticky while valid), −1 none. */
  autoTargetId: number;
  /** Smoothed formation heading. */
  formAngle: number;
  formMode: FormationMode;
  bounty: boolean;
  stats: PlayerStats;
}

export type FormationMode = 'explore' | 'offense' | 'defense' | 'retreat';

export interface Projectile {
  active: boolean;
  owner: number;
  weapon: WeaponId;
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  dmg: number;
  dieTick: number;
  splash: number;
  emp: number;
}

export type BuildingType = 'factory' | 'power' | 'repair';

export interface Building {
  id: number;
  type: BuildingType;
  /** Index of the solid footprint in the map's solids list. */
  solid: number;
  /** Capture zone centre. */
  zx: number;
  zy: number;
  owner: number;
  capturer: number;
  level: number;
  contested: boolean;
  nextProduceTick: number;
}

export type ArenaEventType = 'supplyDrop' | 'goldenRobot' | 'dataHeist' | 'energyRush' | 'bountyHunt';

export interface ArenaEvent {
  id: number;
  type: ArenaEventType;
  x: number;
  y: number;
  phase: 'announce' | 'active';
  announceTick: number;
  startTick: number;
  endTick: number;
  /** Generic per-event state. */
  winner: number;
  targetId: number;
  capturer: number;
  progress: number;
  contested: boolean;
  weapon: WeaponId | null;
  buildingId: number;
}

export type MatchPhase = 'countdown' | 'playing' | 'ended';

/** One-tick notifications for presentation (audio, FX, HUD). Never used for game logic. */
export type GameEvent =
  | { t: 'recruit'; unit: number; player: number }
  | { t: 'shot'; player: number; unit: number; weapon: WeaponId; x: number; y: number; angle: number }
  | { t: 'impact'; x: number; y: number; weapon: WeaponId; owner: number; unitHit: boolean }
  | { t: 'blocked'; player: number; x: number; y: number }
  | { t: 'destroyed'; unit: number; cls: UnitClass; owner: number; by: number; x: number; y: number }
  | { t: 'commanderDown'; victim: number; by: number; x: number; y: number; lost: number }
  | { t: 'respawn'; player: number }
  | { t: 'hackStart'; player: number; target: number }
  | { t: 'hackFail'; player: number; target: number; reason: 'range' | 'shield' | 'interrupted' | 'lost' }
  | { t: 'hackSuccess'; player: number; target: number; from: number; chain: number; x: number; y: number }
  | { t: 'drop'; unit: number; from: number }
  | { t: 'shield'; player: number }
  | { t: 'dash'; player: number }
  | { t: 'denied'; player: number; what: 'hack' | 'shield' | 'dash'; reason: 'energy' | 'cooldown' | 'target' }
  | { t: 'defense'; player: number }
  | { t: 'evolve'; player: number; tier: number; up: boolean }
  | { t: 'capture'; player: number; building: number }
  | { t: 'neutralise'; player: number; building: number }
  | { t: 'produce'; player: number; building: number; unit: number }
  | { t: 'eventAnnounce'; event: number; type: ArenaEventType; x: number; y: number }
  | { t: 'eventStart'; event: number; type: ArenaEventType; x: number; y: number }
  | { t: 'eventWon'; event: number; type: ArenaEventType; player: number }
  | { t: 'eventExpired'; event: number; type: ArenaEventType }
  | { t: 'weaponPickup'; player: number; weapon: WeaponId }
  | { t: 'phase'; phase: MatchPhase }
  | { t: 'finalAssault' }
  | { t: 'overload' }
  | { t: 'finalCountdown'; sec: number };

export interface RankEntry {
  playerId: number;
  name: string;
  rank: number;
  robots: number;
  peak: number;
  stolen: number;
  recruited: number;
  isAI: boolean;
}
