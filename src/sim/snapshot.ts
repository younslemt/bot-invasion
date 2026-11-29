/**
 * Serializable state for online synchronisation (Milestone 3).
 * Plain JSON-friendly arrays with quantised numbers; the server will send
 * these (or deltas of them) to clients, which interpolate between snapshots.
 */
import type { ArenaEventType, BuildingType, MatchPhase, UnitClass, WeaponId } from '../shared/types.ts';
import type { World } from './world.ts';

export interface Snapshot {
  tick: number;
  phase: MatchPhase;
  timeLeft: number;
  finalAssault: boolean;
  /** [id, cls, owner, x, y, angle*100, aim*100, hp, maxHp, flags] */
  units: [number, UnitClass, number, number, number, number, number, number, number, number][];
  players: {
    id: number;
    name: string;
    alive: boolean;
    tier: number;
    energy: number;
    followers: number;
    shield: boolean;
    hackTarget: number;
    hackProgress: number;
    weapon: WeaponId | null;
    bounty: boolean;
  }[];
  /** [x, y, vx, vy, owner, weapon] */
  projectiles: [number, number, number, number, number, WeaponId][];
  buildings: { id: number; type: BuildingType; owner: number; capturer: number; level: number; contested: boolean }[];
  event: { id: number; type: ArenaEventType; x: number; y: number; phase: string; startTick: number; endTick: number; progress: number } | null;
}

const q = (v: number): number => Math.round(v * 10) / 10;

export function snapshot(w: World): Snapshot {
  return {
    tick: w.tick,
    phase: w.phase,
    timeLeft: q(w.timeLeftSec),
    finalAssault: w.finalAssault,
    units: w.units
      .filter((u) => u.active)
      .map((u) => [u.id, u.cls, u.owner, q(u.x), q(u.y), Math.round(u.angle * 100), Math.round(u.aim * 100), Math.ceil(u.hp), u.maxHp, (w.isStunned(u) ? 1 : 0) | (u.role === 'commander' ? 2 : 0) | (u.armed ? 4 : 0)]),
    players: w.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      tier: p.tier,
      energy: Math.round(p.energy),
      followers: p.followerCount,
      shield: w.isShielded(p),
      hackTarget: p.hackTarget,
      hackProgress: Math.round(p.hackProgress * 100) / 100,
      weapon: p.weaponOverride,
      bounty: p.bounty,
    })),
    projectiles: w.projectiles.filter((p) => p.active).map((p) => [q(p.x), q(p.y), Math.round(p.vx), Math.round(p.vy), p.owner, p.weapon]),
    buildings: w.buildings.map((b) => ({ id: b.id, type: b.type, owner: b.owner, capturer: b.capturer, level: Math.round(b.level * 100) / 100, contested: b.contested })),
    event: w.arenaEvent
      ? {
          id: w.arenaEvent.id,
          type: w.arenaEvent.type,
          x: q(w.arenaEvent.x),
          y: q(w.arenaEvent.y),
          phase: w.arenaEvent.phase,
          startTick: w.arenaEvent.startTick,
          endTick: w.arenaEvent.endTick,
          progress: Math.round(w.arenaEvent.progress * 100) / 100,
        }
      : null,
  };
}
