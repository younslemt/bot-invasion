# Équilibrage v0.4.4 — niveau RECRUE (premier niveau) — résultats de SIMULATION

Généré par `npx tsx scripts/balance.mts` le 2026-12-04 16:16 UTC — 8 graines × 4 difficultés × 3 niveaux de joueur simulé = 24 matchs complets de 3 minutes (5 commandants), 62 s de calcul.

**Ce ne sont pas des retours de joueurs humains.** Le « joueur » est l'IA du jeu bridée comme un humain sur téléphone (`SKILL_PROFILES` : réactions lentes, visée imprécise sans anticipation, peu de piratages, hésitations). Les chiffres servent à comparer les niveaux entre eux, pas à prédire le ressenti réel.

| Difficulté | Joueur simulé | Victoires | Top 2 | Rang moyen | 1re mort (s) | Armée à 30 s | Armée à 60 s | ≥ 5 robots à 60 s | Armée finale | Recrutés | Volés | Volé ≥ 1 | Robots piratés par l'IA | Robots détruits par l'IA | Part des destructions IA visant le joueur | Morts | Dégâts reçus | Dégâts 0–30 s | Énergie dépensée | Palier max | Fin de match |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RECRUIT | novice | 88 % | 100 % | 1.13 | 180 | 24.0 | 39.5 | 100 % | 122.3 | 134.0 | 9.8 | 100 % | 1.3 | 33.1 | 22 % | 0.00 | 182 | 7 | 195 | 6.6 | 100 % |
| RECRUIT | average | 100 % | 100 % | 1.00 | 180 | 27.0 | 42.0 | 100 % | 140.0 | 136.8 | 19.1 | 100 % | 2.0 | 23.1 | 17 % | 0.00 | 159 | 0 | 369 | 7.0 | 100 % |
| RECRUIT | skilled | 100 % | 100 % | 1.00 | 180 | 25.0 | 39.4 | 100 % | 142.5 | 138.9 | 25.9 | 100 % | 1.3 | 29.4 | 26 % | 0.00 | 140 | 5 | 484 | 7.0 | 100 % |

Colonnes : « 1re mort » = seconde de jeu où le commandant du joueur tombe pour la première fois (180 = jamais) ; « Dégâts 0–30 s » = points de vie perdus pendant les 30 premières secondes (fenêtre de protection en RECRUE) ; « Palier max » = 0 SCOUT … 7 OMEGA ; « Part des destructions IA visant le joueur » : avec 4 IA et 1 joueur, une IA qui ne vise personne en particulier donne environ 25 % (chaque IA a 4 adversaires).
