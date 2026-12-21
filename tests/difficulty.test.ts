import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIFFICULTIES, DIFFICULTY_PROFILES, nextDifficulty, PUBLIC_DIFFICULTY, SKILL_PROFILES, isDifficulty } from '../src/ai/difficulty.ts';
import { AI_ROSTER } from '../src/shared/roster.ts';
import { CONFIG } from '../src/shared/config.ts';
import type { Difficulty, Unit } from '../src/shared/types.ts';
import { World } from '../src/sim/world.ts';
import { assistedAngle } from '../src/sim/combat.ts';
import { quantiseInput, ReplayRecorder, runReplay } from '../src/sim/replay.ts';
import { advance, ONBOARD_STEPS } from '../src/client/onboarding.ts';
import { parseClientMsg } from '../src/server/server.ts';
import { sandbox } from './helpers.ts';

const soloPlayers = (human = true, skill?: 'novice' | 'average' | 'skilled') => [
  { name: 'YOU', isAI: !human || !!skill, personality: 'opportunist' as const, ...(skill ? { simSkill: skill } : {}) },
  ...AI_ROSTER.slice(0, 4).map((r) => ({ name: r.name, isAI: true, personality: r.personality })),
];

test('difficulty profiles: ordered from RECRUIT to OMEGA; only the first level softens AI damage/hacks against humans', () => {
  const keys = Object.keys(DIFFICULTY_PROFILES.recruit).sort();
  assert.deepEqual(keys, ['aimErrorRad', 'fightMult', 'fightRatioAdd', 'graceSec', 'hackMult', 'humanFocus', 'leadFactor', 'leaderPressure', 'mistakeChance', 'perceptionMult', 'pickupMult', 'reactionSec', 'shieldReaction', 'starterNeutrals', 'thinkMult', 'vsHumanDamageMult', 'vsHumanHackTimeMult']);
  for (const d of DIFFICULTIES.filter((x) => x !== 'recruit')) {
    assert.equal(DIFFICULTY_PROFILES[d].vsHumanDamageMult, 1, `${d}: same damage rules for everyone`);
    assert.equal(DIFFICULTY_PROFILES[d].vsHumanHackTimeMult, 1);
  }
  assert.ok(DIFFICULTY_PROFILES.recruit.vsHumanDamageMult < 1 && DIFFICULTY_PROFILES.recruit.vsHumanHackTimeMult > 1);
  for (let i = 1; i < DIFFICULTIES.length; i++) {
    const a = DIFFICULTY_PROFILES[DIFFICULTIES[i - 1]!];
    const b = DIFFICULTY_PROFILES[DIFFICULTIES[i]!];
    assert.ok(b.reactionSec < a.reactionSec && b.aimErrorRad < a.aimErrorRad && b.thinkMult < a.thinkMult, 'faster and more precise');
    assert.ok(b.fightMult > a.fightMult && b.hackMult > a.hackMult, 'more aggressive');
    assert.ok(b.graceSec <= a.graceSec && b.mistakeChance <= a.mistakeChance && b.leadFactor >= a.leadFactor);
  }
  for (const d of DIFFICULTIES) assert.ok(DIFFICULTY_PROFILES[d].humanFocus <= 1, 'AIs never hunt humans in particular');
  assert.equal(PUBLIC_DIFFICULTY, 'commander');
  assert.equal(nextDifficulty('recruit'), 'commander');
  assert.equal(nextDifficulty('omega'), null);
  assert.ok(isDifficulty('titan') && !isDifficulty('god'));
  assert.ok(SKILL_PROFILES.novice.aimErrorRad > SKILL_PROFILES.skilled.aimErrorRad);
});

test('RECRUIT: neutral robots are placed near the human at the start (robot availability)', () => {
  const near = (d: Difficulty): number => {
    const w = new World({ seed: 77, players: soloPlayers(), difficulty: d });
    const c = w.core(w.players[0]!);
    return w.units.filter((u) => u.role === 'neutral' && (u.x - c.x) ** 2 + (u.y - c.y) ** 2 < 330 * 330).length;
  };
  assert.ok(near('recruit') >= near('titan') + 8, `recruit ${near('recruit')} vs titan ${near('titan')}`);
});

test('RECRUIT: an idle human is not attacked during the first 30 s; attacking an AI lifts it for that AI', () => {
  const w = new World({ seed: 2024, players: soloPlayers(), difficulty: 'recruit' });
  const me = w.players[0]!;
  const hp0 = w.core(me).hp;
  let lost = 0;
  while (w.playSec < 28) {
    w.step();
    for (const e of w.events) if ((e.t === 'destroyed' && e.owner === 0) || (e.t === 'hackSuccess' && e.from === 0)) lost++;
  }
  assert.ok(w.core(me).hp >= hp0, 'no damage to the human commander (HP may rise with evolution)');
  assert.equal(me.lastDamageTick, -1000, 'never hit');
  assert.equal(lost, 0, 'no robot destroyed or stolen');
  const ai = w.players[1]!;
  assert.equal(w.graceProtects(ai, 0), true);
  ai.lastDamagedBy = 0;
  ai.lastDamageTick = w.tick;
  assert.equal(w.graceProtects(ai, 0), false, 'provoked → may retaliate');
  assert.equal(w.graceProtects(me, 1), false, 'humans are never restricted');
  const t = new World({ seed: 2024, players: soloPlayers(), difficulty: 'titan' });
  assert.equal(t.graceProtects(t.players[1]!, 0), false, 'no protection on TITAN');
});

test('difficulty changes outcomes in simulation: RECRUIT is easier than OMEGA for the same simulated player', () => {
  const run = (d: Difficulty, seed: number) => {
    const w = new World({ seed, players: soloPlayers(true, 'average'), difficulty: d, durationSec: 90 });
    let dmg = 0;
    let hp = w.core(w.players[0]!).hp;
    while (w.phase !== 'ended') {
      w.step();
      const c = w.core(w.players[0]!);
      if (w.players[0]!.alive && c.hp < hp) dmg += hp - c.hp;
      hp = c.hp;
    }
    return { dmg, deaths: w.players[0]!.stats.deaths, army: w.score(w.players[0]!) };
  };
  const seeds = [11, 23, 37, 41];
  const sum = (d: Difficulty) => seeds.map((s) => run(d, s)).reduce((a, r) => ({ dmg: a.dmg + r.dmg, deaths: a.deaths + r.deaths, army: a.army + r.army }), { dmg: 0, deaths: 0, army: 0 });
  const easy = sum('recruit');
  const hard = sum('omega');
  assert.ok(easy.dmg < hard.dmg, `damage taken ${easy.dmg.toFixed(0)} < ${hard.dmg.toFixed(0)}`);
  assert.ok(easy.deaths <= hard.deaths, `deaths ${easy.deaths} <= ${hard.deaths}`);
});

test('AIs do not focus the human: share of AI kills on the human seat stays near 1 in 4 (COMMANDER)', () => {
  let onHuman = 0;
  let total = 0;
  for (const seed of [5, 6, 7]) {
    const w = new World({ seed, players: soloPlayers(true, 'average'), difficulty: 'commander', durationSec: 120 });
    while (w.phase !== 'ended') {
      w.step();
      for (const e of w.events) {
        if (e.t !== 'destroyed' || e.by <= 0 || e.owner < 0 || e.owner === e.by) continue;
        total++;
        if (e.owner === 0) onHuman++;
      }
    }
  }
  assert.ok(total > 50, `enough AI kills (${total})`);
  assert.ok(onHuman / total < 0.45, `human share ${(onHuman / total).toFixed(2)}`);
});

test('soft aim assist: bends a shot toward an enemy inside the cone only; never used by AIs', () => {
  const w = sandbox(2);
  const p = w.players[0]!;
  const c = w.core(p);
  const enemy = w.core(w.players[1]!);
  enemy.x = c.x + 300;
  enemy.y = c.y + Math.tan(0.15) * 300;
  w.rebuildGrid();
  const a = assistedAngle(w, p, c, 0, 600);
  assert.ok(a > 0.05 && a < 0.15, `pulled part of the way (${a.toFixed(3)})`);
  enemy.y = c.y + Math.tan(0.6) * 300;
  w.rebuildGrid();
  assert.equal(assistedAngle(w, p, c, 0, 600), 0, 'outside the cone: unchanged');
  assert.ok(CONFIG.aimAssist.coneRad < 0.3 && CONFIG.aimAssist.strength < 1, 'soft, not an aimbot');
});

test('replays stay exact with difficulty and aim assist recorded', () => {
  const setup = { seed: 99, players: soloPlayers(), durationSec: 40, countdownSec: 1, difficulty: 'recruit' as Difficulty };
  const w = new World({ ...setup });
  const rec = new ReplayRecorder(setup, 5);
  let k = 0;
  while (w.phase !== 'ended') {
    k++;
    w.setInput(0, quantiseInput({ mx: Math.cos(k / 30), my: Math.sin(k / 45), ax: Math.cos(k / 20), ay: Math.sin(k / 20), fire: k % 7 < 4, hack: k % 90 === 0, shield: false, dash: false, assist: k % 200 < 120 }));
    rec.record(w);
    w.step();
  }
  const r = rec.finish(w);
  assert.equal(runReplay(JSON.parse(JSON.stringify(r))).hash(), w.hash());
});

test('onboarding: steps advance from real progress, several at once if already done', () => {
  const w = new World({ seed: 3, players: soloPlayers(), difficulty: 'recruit' });
  assert.equal(advance(0, w, 0, { movedPx: 0, shots: 0 }), 0);
  assert.equal(advance(0, w, 0, { movedPx: 200, shots: 0 }), 1);
  const me = w.players[0]!;
  const ns = w.units.filter((u: Unit) => u.role === 'neutral').slice(0, 5);
  for (const u of ns) w.addFollower(me, u);
  assert.equal(advance(1, w, 0, { movedPx: 200, shots: 0 }), 3, 'recruit + army done together');
  assert.equal(advance(3, w, 0, { movedPx: 200, shots: 5 }), 4);
  assert.equal(ONBOARD_STEPS.length, 7);
});

test('fairness: public rooms are COMMANDER; private rooms accept only valid difficulties; assist bit allowed', () => {
  assert.deepEqual(parseClientMsg('{"t":"create","cap":4,"difficulty":"omega"}'), { t: 'create', cap: 4, difficulty: 'omega' });
  assert.equal(parseClientMsg('{"t":"create","difficulty":"god"}'), null);
  assert.deepEqual(parseClientMsg('{"t":"create"}'), { t: 'create' });
  assert.ok(parseClientMsg('{"t":"i","s":1,"mx":0,"my":0,"ax":1,"ay":0,"b":17}'));
  assert.equal(parseClientMsg('{"t":"i","s":1,"mx":0,"my":0,"ax":1,"ay":0,"b":63}') !== null, true);
  assert.equal(parseClientMsg('{"t":"i","s":1,"mx":0,"my":0,"ax":1,"ay":0,"b":128}'), null);
});

test('RECRUIT: AI shots hurt the human less and AI hacks on human robots take longer; COMMANDER unchanged', async () => {
  const { damageUnit } = await import('../src/sim/combat.ts');
  const { hackTimeSec } = await import('../src/sim/hacking.ts');
  const lost = (d: Difficulty): [number, number] => {
    const w = new World({ seed: 5, players: soloPlayers(), difficulty: d, countdownSec: 0 });
    const me = w.players[0]!;
    const ai = w.players[1]!;
    const c = w.core(me);
    const hp = c.hp;
    damageUnit(w, c, 20, ai.id);
    const r = w.createUnit('worker', c.x + 30, c.y);
    w.addFollower(me, r);
    w.rebuildGrid();
    return [hp - c.hp, hackTimeSec(w, ai, r)];
  };
  const [dr, hr] = lost('recruit');
  const [dc, hc] = lost('commander');
  assert.ok(dr < dc * 0.6, `damage ${dr} vs ${dc}`);
  assert.ok(hr > hc * 1.5, `hack time ${hr.toFixed(2)} vs ${hc.toFixed(2)}`);
});
