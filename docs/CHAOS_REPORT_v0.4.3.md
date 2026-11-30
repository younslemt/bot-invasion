# BOT INVASION v0.4.3 — Chaos balancing & performance report

Generated 2026-11-30T16:36 UTC by `scripts/chaos-report.mts` — **simulations** (5 AI commanders, full 180 s matches), not human playtests.
4 difficulties × 6 seeds × (chaos ON / OFF) = 48 matches, 138.7 s wall time.

## Integrity
- Matches completed: **48/48**
- Invariant violations (ownership, duplicates, units inside buildings…), checked every 10 s: **0**

## Pacing (chaos ON)
| Metric | Target (brief) | Measured |
|---|---|---|
| First collectible | 15–25 s | median 21.4 s (min 15.3, max 23.8) |
| Gap between crates/EMP | 20–35 s | median 28.6 s (p10 21.6, p90 34.4) |
| Major arena events / match | one every 45–75 s | 3.5 (incl. the final objective) |
| Final objective (Golden Robot race) | last 30–45 s | announced in 24/24 matches, at 44.5 s left on average; captured in 24 |

## Per difficulty (averages per match)
| Difficulty | Pickups spawned | Collected | Not collected | Teleports | EMP blasts | Major events |
|---|---|---|---|---|---|---|
| RECRUIT | 10.0 | 2.3 | 7.7 | 1.5 | 1.2 | 3.7 |
| COMMANDER | 9.7 | 3.5 | 6.2 | 2.0 | 0.7 | 3.5 |
| TITAN | 9.5 | 5.2 | 4.3 | 1.5 | 0.7 | 3.3 |
| OMEGA | 9.3 | 5.7 | 3.7 | 2.2 | 0.5 | 3.7 |

## Crate rarity (spawned crates, n=110)
| Common | Rare | Epic | Legendary |
|---|---|---|---|
| 54.5 % | 27.3 % | 15.5 % | 2.7 % |
Target 50 / 30 / 15 / 5 %.

## Luck vs skill
- Matches where one player collected strictly the most pickups: 13; that player won **1** (8 %; chance level 20 %).
- Correlation pickups ↔ final army share (per player-match, n=120): **r = -0.08**.
- Pickups taken by the current leader: 12; by the two trailing players: 49 (of 100).
- Winner's army, chaos ON vs OFF (same seeds): 112.6 vs 111.8 robots.

## Performance (server simulation, this machine, single thread)
| | chaos OFF | chaos ON |
|---|---|---|
| ms / tick (mean) | 0.520 | 0.529 |
| ms / tick (p99) | 1.375 | 1.397 |
| ms / tick (max) | 10.55 | 11.00 |
Budget at 30 Hz: 33.3 ms per tick per room. Client rendering FPS is not measured here (see e2e debug overlay; no physical phone tested).
