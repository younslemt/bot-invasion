import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_OBJECTIVES, dailyChallenge, dailyScore, dailySeed, isDailyDate, todayUtc } from '../src/shared/daily.ts';
import { aiMatch } from './helpers.ts';

test('daily challenge: same seed and objective for everyone on a given day, rotating objectives', () => {
  assert.equal(dailySeed('2026-11-30'), dailySeed('2026-11-30'));
  assert.notEqual(dailySeed('2026-11-30'), dailySeed('2026-12-01'));
  const week = Array.from({ length: 7 }, (_, i) => dailyChallenge(todayUtc(Date.UTC(2026, 10, 30 + i))).objective);
  assert.equal(new Set(week).size, DAILY_OBJECTIVES.length, 'every objective appears once a week');
  assert.ok(isDailyDate('2026-11-30') && !isDailyDate('2026-13-45') && !isDailyDate('<x>') && !isDailyDate(null));
  const s = dailySeed('2026-11-30');
  assert.ok(Number.isInteger(s) && s > 0 && s < 2 ** 31);
});

test('daily challenge: score is deterministic and rewards the objective and placement', () => {
  const d = dailyChallenge('2026-11-30');
  const run = (): number => {
    const w = aiMatch(d.seed, 60);
    while (w.phase !== 'ended') w.step();
    const r = w.getRanking().find((x) => x.playerId === 0)!;
    return dailyScore(d.objective, w.players[0]!.stats, r.robots, r.rank);
  };
  assert.equal(run(), run());
  const base = { recruited: 0, stolen: 0, destroyed: 0, lost: 0, kills: 0, deaths: 0, buildingsCaptured: 0, eventsWon: 0, highestTier: 0, peak: 0, bestChain: 0, defenses: 0, damageDealt: 0, pickups: 0, megaPulses: 0 };
  assert.ok(dailyScore('stolen', { ...base, stolen: 10 }, 20, 3) > dailyScore('stolen', { ...base, stolen: 5 }, 20, 3));
  assert.ok(dailyScore('army', base, 40, 1) > dailyScore('army', base, 40, 4));
});
