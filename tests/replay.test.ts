import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/shared/rng.ts';
import { World } from '../src/sim/world.ts';
import { quantiseInput, ReplayRecorder, runReplay, type ReplaySetup } from '../src/sim/replay.ts';
import { CLIP_SECONDS, detectHighlights } from '../src/sim/highlights.ts';
import { CONFIG } from '../src/shared/config.ts';

function playRecorded(seed: number, durationSec: number, toggleAt = -1) {
  const setup: ReplaySetup = {
    seed,
    durationSec,
    countdownSec: 1,
    players: [
      { name: 'H1', isAI: false, personality: 'opportunist' },
      { name: 'H2', isAI: false, personality: 'opportunist' },
      { name: 'A1', isAI: true, personality: 'aggressive' },
      { name: 'A2', isAI: true, personality: 'hacker' },
      { name: 'A3', isAI: true, personality: 'defender' },
    ],
  };
  const w = new World({ seed, players: setup.players, durationSec, countdownSec: 1 });
  const rec = new ReplayRecorder(setup, 5);
  const rng = new Rng(seed ^ 0xabc);
  let held = [0, 0];
  while (w.phase !== 'ended') {
    if (w.tick === toggleAt) {
      w.setAIControl(1, true);
      rec.toggle(w.tick, 1, true);
    }
    if (w.tick === toggleAt + 200) {
      w.setAIControl(1, false);
      rec.toggle(w.tick, 1, false);
    }
    for (const id of [0, 1]) {
      if (w.players[id]!.isAI) continue;
      if (w.tick % 20 === 0) held[id] = rng.int(0, 31);
      const a = rng.range(-Math.PI, Math.PI);
      w.setInput(id, quantiseInput({ mx: Math.cos(a) * rng.range(0, 1.2), my: Math.sin(a), ax: rng.range(-1, 1), ay: rng.range(-1, 1), fire: (held[id]! & 1) === 1, hack: (held[id]! & 2) === 2, shield: (held[id]! & 4) === 4, dash: (held[id]! & 8) === 8, mega: (held[id]! & 16) === 16 }));
    }
    rec.record(w);
    w.step();
  }
  return { replay: rec.finish(w), world: w };
}

test('replay: re-simulation reproduces the exact match (hash), including AI substitution', () => {
  for (const [seed, toggle] of [
    [11, -1],
    [12, 900],
  ] as const) {
    const { replay, world } = playRecorded(seed, 60, toggle);
    const again = runReplay(JSON.parse(JSON.stringify(replay)));
    assert.equal(again.hash(), world.hash());
    assert.equal(again.hash(), replay.hash);
    const size = JSON.stringify(replay).length;
    assert.ok(size < 400_000, `replay size ${size}`);
  }
});

test('highlights: best non-overlapping 12-second windows within the match', () => {
  const { replay } = playRecorded(21, 90);
  const hs = detectHighlights(replay, 0, 3);
  assert.ok(hs.length >= 1);
  const len = CLIP_SECONDS * CONFIG.tickRate;
  for (const h of hs) {
    assert.ok(h.endTick - h.startTick <= len && h.endTick - h.startTick >= len * 0.8, 'clip length 10–12 s');
    assert.ok(h.startTick >= 0 && h.endTick <= replay.endTick);
  }
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) assert.ok(hs[i]!.endTick <= hs[j]!.startTick || hs[j]!.endTick <= hs[i]!.startTick);
  assert.ok(hs[0]!.score >= hs.at(-1)!.score);
});
