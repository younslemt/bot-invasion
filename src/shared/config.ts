/**
 * BOT INVASION — centralised balancing parameters.
 *
 * Every gameplay number lives here so designers can tune the game without
 * touching simulation or rendering code. See BALANCING.md for the rationale
 * behind each value. Units: world pixels, seconds, energy points.
 */

export const CONFIG = {
  /** Fixed simulation rate (Hz). Same rate the authoritative server will run. */
  tickRate: 30,

  match: {
    durationSec: 180,
    countdownSec: 3,
    /** Last N seconds: "frenzy" — faster neutral spawns to keep comebacks possible. */
    frenzyLastSec: 30,
    playerCount: 4,
    maxPlayers: 8,
  },

  arena: {
    width: 2200,
    height: 2200,
  },

  robot: {
    radius: 10,
    coreRadius: 17,
    neutralSpeed: 38,
    /** Followers move toward their formation slot at (dist * gain) px/s, capped. */
    followerGain: 7,
    followerMaxSpeedBonus: 140,
    /** Spacing of the sunflower formation around the core. */
    slotSpacing: 15.5,
  },

  core: {
    baseSpeed: 235,
    /** Large networks are slightly slower (comeback lever). */
    sizeSlowPerFollower: 0.0035,
    maxSizeSlow: 0.3,
    /** Velocity smoothing factor per second. */
    accel: 11,
  },

  connect: {
    /** Distance from the core centre within which neutrals get connected. */
    radius: 64,
    timeSec: 0.3,
    magnetBonusPerBot: 8,
    magnetBonusMax: 40,
    /** Smallest network connects up to this factor faster (1 = no bonus). */
    underdogTimeFactorMin: 0.55,
  },

  infect: {
    /** Extra reach beyond core + robot radius. */
    radiusExtra: 22,
    timeSec: 0.55,
    shieldKindTimeMult: 2.2,
    cost: 12,
    /** A freshly converted robot cannot be converted again for this long. */
    immunitySec: 3,
  },

  chain: {
    /** Direct children of the converted robot that can be pulled along. */
    maxDirect: 2,
    /** Hard cap per conversion (prevents one action wiping a big network). */
    maxTotal: 3,
    energyPerRobot: 8,
    range: 62,
    cooldownSec: 2,
  },

  crash: {
    /** Attacker needs at least this many more followers to crash a core. */
    sizeAdvantage: 3,
    timeSec: 1.1,
    respawnSec: 3,
    spawnShieldSec: 3,
    scatterStunSec: 1.0,
    scatterSpeed: 260,
  },

  energy: {
    max: 100,
    start: 60,
    regenPerSec: 5,
    padRegenPerSec: 22,
  },

  abilities: {
    shield: {
      cost: 35,
      durationSec: 2.5,
      cooldownSec: 9,
      shieldBotBonusSec: 0.2,
      shieldBotBonusMaxSec: 1.0,
    },
    overclock: {
      cost: 20,
      durationSec: 2.0,
      cooldownSec: 6,
      speedMult: 1.55,
      connectMult: 2,
    },
  },

  neutrals: {
    initial: 58,
    target: 62,
    frenzyTarget: 88,
    spawnPerSec: 2.5,
    frenzySpawnPerSec: 5,
    /** Hard cap of robot entities in a match (perf + balance). */
    maxRobots: 320,
    /** Regular spawns stop this many robots below the cap (reserved for arena events). */
    eventReserve: 24,
    stunSec: 1.2,
    /** Kind distribution for regular spawns (weights). */
    kindWeights: { bot01: 80, speed: 8, shield: 6, magnet: 6 },
  },

  kinds: {
    speed: { coreSpeedBonusPerBot: 0.025, coreSpeedBonusMax: 0.15 },
    shield: { infectTimeMult: 2.2 },
    magnet: { connectRadiusBonus: 8 },
  },

  events: {
    firstAtSec: 25,
    minGapSec: 28,
    maxGapSec: 38,
    warningSec: 3,
    migration: { count: 14, durationSec: 4 },
    surge: { regenMult: 2.5, durationSec: 8 },
    rareDrop: { count: 4, durationSec: 4 },
  },

  ai: {
    thinkIntervalSec: 0.25,
    dangerRadius: 230,
    huntRadius: 320,
    preyRadius: 280,
  },
} as const;

export type GameConfig = typeof CONFIG;

export const DT = 1 / CONFIG.tickRate;

export function secToTicks(sec: number): number {
  return Math.round(sec * CONFIG.tickRate);
}
