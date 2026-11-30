/**
 * Baseline for comparison: the v0.4.1 opponents (one fixed behaviour for everyone:
 * 0.3 s decisions, 0.25 s reaction, ±0.08 rad aim, perfect target leading, no early
 * protection, no mistakes, no starter robots), reproduced as an AI profile and played
 * by the same simulated humans. Simulation only.
 *   npx tsx scripts/balance-legacy.mts [--seeds=10]
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTY_PROFILES, SKILLS } from '../src/ai/difficulty.ts';
import { AI_ROSTER } from '../src/shared/roster.ts';
import { World } from '../src/sim/world.ts';

Object.assign(DIFFICULTY_PROFILES.commander, { thinkMult: 1, reactionSec: 0.25, aimErrorRad: 0.08, leadFactor: 1, fightMult: 1, hackMult: 1, fightRatioAdd: 0, perceptionMult: 1, mistakeChance: 0, graceSec: 0, humanFocus: 1, shieldReaction: 1, leaderPressure: 0, starterNeutrals: 0 });
const n = Number((process.argv.find((a) => a.startsWith('--seeds=')) ?? '--seeds=10').split('=')[1]);
const seeds = Array.from({ length: n }, (_, i) => 1009 + i * 7919);
const rows: string[] = [];
const out: Record<string, unknown> = {};
for (const skill of SKILLS) {
  let wins = 0, rank = 0, deaths = 0, army60 = 0, dmg30 = 0;
  for (const seed of seeds) {
    const w = new World({ seed, difficulty: 'commander', players: [{ name: 'YOU', isAI: true, personality: 'opportunist', simSkill: skill }, ...AI_ROSTER.slice(0, 4).map((r) => ({ name: r.name, isAI: true, personality: r.personality }))] });
    let hp = w.core(w.players[0]!).hp;
    while (w.phase !== 'ended') {
      w.step();
      const c = w.core(w.players[0]!);
      if (w.players[0]!.alive && c.hp < hp && w.playSec <= 30) dmg30 += hp - c.hp;
      hp = c.hp;
      if (w.tick - 90 === 60 * 30) army60 += w.players[0]!.followerCount;
    }
    const r = w.getRanking().find((x) => x.playerId === 0)!;
    wins += r.rank === 1 ? 1 : 0;
    rank += r.rank;
    deaths += w.players[0]!.stats.deaths;
  }
  const m = { winRate: wins / n, avgRank: rank / n, deaths: deaths / n, army60: army60 / n, dmg30: dmg30 / n };
  out[skill] = m;
  rows.push(`| v0.4.1 (avant) | ${skill} | ${Math.round(m.winRate * 100)} % | ${m.avgRank.toFixed(2)} | ${m.deaths.toFixed(2)} | ${m.army60.toFixed(1)} | ${m.dmg30.toFixed(0)} |`);
  console.log(rows.at(-1));
}
writeFileSync('docs/balance-sim-legacy.json', JSON.stringify({ date: new Date().toISOString(), seeds, out }, null, 2));
writeFileSync('docs/balance-sim-legacy.md', `# Référence v0.4.1 (simulation)\n\n| Version | Joueur simulé | Victoires | Rang moyen | Morts | Armée à 60 s | Dégâts 0–30 s |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
