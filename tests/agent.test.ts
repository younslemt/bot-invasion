import { test } from 'node:test';
import assert from 'node:assert/strict';
import { academyLevel, budgetUsed, coach, compilePrompt, compileSpec, decodeSpec, defaultSpec, encodeSpec, MISSIONS, OBJECTIVE_BUDGET, sanitizeSpec, type EvalResult } from '../src/ai/agent.ts';
import { evaluateSync } from '../src/ai/evaluate.ts';
import { defaultBrain } from '../src/ai/commander-ai.ts';
import { World } from '../src/sim/world.ts';

test('prompt compiler: FR/EN intents, priorities, negation, tools, role', () => {
  const fr = compilePrompt('Tu es un voleur. Vole surtout les robots ennemis, ne combats jamais. Sans bouclier. Reste prudent.', defaultSpec());
  assert.equal(fr.spec.role, 'thief');
  assert.equal(fr.spec.obj.steal, 3);
  assert.equal(fr.spec.obj.fight, 0);
  assert.equal(fr.spec.tools.shield, false);
  assert.equal(fr.spec.rules.retreatHp, 45);
  assert.ok(fr.intents >= 4 && fr.trace.every((l) => l.effect.length > 0));
  const en = compilePrompt('You are a hunter. Attack commanders first; remember dangers and push hard in the last minute.', defaultSpec());
  assert.equal(en.spec.role, 'hunter');
  assert.equal(en.spec.obj.fight, 3);
  assert.equal(en.spec.memory.recallSec, 6);
  assert.equal(en.spec.planning.finalPush, 2);
});

test('prompt compiler: teaches with warnings (vague, conflict, priority budget, tool conflict)', () => {
  assert.ok(compilePrompt('gagne stp', defaultSpec()).warnings.includes('vague'));
  assert.ok(compilePrompt('attaque tout le monde mais sois prudent', defaultSpec()).warnings.includes('conflict'));
  const all = compilePrompt('recrute, vole, attaque, capture les bâtiments, gagne les événements', defaultSpec());
  assert.ok(all.warnings.includes('tooMuch'));
  assert.ok(budgetUsed(all.spec) <= OBJECTIVE_BUDGET);
  assert.ok(compilePrompt('vole les robots. sans piratage', defaultSpec()).warnings.includes('toolConflict'));
});

test('spec: sanitising untrusted input and share codes', () => {
  const evil = sanitizeSpec({ name: '<img onerror=x>', role: 'admin', obj: { steal: 99, fight: -5 }, rules: { retreatHp: 1e9 }, tools: { hack: 'yes' } });
  assert.ok(!/[<>=]/.test(evil.name));
  assert.equal(evil.role, 'guardian');
  assert.ok(evil.obj.steal <= 3 && evil.obj.fight >= 0 && evil.rules.retreatHp <= 60 && evil.tools.hack === true);
  assert.ok(budgetUsed(evil) <= OBJECTIVE_BUDGET);
  const s = compilePrompt('Tu es un bâtisseur, capture surtout les bâtiments, pense long terme', defaultSpec('BOB')).spec;
  const code = encodeSpec(s);
  assert.ok(/^[A-Za-z0-9_-]+$/.test(code) && code.length < 200);
  const back = decodeSpec(code)!;
  assert.deepEqual({ ...back, prompt: '' }, { ...s, prompt: '' });
  assert.equal(decodeSpec('not a code!'), null);
  assert.equal(decodeSpec('AAAAAAAAAAAA'), null);
});

test('agent brain: defaults reproduce built-in AIs; custom brains change behaviour deterministically', () => {
  const run = (brain?: ReturnType<typeof defaultBrain>): string => {
    const w = new World({ seed: 77, players: [{ name: 'X', isAI: true, personality: 'hacker', brain }, ...['A', 'B', 'C', 'D'].map((n, i) => ({ name: n, isAI: true, personality: (['aggressive', 'expansionist', 'defender', 'opportunist'] as const)[i] }))], durationSec: 30, countdownSec: 1 });
    while (w.phase !== 'ended') w.step();
    return w.hash();
  };
  assert.equal(run(), run(defaultBrain('hacker')), 'default brain ≡ built-in personality');
  const custom = compileSpec(compilePrompt('Tu es un chasseur, attaque surtout les commandants, sois audacieux', defaultSpec()).spec);
  assert.notEqual(run(custom), run());
  assert.equal(run(custom), run(custom));
});

test('evaluation: deterministic benchmark vs reference bots, coach and missions', () => {
  const spec = compilePrompt('Tu es un voleur. Vole surtout les robots. Reste prudent.', defaultSpec('V1'));
  const [a] = evaluateSync([{ name: 'V1', brain: compileSpec(spec.spec) }], [101, 202], 45);
  const [b] = evaluateSync([{ name: 'V1', brain: compileSpec(spec.spec) }], [101, 202], 45);
  assert.deepEqual(a, b);
  assert.equal(a!.matches, 2);
  assert.ok(a!.avgRank >= 1 && a!.avgRank <= 5);
  const duel = evaluateSync(
    [
      { name: 'V1', brain: compileSpec(spec.spec) },
      { name: 'V2', brain: compileSpec(defaultSpec('V2')) },
    ],
    [101],
    30,
  );
  assert.equal(duel.length, 2);
  const tips = coach(compilePrompt('gagne', defaultSpec()).spec, a!, null, compilePrompt('gagne', defaultSpec()));
  assert.equal(tips[0]!.key, 'tipVague');
  const ctx = { spec: spec.spec, compile: spec, result: a!, prev: null, history: [a!.score] };
  assert.equal(MISSIONS.find((m) => m.id === 'm1')!.check(ctx), true);
  const better: EvalResult = { ...a!, score: a!.score + 10 };
  assert.equal(MISSIONS.find((m) => m.id === 'm9')!.check({ ...ctx, result: better, prev: a! }), true);
  assert.equal(academyLevel(0).name, 'AI Beginner');
  assert.equal(academyLevel(260).name, 'AI Strategist');
  assert.equal(academyLevel(9999).name, 'AI Master');
  const total = MISSIONS.reduce((s, m) => s + m.xp, 0);
  assert.ok(total >= 700, 'all missions reach AI Master');
});
