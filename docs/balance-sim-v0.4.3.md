# Équilibrage v0.4.2 — résultats de SIMULATION

Généré par `npx tsx scripts/balance.mts` le 2026-11-30 16:33 UTC — 4 graines × 4 difficultés × 3 niveaux de joueur simulé = 48 matchs complets de 3 minutes (5 commandants), 143 s de calcul.

**Ce ne sont pas des retours de joueurs humains.** Le « joueur » est l'IA du jeu bridée comme un humain sur téléphone (`SKILL_PROFILES` : réactions lentes, visée imprécise sans anticipation, peu de piratages, hésitations). Les chiffres servent à comparer les niveaux entre eux, pas à prédire le ressenti réel.

| Difficulté | Joueur simulé | Victoires | Top 2 | Rang moyen | 1re mort (s) | Armée à 30 s | Armée à 60 s | ≥ 5 robots à 60 s | Armée finale | Recrutés | Volés | Volé ≥ 1 | Robots piratés par l'IA | Robots détruits par l'IA | Part des destructions IA visant le joueur | Morts | Dégâts reçus | Dégâts 0–30 s | Énergie dépensée | Palier max | Fin de match |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RECRUIT | novice | 50 % | 50 % | 2.75 | 122 | 24.8 | 30.0 | 100 % | 70.5 | 136.3 | 4.5 | 100 % | 6.3 | 67.8 | 29 % | 1.00 | 497 | 0 | 226 | 5.0 | 100 % |
| RECRUIT | average | 50 % | 50 % | 2.00 | 135 | 26.0 | 31.0 | 100 % | 73.3 | 117.0 | 11.3 | 100 % | 4.0 | 55.3 | 26 % | 0.50 | 301 | 0 | 296 | 5.8 | 100 % |
| RECRUIT | skilled | 100 % | 100 % | 1.00 | 180 | 25.0 | 41.5 | 100 % | 122.3 | 134.0 | 18.0 | 100 % | 2.3 | 43.8 | 23 % | 0.00 | 249 | 3 | 379 | 6.8 | 100 % |
| COMMANDER | novice | 25 % | 25 % | 3.00 | 61 | 16.8 | 12.8 | 100 % | 34.0 | 119.8 | 2.8 | 100 % | 11.0 | 77.3 | 24 % | 3.00 | 767 | 19 | 213 | 4.0 | 100 % |
| COMMANDER | average | 25 % | 50 % | 3.00 | 105 | 17.0 | 8.0 | 100 % | 54.5 | 116.0 | 11.0 | 100 % | 8.8 | 58.0 | 22 % | 1.25 | 523 | 80 | 379 | 5.3 | 100 % |
| COMMANDER | skilled | 0 % | 25 % | 3.50 | 115 | 12.3 | 21.0 | 100 % | 30.8 | 116.3 | 13.5 | 100 % | 11.5 | 92.0 | 30 % | 1.50 | 813 | 127 | 626 | 4.8 | 100 % |
| TITAN | novice | 0 % | 0 % | 3.75 | 36 | 12.8 | 14.3 | 75 % | 14.8 | 111.5 | 4.0 | 100 % | 15.0 | 77.3 | 26 % | 3.00 | 843 | 138 | 230 | 3.8 | 100 % |
| TITAN | average | 0 % | 75 % | 2.75 | 53 | 10.3 | 19.3 | 100 % | 48.0 | 109.5 | 10.3 | 100 % | 11.0 | 63.5 | 23 % | 1.50 | 586 | 77 | 463 | 4.5 | 100 % |
| TITAN | skilled | 25 % | 50 % | 2.50 | 37 | 6.0 | 20.0 | 100 % | 49.5 | 119.3 | 9.5 | 100 % | 12.3 | 59.8 | 21 % | 3.50 | 734 | 110 | 514 | 4.5 | 100 % |
| OMEGA | novice | 0 % | 0 % | 4.25 | 58 | 9.3 | 22.0 | 100 % | 17.0 | 149.0 | 3.5 | 75 % | 16.5 | 109.0 | 38 % | 3.00 | 703 | 122 | 203 | 5.5 | 100 % |
| OMEGA | average | 0 % | 0 % | 4.00 | 65 | 15.8 | 16.5 | 100 % | 12.8 | 112.0 | 7.8 | 100 % | 17.3 | 80.8 | 27 % | 3.25 | 753 | 58 | 371 | 4.0 | 100 % |
| OMEGA | skilled | 25 % | 50 % | 2.50 | 42 | 12.0 | 23.5 | 100 % | 45.8 | 120.5 | 11.0 | 100 % | 7.8 | 86.5 | 27 % | 2.25 | 692 | 131 | 498 | 5.0 | 100 % |

Colonnes : « 1re mort » = seconde de jeu où le commandant du joueur tombe pour la première fois (180 = jamais) ; « Dégâts 0–30 s » = points de vie perdus pendant les 30 premières secondes (fenêtre de protection en RECRUE) ; « Palier max » = 0 SCOUT … 7 OMEGA ; « Part des destructions IA visant le joueur » : avec 4 IA et 1 joueur, une IA qui ne vise personne en particulier donne environ 25 % (chaque IA a 4 adversaires).
