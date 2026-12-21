import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNLOCKS, armyColor, megaColor, rankTitle, unlocked, unlocksBetween } from '../src/client/unlocks.ts';
import { levelFromXp, type Profile } from '../src/client/storage.ts';
import { PLAYER_COLORS } from '../src/client/render/palette.ts';

const prof = (xp: number, extra: Partial<Profile> = {}): Profile => ({ name: 'T', xp, matches: 0, wins: 0, bestNetwork: 0, totalCaptured: 0, totalStolen: 0, ...extra });
const xpFor = (level: number): number => {
  let xp = 0;
  while (levelFromXp(xp).level < level) xp += 10;
  return xp;
};

test('unlocks: cosmetic rewards spread over levels 1 to 50, one default of each kind at level 1', () => {
  for (const k of ['army', 'mega', 'title'] as const) assert.equal(UNLOCKS.filter((u) => u.kind === k && u.level === 1).length, 1);
  assert.ok(UNLOCKS.every((u) => u.level >= 1 && u.level <= 50));
  assert.equal(new Set(UNLOCKS.map((u) => `${u.kind}:${u.id}`)).size, UNLOCKS.length, 'unique ids');
});

test('unlocks: army colours never reuse an AI opponent colour (slots 1-4)', () => {
  const ai = PLAYER_COLORS.slice(1, 5).map((c) => c.toUpperCase());
  for (const u of UNLOCKS.filter((x) => x.kind === 'army')) assert.ok(!ai.includes(u.value.toUpperCase()), u.id);
});

test('unlocks: locked choices fall back to the default; chosen ones apply once reached', () => {
  const p = prof(0, { armyColor: 'crimson', megaColor: 'nova' });
  assert.equal(armyColor(p), '#35E8FF', 'crimson is locked at level 1');
  assert.equal(megaColor(p), '#FFC93C');
  const q = prof(xpFor(10), { armyColor: 'crimson', megaColor: 'nova' });
  assert.equal(armyColor(q), '#FF3B5C');
  assert.equal(megaColor(q), '#FF4FD8');
  assert.equal(rankTitle(q, 'en'), 'Lieutenant');
  assert.equal(rankTitle(prof(0), 'fr'), 'Recrue');
  assert.ok(unlocked(q, 'army').length >= 4);
});

test('unlocks: level-up reports exactly the rewards in between', () => {
  assert.deepEqual(unlocksBetween(1, 2).map((u) => u.id), ['chrome']);
  assert.deepEqual(unlocksBetween(4, 4), []);
  assert.equal(unlocksBetween(1, 50).length, UNLOCKS.length - 3);
});
