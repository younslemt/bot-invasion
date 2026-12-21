/**
 * BOT INVASION — centralised balancing parameters (Milestone 2: city action).
 *
 * Every gameplay number lives here. Simulation, AI and rendering read these
 * values; nothing is hard-coded elsewhere. See BALANCING.md for rationale.
 * Units: world pixels, seconds, energy points, hit points.
 */

export type UnitClass = 'worker' | 'soldier' | 'hacker' | 'guardian' | 'medic' | 'golden';
export type WeaponId = 'pulse' | 'twin' | 'tri' | 'rapid' | 'heavy' | 'emp' | 'unit';

export interface WeaponSpec {
  dmg: number;
  cooldownSec: number;
  speed: number;
  range: number;
  /** Random spread (radians, deterministic RNG). */
  spread: number;
  /** Number of bolts per shot. */
  count: number;
  /** Angle between bolts when count > 1 (radians); 0 = parallel. */
  fan: number;
  /** Lateral offset between parallel bolts. */
  gap: number;
  splash: number;
  empStunSec: number;
}

export interface TierSpec {
  name: string;
  min: number;
  hp: number;
  radius: number;
  speedMult: number;
  dmgMult: number;
  armor: number;
  hackPower: number;
  hackRangeBonus: number;
  chainBonus: number;
  /** Workers that carry a light blaster (autonomous armed escorts). */
  armedEscorts: number;
  weapons: WeaponId[];
}

export interface ClassSpec {
  hp: number;
  radius: number;
  speed: number;
  /** Hack time multiplier when this class is the target. */
  hackMult: number;
  weapon: WeaponId | null;
  spawnWeight: number;
}

export const CONFIG = {
  tickRate: 30,

  match: {
    /** Viral-first format: short, intense 3-minute matches. */
    durationSec: 180,
    countdownSec: 3,
    /** Final Assault phase length (last N seconds). */
    finalAssaultSec: 45,
    finalCountdownSec: 10,
    /** Last seconds: OVERLOAD — hacks faster and longer chains, for last-second comebacks. */
    overloadSec: 15,
    overloadHackMult: 0.6,
    overloadChainBonus: 2,
    playerCount: 5,
    maxPlayers: 8,
  },

  world: { width: 3600, height: 2600 },

  commander: {
    baseSpeed: 225,
    accel: 12,
    /** Out-of-combat health regeneration. */
    regenPerSec: 3,
    regenDelaySec: 4,
    respawnSec: 4,
    spawnShieldSec: 3,
    /** Share of followers that scatter as neutrals when the commander is destroyed. */
    deathLossFraction: 0.4,
    scatterStunSec: 1.2,
    scatterSpeed: 220,
    hackingSpeedMult: 0.55,
  },

  dash: { cost: 16, cooldownSec: 3.5, speed: 760, durationSec: 0.2 },

  shield: {
    cost: 30,
    durationSec: 2.5,
    cooldownSec: 10,
    guardianBonusSec: 0.15,
    guardianBonusMaxSec: 1.0,
  },

  /**
   * MEGA PULSE: rechargeable special attack. Charges by fighting, hacking and
   * collecting; when full, one press releases a shockwave around the commander
   * (damage + push + stun on enemy robots: workers survive, stunned, ready
   * to be hacked). Same rules for everyone.
   */
  mega: { max: 100, passivePerSec: 0.5, perDamage: 0.06, perHack: 10, perPickup: 10, radius: 250, damage: 26, commanderDamage: 22, pushPx: 90, stunSec: 1.4 },
  energy: { max: 100, start: 60, regenPerSec: 5, padRegenPerSec: 20 },

  /** Commander evolution. Thresholds are follower counts. */
  tiers: [
    { name: 'SCOUT', min: 0, hp: 100, radius: 15, speedMult: 1.1, dmgMult: 1.0, armor: 0, hackPower: 1.0, hackRangeBonus: 0, chainBonus: 0, armedEscorts: 0, weapons: ['pulse'] },
    { name: 'HUNTER', min: 5, hp: 120, radius: 16, speedMult: 1.05, dmgMult: 1.15, armor: 0.05, hackPower: 1.05, hackRangeBonus: 10, chainBonus: 0, armedEscorts: 0, weapons: ['pulse'] },
    { name: 'COMMANDER', min: 10, hp: 145, radius: 18, speedMult: 1.0, dmgMult: 1.15, armor: 0.08, hackPower: 1.15, hackRangeBonus: 20, chainBonus: 0, armedEscorts: 3, weapons: ['twin'] },
    { name: 'WARLORD', min: 20, hp: 170, radius: 20, speedMult: 0.97, dmgMult: 1.2, armor: 0.12, hackPower: 1.35, hackRangeBonus: 30, chainBonus: 1, armedEscorts: 5, weapons: ['twin'] },
    { name: 'OVERLORD', min: 35, hp: 195, radius: 22, speedMult: 0.94, dmgMult: 1.25, armor: 0.16, hackPower: 1.45, hackRangeBonus: 40, chainBonus: 1, armedEscorts: 7, weapons: ['tri'] },
    { name: 'TITAN', min: 50, hp: 220, radius: 24, speedMult: 0.9, dmgMult: 1.3, armor: 0.2, hackPower: 1.55, hackRangeBonus: 50, chainBonus: 2, armedEscorts: 9, weapons: ['tri', 'heavy'] },
    { name: 'COLOSSUS', min: 75, hp: 245, radius: 26, speedMult: 0.86, dmgMult: 1.35, armor: 0.23, hackPower: 1.65, hackRangeBonus: 60, chainBonus: 2, armedEscorts: 11, weapons: ['tri', 'heavy'] },
    { name: 'OMEGA', min: 100, hp: 270, radius: 28, speedMult: 0.82, dmgMult: 1.4, armor: 0.26, hackPower: 1.8, hackRangeBonus: 70, chainBonus: 3, armedEscorts: 14, weapons: ['tri', 'heavy', 'emp'] },
  ] as TierSpec[],
  /** Followers must fall this far below a tier's minimum before regressing… */
  tierHysteresis: 2,
  /** …and stay there this long. */
  tierDownDelaySec: 1.5,

  weapons: {
    pulse: { dmg: 14, cooldownSec: 0.3, speed: 920, range: 560, spread: 0.02, count: 1, fan: 0, gap: 0, splash: 0, empStunSec: 0 },
    twin: { dmg: 12, cooldownSec: 0.28, speed: 940, range: 580, spread: 0.02, count: 2, fan: 0, gap: 9, splash: 0, empStunSec: 0 },
    tri: { dmg: 11, cooldownSec: 0.26, speed: 950, range: 600, spread: 0.02, count: 3, fan: 0.11, gap: 0, splash: 0, empStunSec: 0 },
    rapid: { dmg: 7, cooldownSec: 0.09, speed: 1000, range: 500, spread: 0.09, count: 1, fan: 0, gap: 0, splash: 0, empStunSec: 0 },
    heavy: { dmg: 42, cooldownSec: 0.8, speed: 720, range: 640, spread: 0.0, count: 1, fan: 0, gap: 0, splash: 60, empStunSec: 0 },
    emp: { dmg: 5, cooldownSec: 1.1, speed: 650, range: 460, spread: 0.0, count: 1, fan: 0, gap: 0, splash: 90, empStunSec: 1.6 },
    unit: { dmg: 6, cooldownSec: 0.85, speed: 800, range: 300, spread: 0.06, count: 1, fan: 0, gap: 0, splash: 0, empStunSec: 0 },
  } as Record<WeaponId, WeaponSpec>,
  friendlyFire: false,
  projectilePool: 900,
  /** Fraction of a hit's damage applied when a shot crosses a splash radius edge. */
  splashFalloff: 0.5,

  classes: {
    worker: { hp: 30, radius: 10, speed: 1, hackMult: 1.0, weapon: null, spawnWeight: 52 },
    soldier: { hp: 42, radius: 11, speed: 1, hackMult: 1.25, weapon: 'unit', spawnWeight: 20 },
    hacker: { hp: 28, radius: 10, speed: 1, hackMult: 1.15, weapon: null, spawnWeight: 10 },
    guardian: { hp: 75, radius: 12, speed: 0.92, hackMult: 1.8, weapon: null, spawnWeight: 9 },
    medic: { hp: 32, radius: 10, speed: 1, hackMult: 1.1, weapon: null, spawnWeight: 9 },
    golden: { hp: 160, radius: 14, speed: 1.15, hackMult: 2.4, weapon: 'heavy', spawnWeight: 0 },
  } as Record<UnitClass, ClassSpec>,

  units: {
    neutralSpeed: 42,
    followerSpeedBonus: 70,
    followerCatchUpMult: 1.3,
    targetIntervalTicks: 6,
    soldierDmgMult: 1.0,
    escortDmgMult: 0.6,
    /** Followers further than this from their commander for too long are regrouped. */
    regroupDist: 520,
    regroupAfterSec: 6,
    /** Chance that a destroyed robot is salvageable (drops as a dazed neutral instead of scrap). */
    salvageChance: 0.35,
    salvageHpFrac: 0.5,
    salvageStunSec: 1.5,
  },

  guardian: { auraRadius: 95, dmgReductionPer: 0.15, dmgReductionMax: 0.45, hackResistPer: 0.3, hackResistMax: 0.9 },
  medic: { radius: 120, healPerSec: 7 },
  hackerUnit: { radius: 280, bonusPer: 0.15, bonusMax: 0.6 },

  recruit: {
    radius: 72,
    timeSec: 0.35,
    /** Smallest army connects up to this factor faster. */
    underdogTimeFactorMin: 0.55,
    /** Large armies recruit a little slower (diminishing returns). */
    sizePenaltyPer: 0.006,
    sizePenaltyMax: 0.8,
  },

  hack: {
    range: 240,
    cost: 16,
    /** Share of the cost paid when the hack starts; the rest on success. */
    startCostFrac: 0.4,
    baseTimeSec: 1.0,
    /** Damaged targets are easier: time *= minHpFactor + (1-minHpFactor)*hpFraction. */
    minHpFactor: 0.45,
    /** Local network strength: defender robots around the target make it harder (edges are weak points). */
    networkRadius: 110,
    networkStrengthPer: 0.035,
    networkStrengthMax: 0.35,
    stunnedTargetMult: 0.6,
    /** Progress lost per point of damage taken by the hacking commander, relative to max HP. */
    interruptPerHpFrac: 1.4,
    loseTargetSec: 0.4,
    cooldownSec: 0.5,
    immunitySec: 4,
    goldenTimeSec: 2.6,
  },

  chain: { maxDirect: 2, maxTotal: 3, energyPerRobot: 8, range: 80, cooldownSec: 3 },

  neutrals: {
    initial: 80,
    target: 85,
    finalTarget: 110,
    spawnPerSec: 2.4,
    finalSpawnPerSec: 4.5,
    maxRobots: 420,
    eventReserve: 30,
    stunSec: 1.2,
  },

  buildings: {
    captureRadius: 120,
    captureSec: 4,
    /** Taking a building from another owner first neutralises it (faster than capture). */
    neutraliseSec: 2.5,
    decayPerSec: 0.15,
    armyBonusPer: 0.03,
    armyBonusMax: 0.5,
    factory: { intervalSec: 7, finalAssaultMult: 2, maxArmy: 140 },
    power: { energyBonusPerSec: 4 },
    repair: { radius: 190, healPerSec: 14 },
  },

  events: {
    /** Major contested events: first at ~30 s; next one 25–40 s after the previous ENDS (≈ 55–80 s between starts); crates fill the gaps. */
    firstAtSec: 30,
    minGapSec: 25,
    maxGapSec: 40,
    /** Announcement countdown before activation. */
    announceSec: 5,
    noEventLastSec: 12,
    supplyDrop: { durationSec: 30, pickupRadius: 42, rewardSec: 40, weapons: ['rapid', 'heavy', 'emp'] as WeaponId[] },
    goldenRobot: { durationSec: 40, bonusWorkers: 2 },
    dataHeist: { durationSec: 35, radius: 110, captureSec: 6, rewardRobots: 6 },
    energyRush: { durationSec: 20, energyPerSec: 30, captureMult: 2 },
    bountyHunt: { durationSec: 40, leadMargin: 6, rewardRobots: 6, survivorRobots: 3 },
  },

  ai: {
    thinkIntervalSec: 0.3,
    repathSec: 1.0,
    aimErrorRad: 0.08,
    reactionSec: 0.25,
  },

  /** v0.4.3 interactive map elements (see src/sim/chaos.ts). Initial balancing values. */
  chaos: {
    portals: { pairs: 2, radius: 46, channelSec: 1.0, cooldownSec: 14, minPairDist: 1500, exitOffset: 75, followerSpread: 170 },
    pickupRadius: 30,
    crates: { firstSec: [15, 25] as [number, number], gapSec: [20, 35] as [number, number], maxActive: 3, lifeSec: 35, rarity: [0.5, 0.3, 0.15, 0.05] as [number, number, number, number] },
    capsules: { firstSec: [35, 45] as [number, number], gapSec: [35, 50] as [number, number], maxActive: 2, lifeSec: 30 },
    emp: { fromSec: 45, chance: 0.22, radius: 230, stunSec: 2.5, immuneSec: 8 },
    buffSec: { rapid: 12, hackBoost: 14, overshield: 25, speed: 10, overdrive: 12, overclock: 12 },
    /** Effects of the temporary boosts (modest, no stacking). */
    effects: { rapidCooldownMult: 0.7, hackTimeMult: 0.65, overshieldDurationMult: 1.6, speedMult: 1.2, overdriveDmgMult: 1.2 },
    golden: { pulseEverySec: 10, pulseRadius: 150, pulseStunSec: 1.5 },
    /** Guaranteed final objective (Golden Robot) announced at this many seconds left. */
    finalObjectiveLeftSec: 42,
  },

  /** Optional soft aim assist (touch screens). Same rule for every human who turns it on. */
  aimAssist: { coneRad: 0.24, strength: 0.65 },

  formation: { turnRatePerSec: 4, linkIntervalTicks: 6, linkMaxDist: 95 },
} as const;

export type GameConfig = typeof CONFIG;

export const DT = 1 / CONFIG.tickRate;

export function secToTicks(sec: number): number {
  return Math.round(sec * CONFIG.tickRate);
}

export const UNIT_CLASSES: readonly UnitClass[] = ['worker', 'soldier', 'hacker', 'guardian', 'medic', 'golden'];
