/**
 * Solo difficulty levels and simulated-player skill levels.
 *
 * Difficulty changes how AI commanders DECIDE and EXECUTE (reaction time,
 * aim, perception, aggression, mistakes, early protection, coordination).
 * Exception, on the first level (RECRUIT) only: AI seats deal reduced damage
 * to human seats and need longer to hack their robots, so a first match is
 * forgiving. COMMANDER and above (and every public match) use the same rules
 * for everyone.
 *
 * Public online matches always use COMMANDER. Other levels are for solo
 * matches and private rooms whose host chose them explicitly.
 */
import type { Difficulty } from '../shared/types.ts';

export type { Difficulty };
export const DIFFICULTIES: readonly Difficulty[] = ['recruit', 'commander', 'titan', 'omega'];
export const DEFAULT_SOLO_DIFFICULTY: Difficulty = 'recruit';
export const PUBLIC_DIFFICULTY: Difficulty = 'commander';

export type SkillLevel = 'novice' | 'average' | 'skilled';
export const SKILLS: readonly SkillLevel[] = ['novice', 'average', 'skilled'];

export interface AIProfile {
  /** Decision interval multiplier (×0.3 s): bigger = slower to react to the situation. */
  thinkMult: number;
  /** Delay before opening fire on a newly seen target (s). */
  reactionSec: number;
  /** Random aim error (rad, uniform ±). */
  aimErrorRad: number;
  /** 0 = shoots where the target is, 1 = perfect lead on its velocity. */
  leadFactor: number;
  /** Multiplier on fight utility (aggression). */
  fightMult: number;
  /** Multiplier on hack utility and opportunistic hacking (hacking frequency). */
  hackMult: number;
  /** Added to the minimum power ratio before engaging a commander. */
  fightRatioAdd: number;
  /** Perception radius multiplier (no AI sees the whole map). */
  perceptionMult: number;
  /** Chance per decision to pick a sub-optimal goal (natural mistakes). */
  mistakeChance: number;
  /** Seconds after the start during which human-seat commanders are not attacked unless they attack first. */
  graceSec: number;
  /** Multiplier on goals that target a human seat (never above 1: AIs do not hunt humans in particular). */
  humanFocus: number;
  /** Chance to react with the shield when being hacked / shot at low HP. */
  shieldReaction: number;
  /** Extra fight utility against the current leader (coordinated pressure). */
  leaderPressure: number;
  /** Neutral robots placed near each human seat at the start (robot availability). */
  starterNeutrals: number;
  /** Interest in crates, capsules, EMP pickups and portal shortcuts. */
  pickupMult: number;
  /** Damage dealt by AI seats (commander + robots) to human seats. Below 1 only on the first level. */
  vsHumanDamageMult: number;
  /** Time an AI needs to hack a human seat's robot. Above 1 only on the first level. */
  vsHumanHackTimeMult: number;
}

export const DIFFICULTY_PROFILES: Record<Difficulty, AIProfile> = {
  // First level (v0.4.4): made clearly easier after player feedback ("les bots sont trop forts").
  recruit: { thinkMult: 2.4, reactionSec: 1.15, aimErrorRad: 0.5, leadFactor: 0, fightMult: 0.3, hackMult: 0.3, fightRatioAdd: 0.8, perceptionMult: 0.65, mistakeChance: 0.35, graceSec: 45, humanFocus: 0.3, shieldReaction: 0.2, leaderPressure: 0, starterNeutrals: 14, pickupMult: 0.3, vsHumanDamageMult: 0.5, vsHumanHackTimeMult: 1.8 },
  commander: { thinkMult: 1.3, reactionSec: 0.4, aimErrorRad: 0.15, leadFactor: 0.5, fightMult: 0.9, hackMult: 0.9, fightRatioAdd: 0.1, perceptionMult: 0.9, mistakeChance: 0.1, graceSec: 10, humanFocus: 0.85, shieldReaction: 0.7, leaderPressure: 0, starterNeutrals: 4, pickupMult: 0.8, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
  titan: { thinkMult: 1.0, reactionSec: 0.28, aimErrorRad: 0.09, leadFactor: 0.85, fightMult: 1.15, hackMult: 1.1, fightRatioAdd: -0.05, perceptionMult: 1.0, mistakeChance: 0.03, graceSec: 0, humanFocus: 1, shieldReaction: 0.9, leaderPressure: 0.35, starterNeutrals: 0, pickupMult: 1.05, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
  omega: { thinkMult: 0.8, reactionSec: 0.18, aimErrorRad: 0.05, leadFactor: 1.0, fightMult: 1.3, hackMult: 1.25, fightRatioAdd: -0.12, perceptionMult: 1.1, mistakeChance: 0, graceSec: 0, humanFocus: 1, shieldReaction: 1, leaderPressure: 0.5, starterNeutrals: 0, pickupMult: 1.2, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
};

/**
 * Simulated humans for automated balancing: the same AI, constrained like a
 * person on a phone (slower reactions, imprecise aim, no velocity leading,
 * fewer hacks, more hesitation). Used only by tests and the balancing script.
 */
export const SKILL_PROFILES: Record<SkillLevel, AIProfile> = {
  novice: { thinkMult: 2.4, reactionSec: 0.8, aimErrorRad: 0.35, leadFactor: 0, fightMult: 0.8, hackMult: 0.45, fightRatioAdd: 0.2, perceptionMult: 0.8, mistakeChance: 0.3, graceSec: 0, humanFocus: 1, shieldReaction: 0.2, leaderPressure: 0, starterNeutrals: 0, pickupMult: 0.6, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
  average: { thinkMult: 1.6, reactionSec: 0.5, aimErrorRad: 0.2, leadFactor: 0.3, fightMult: 1.0, hackMult: 0.8, fightRatioAdd: 0.05, perceptionMult: 0.9, mistakeChance: 0.15, graceSec: 0, humanFocus: 1, shieldReaction: 0.5, leaderPressure: 0, starterNeutrals: 0, pickupMult: 0.85, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
  skilled: { thinkMult: 1.0, reactionSec: 0.3, aimErrorRad: 0.1, leadFactor: 0.7, fightMult: 1.1, hackMult: 1.1, fightRatioAdd: 0, perceptionMult: 1.0, mistakeChance: 0.04, graceSec: 0, humanFocus: 1, shieldReaction: 0.85, leaderPressure: 0, starterNeutrals: 0, pickupMult: 1.0, vsHumanDamageMult: 1, vsHumanHackTimeMult: 1 },
};

export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === 'string' && (DIFFICULTIES as readonly string[]).includes(v);
}

export function nextDifficulty(d: Difficulty): Difficulty | null {
  const i = DIFFICULTIES.indexOf(d);
  return DIFFICULTIES[i + 1] ?? null;
}
