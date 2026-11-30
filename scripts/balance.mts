/**
 * Automated balancing: a simulated human (the same AI constrained like a
 * person on a phone — see SKILL_PROFILES) plays full 3-minute solo matches
 * against 4 AI commanders, for every difficulty × skill level × seed.
 * These are SIMULATIONS, not human playtests.
 *
 *   npx tsx scripts/balance.mts [--seeds=8] [--out=docs/BALANCING_v0.4.2.md]
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, SKILLS, type SkillLevel } from '../src/ai/difficulty.ts';
import { AI_ROSTER } from '../src/shared/roster.ts';
import { CONFIG } from '../src/shared/config.ts';
import type { Difficulty } from '../src/shared/types.ts';
import { World } from '../src/sim/world.ts';

const arg = (k: string, d: string): string => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1]!;
const SEEDS = Array.from({ length: Number(arg('seeds', '8')) }, (_, i) => 1009 + i * 7919);
const OUT = arg('out', 'docs/BALANCING_v0.4.2.md');
const T = CONFIG.tickRate;

interface Run {
  firstDeathSec: number;
  army30: number;
  army60: number;
  armyEnd: number;
  recruited: number;
  stolen: number;
  hackedFromMe: number;
  robotsLostToAI: number;
  aiKillsTotal: number;
  deaths: number;
  hpDamage: number;
  damageFirst30: number;
  energySpent: number;
  tier: number;
  rank: number;
  completed: boolean;
}

function play(diff: Difficulty, skill: SkillLevel, seed: number): Run {
  const players = [
    { name: 'YOU', isAI: true, personality: 'opportunist' as const, simSkill: skill },
    ...AI_ROSTER.slice(0, 4).map((r) => ({ name: r.name, isAI: true, personality: r.personality })),
  ];
  const w = new World({ seed, players, difficulty: diff });
  const me = w.players[0]!;
  const r: Run = { firstDeathSec: CONFIG.match.durationSec, army30: 0, army60: 0, armyEnd: 0, recruited: 0, stolen: 0, hackedFromMe: 0, robotsLostToAI: 0, aiKillsTotal: 0, deaths: 0, hpDamage: 0, damageFirst30: 0, energySpent: 0, tier: 0, rank: 5, completed: false };
  let hp = w.core(me).hp;
  let en = me.energy;
  let guard = 0;
  while (w.phase !== 'ended' && guard++ < 60 * T * 10) {
    w.step();
    const s = w.playSec;
    for (const e of w.events) {
      if (e.t === 'commanderDown' && e.victim === 0 && r.firstDeathSec === CONFIG.match.durationSec) r.firstDeathSec = s;
      if (e.t === 'destroyed' && e.owner === 0 && e.by > 0) r.robotsLostToAI++;
      if (e.t === 'destroyed' && e.by > 0 && e.owner !== e.by && e.owner >= 0) r.aiKillsTotal++;
      if (e.t === 'hackSuccess' && e.from === 0) r.hackedFromMe += e.chain + 1;
    }
    const c = w.core(me);
    if (me.alive && c.hp < hp) {
      r.hpDamage += hp - c.hp;
      if (s <= 30) r.damageFirst30 += hp - c.hp;
    }
    hp = me.alive ? c.hp : w.core(me).hp;
    if (me.energy < en) r.energySpent += en - me.energy;
    en = me.energy;
    const pt = w.tick - Math.round(CONFIG.match.countdownSec * T);
    if (pt === 30 * T) r.army30 = me.followerCount;
    if (pt === 60 * T) r.army60 = me.followerCount;
  }
  const rk = w.getRanking().find((x) => x.playerId === 0)!;
  Object.assign(r, { armyEnd: rk.robots, recruited: me.stats.recruited, stolen: me.stats.stolen, deaths: me.stats.deaths, tier: me.stats.highestTier, rank: rk.rank, completed: w.phase === 'ended' });
  return r;
}

const mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const rows: { diff: Difficulty; skill: SkillLevel; n: number; m: Record<string, number> }[] = [];
const t0 = Date.now();
const ONLY = arg('diffs', DIFFICULTIES.join(',')).split(',') as Difficulty[];
for (const diff of DIFFICULTIES.filter((d) => ONLY.includes(d))) {
  for (const skill of SKILLS) {
    const runs = SEEDS.map((s) => play(diff, skill, s));
    const m = {
      winRate: mean(runs.map((x) => (x.rank === 1 ? 1 : 0))),
      top2: mean(runs.map((x) => (x.rank <= 2 ? 1 : 0))),
      avgRank: mean(runs.map((x) => x.rank)),
      firstDeathSec: mean(runs.map((x) => x.firstDeathSec)),
      army30: mean(runs.map((x) => x.army30)),
      army60: mean(runs.map((x) => x.army60)),
      army60ge5: mean(runs.map((x) => (x.army60 >= 5 ? 1 : 0))),
      armyEnd: mean(runs.map((x) => x.armyEnd)),
      recruited: mean(runs.map((x) => x.recruited)),
      stolen: mean(runs.map((x) => x.stolen)),
      stolenAny: mean(runs.map((x) => (x.stolen >= 1 ? 1 : 0))),
      hackedFromMe: mean(runs.map((x) => x.hackedFromMe)),
      robotsLostToAI: mean(runs.map((x) => x.robotsLostToAI)),
      aiFocusOnYou: runs.reduce((a, x) => a + x.robotsLostToAI, 0) / Math.max(1, runs.reduce((a, x) => a + x.aiKillsTotal, 0)),
      deaths: mean(runs.map((x) => x.deaths)),
      hpDamage: mean(runs.map((x) => x.hpDamage)),
      damageFirst30: mean(runs.map((x) => x.damageFirst30)),
      energySpent: mean(runs.map((x) => x.energySpent)),
      tier: mean(runs.map((x) => x.tier)),
      completed: mean(runs.map((x) => (x.completed ? 1 : 0))),
    };
    rows.push({ diff, skill, n: runs.length, m });
    console.log(`${diff.padEnd(9)} ${skill.padEnd(7)} win ${(m.winRate * 100).toFixed(0)}% rank ${m.avgRank.toFixed(2)} army60 ${m.army60.toFixed(1)} stolen ${m.stolen.toFixed(1)} deaths ${m.deaths.toFixed(2)} dmg30 ${m.damageFirst30.toFixed(0)}`);
  }
}
const f = (v: number, d = 1): string => v.toFixed(d);
const pc = (v: number): string => `${Math.round(v * 100)} %`;
const md = `# Équilibrage v0.4.2 — résultats de SIMULATION

Généré par \`npx tsx scripts/balance.mts\` le ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC — ${SEEDS.length} graines × 4 difficultés × 3 niveaux de joueur simulé = ${rows.length * SEEDS.length} matchs complets de 3 minutes (5 commandants), ${((Date.now() - t0) / 1000).toFixed(0)} s de calcul.

**Ce ne sont pas des retours de joueurs humains.** Le « joueur » est l'IA du jeu bridée comme un humain sur téléphone (\`SKILL_PROFILES\` : réactions lentes, visée imprécise sans anticipation, peu de piratages, hésitations). Les chiffres servent à comparer les niveaux entre eux, pas à prédire le ressenti réel.

| Difficulté | Joueur simulé | Victoires | Top 2 | Rang moyen | 1re mort (s) | Armée à 30 s | Armée à 60 s | ≥ 5 robots à 60 s | Armée finale | Recrutés | Volés | Volé ≥ 1 | Robots piratés par l'IA | Robots détruits par l'IA | Part des destructions IA visant le joueur | Morts | Dégâts reçus | Dégâts 0–30 s | Énergie dépensée | Palier max | Fin de match |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.map(({ diff, skill, m }) => `| ${diff.toUpperCase()} | ${skill} | ${pc(m.winRate)} | ${pc(m.top2)} | ${f(m.avgRank, 2)} | ${f(m.firstDeathSec, 0)} | ${f(m.army30)} | ${f(m.army60)} | ${pc(m.army60ge5)} | ${f(m.armyEnd)} | ${f(m.recruited)} | ${f(m.stolen)} | ${pc(m.stolenAny)} | ${f(m.hackedFromMe)} | ${f(m.robotsLostToAI)} | ${pc(m.aiFocusOnYou)} | ${f(m.deaths, 2)} | ${f(m.hpDamage, 0)} | ${f(m.damageFirst30, 0)} | ${f(m.energySpent, 0)} | ${f(m.tier)} | ${pc(m.completed)} |`).join('\n')}

Colonnes : « 1re mort » = seconde de jeu où le commandant du joueur tombe pour la première fois (180 = jamais) ; « Dégâts 0–30 s » = points de vie perdus pendant les 30 premières secondes (fenêtre de protection en RECRUE) ; « Palier max » = 0 SCOUT … 7 OMEGA ; « Part des destructions IA visant le joueur » : avec 4 IA et 1 joueur, une IA qui ne vise personne en particulier donne environ 25 % (chaque IA a 4 adversaires).
`;
writeFileSync(OUT, md);
writeFileSync(OUT.replace(/\.md$/, '.json'), JSON.stringify({ date: new Date().toISOString(), seeds: SEEDS, rows }, null, 2));
console.log(`report → ${OUT}`);
