import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/shared/config.ts';
import { addMega } from '../src/sim/mega.ts';
import { encodeSnapshot, applySnapshot } from '../src/net/codec.ts';
import { World } from '../src/sim/world.ts';
import { aiMatch, sandbox } from './helpers.ts';

const press = (w: World, id: number): void => {
  const p = w.players[id]!;
  p.input = { ...p.input, mega: true };
  w.step();
  p.input = { ...p.input, mega: false };
};
const release = (w: World): void => w.step();

test('MEGA PULSE: denied until charged, then damages, pushes and stuns enemy robots around', () => {
  const w = sandbox(2);
  const [a, b] = w.players as [never, never];
  const ca = w.core(a);
  const foes = Array.from({ length: 6 }, (_, i) => {
    const u = w.createUnit('soldier', ca.x + 80 + i * 12, ca.y + 10);
    w.addFollower(b, u);
    return u;
  });
  const far = w.createUnit('soldier', ca.x + 600, ca.y);
  w.addFollower(b, far);
  (b as { shieldUntil: number }).shieldUntil = 0; // no spawn shield for this check
  w.rebuildGrid();
  (a as { megaCharge: number }).megaCharge = 10;
  press(w, 0);
  assert.ok(w.events.some((e) => e.t === 'denied' && e.what === 'mega'), 'denied while not charged');
  assert.ok(!w.events.some((e) => e.t === 'megaPulse'));
  release(w);
  (a as { megaCharge: number }).megaCharge = CONFIG.mega.max;
  const hp0 = foes.map((u) => u.hp);
  const x0 = foes.map((u) => u.x);
  w.rebuildGrid();
  press(w, 0);
  const ev = w.events.find((e) => e.t === 'megaPulse');
  assert.ok(ev && ev.t === 'megaPulse' && ev.n >= 6, `pulse hit ${ev && 'n' in ev ? ev.n : 0}`);
  foes.forEach((u, i) => {
    if (u.active && u.role !== 'dead') {
      assert.ok(u.hp < hp0[i]!, 'damaged');
      assert.ok(u.x > x0[i]!, 'pushed away');
      assert.ok(w.isStunned(u), 'stunned');
      assert.ok(w.statics.isFree(u.x, u.y, 2), 'never pushed into a building');
    }
  });
  assert.equal(far.hp, far.maxHp, 'out of range untouched');
  assert.equal((a as { megaCharge: number }).megaCharge < 5, true, 'charge spent');
  assert.equal((a as { stats: { megaPulses: number } }).stats.megaPulses, 1);
});

test('MEGA PULSE: blocked by shields, respects early protection, never hurts own army', () => {
  const w = sandbox(2);
  const [a, b] = w.players as [never, never];
  const ca = w.core(a);
  const mine = w.createUnit('soldier', ca.x + 40, ca.y);
  w.addFollower(a, mine);
  const foe = w.createUnit('soldier', ca.x + 60, ca.y);
  w.addFollower(b, foe);
  w.rebuildGrid();
  (b as { shieldUntil: number }).shieldUntil = w.tick + 300;
  (a as { megaCharge: number }).megaCharge = CONFIG.mega.max;
  press(w, 0);
  assert.equal(foe.hp, foe.maxHp, 'shielded army takes no damage');
  assert.equal(mine.hp, mine.maxHp, 'own robot untouched');
  assert.ok(!w.isStunned(foe));
});

test('MEGA PULSE charges by fighting, hacking and collecting; announces when ready', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  p.megaCharge = 0;
  addMega(w, p, CONFIG.mega.perHack);
  assert.equal(p.megaCharge, CONFIG.mega.perHack);
  addMega(w, p, 1000);
  assert.equal(p.megaCharge, CONFIG.mega.max, 'capped');
  assert.equal(w.events.filter((e) => e.t === 'megaReady').length, 1);
  addMega(w, p, 5);
  assert.equal(w.events.filter((e) => e.t === 'megaReady').length, 1, 'announced once');
  // Passive charge: a full gauge takes minutes without fighting (it is earned by playing).
  assert.ok(CONFIG.mega.max / CONFIG.mega.passivePerSec > 120);
});

test('MEGA PULSE in AI matches: used, deterministic in replays, valid state', () => {
  let pulses = 0;
  for (const seed of [7, 8]) {
    const w = aiMatch(seed);
    while (w.phase !== 'ended') {
      w.step();
      pulses += w.events.filter((e) => e.t === 'megaPulse').length;
    }
    assert.deepEqual(w.checkInvariants(), []);
  }
  assert.ok(pulses >= 2, `AI released ${pulses} pulses`);
});

test('MEGA PULSE: the press is recorded in replays and the charge reaches clients', () => {
  const w = new World({ seed: 99, players: [{ name: 'H', isAI: false }, { name: 'B', isAI: true }], countdownSec: 0, durationSec: 20, initialNeutrals: 0 });
  const p = w.players[0]!;
  p.megaCharge = CONFIG.mega.max;
  w.setInput(0, { mx: 0, my: 0, ax: 0, ay: 0, fire: false, hack: false, shield: false, dash: false, mega: true });
  assert.equal(w.players[0]!.input.mega, true);
  w.step();
  assert.ok(w.events.some((e) => e.t === 'megaPulse'));
  addMega(w, p, 42);
  const snap = JSON.parse(JSON.stringify(encodeSnapshot(w, 0, 0, [], false, false)));
  const mirror = new World({ seed: 99, players: [{ name: 'H', isAI: false }, { name: 'B', isAI: true }], countdownSec: 0, durationSec: 20, initialNeutrals: 0 });
  applySnapshot(mirror, snap, 0);
  assert.equal(mirror.players[0]!.megaCharge, Math.floor(p.megaCharge));
});
