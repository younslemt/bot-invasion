# Équilibrage v0.4.2 — résultats de SIMULATION

Généré par `npx tsx scripts/balance.mts` le 2026-11-30 14:37 UTC — 10 graines × 4 difficultés × 3 niveaux de joueur simulé = 120 matchs complets de 3 minutes (5 commandants), 356 s de calcul.

**Ce ne sont pas des retours de joueurs humains.** Le « joueur » est l'IA du jeu bridée comme un humain sur téléphone (`SKILL_PROFILES` : réactions lentes, visée imprécise sans anticipation, peu de piratages, hésitations). Les chiffres servent à comparer les niveaux entre eux, pas à prédire le ressenti réel.

| Difficulté | Joueur simulé | Victoires | Top 2 | Rang moyen | 1re mort (s) | Armée à 30 s | Armée à 60 s | ≥ 5 robots à 60 s | Armée finale | Recrutés | Volés | Volé ≥ 1 | Robots piratés par l'IA | Robots détruits par l'IA | Part des destructions IA visant le joueur | Morts | Dégâts reçus | Dégâts 0–30 s | Énergie dépensée | Palier max | Fin de match |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RECRUIT | novice | 20 % | 40 % | 2.90 | 96 | 19.3 | 30.2 | 100 % | 51.0 | 123.1 | 5.3 | 90 % | 4.7 | 68.4 | 25 % | 1.60 | 555 | 40 | 206 | 4.5 | 100 % |
| RECRUIT | average | 20 % | 30 % | 3.20 | 129 | 22.2 | 32.7 | 90 % | 52.0 | 117.9 | 17.1 | 100 % | 6.6 | 79.5 | 36 % | 1.10 | 566 | 30 | 449 | 5.1 | 100 % |
| RECRUIT | skilled | 40 % | 80 % | 2.00 | 171 | 22.3 | 29.3 | 100 % | 71.7 | 113.8 | 30.6 | 100 % | 4.7 | 70.6 | 32 % | 0.30 | 471 | 30 | 639 | 5.7 | 100 % |
| COMMANDER | novice | 20 % | 30 % | 3.00 | 60 | 12.3 | 17.0 | 80 % | 36.6 | 120.9 | 3.1 | 80 % | 8.7 | 76.1 | 26 % | 2.70 | 732 | 84 | 225 | 4.2 | 100 % |
| COMMANDER | average | 20 % | 40 % | 2.70 | 73 | 9.7 | 15.2 | 80 % | 46.4 | 117.9 | 8.0 | 100 % | 9.9 | 65.9 | 21 % | 2.20 | 739 | 118 | 398 | 5.0 | 100 % |
| COMMANDER | skilled | 10 % | 50 % | 3.00 | 92 | 11.7 | 22.2 | 100 % | 52.9 | 115.5 | 10.8 | 100 % | 6.1 | 67.0 | 24 % | 1.50 | 665 | 82 | 483 | 5.1 | 100 % |
| TITAN | novice | 0 % | 10 % | 3.40 | 36 | 8.0 | 13.7 | 70 % | 25.0 | 118.6 | 2.3 | 70 % | 14.6 | 71.8 | 23 % | 3.80 | 842 | 153 | 242 | 3.9 | 100 % |
| TITAN | average | 0 % | 20 % | 3.60 | 50 | 7.7 | 10.3 | 90 % | 34.2 | 118.1 | 6.4 | 100 % | 14.3 | 68.6 | 23 % | 3.10 | 859 | 144 | 464 | 4.3 | 100 % |
| TITAN | skilled | 10 % | 40 % | 2.80 | 53 | 8.4 | 21.7 | 90 % | 36.2 | 113.8 | 14.6 | 100 % | 12.6 | 74.5 | 27 % | 2.90 | 913 | 173 | 598 | 4.4 | 100 % |
| OMEGA | novice | 10 % | 30 % | 3.60 | 41 | 7.1 | 16.9 | 100 % | 23.3 | 115.6 | 2.8 | 70 % | 15.4 | 73.3 | 23 % | 4.10 | 846 | 163 | 288 | 3.6 | 100 % |
| OMEGA | average | 0 % | 20 % | 3.90 | 34 | 9.8 | 14.7 | 90 % | 21.4 | 111.2 | 5.3 | 90 % | 15.1 | 73.6 | 24 % | 3.70 | 915 | 137 | 465 | 3.6 | 100 % |
| OMEGA | skilled | 10 % | 20 % | 3.60 | 84 | 12.1 | 22.2 | 80 % | 23.6 | 116.4 | 12.0 | 100 % | 14.0 | 84.7 | 27 % | 2.70 | 853 | 145 | 565 | 4.5 | 100 % |

Colonnes : « 1re mort » = seconde de jeu où le commandant du joueur tombe pour la première fois (180 = jamais) ; « Dégâts 0–30 s » = points de vie perdus pendant les 30 premières secondes (fenêtre de protection en RECRUE) ; « Palier max » = 0 SCOUT … 7 OMEGA ; « Part des destructions IA visant le joueur » : avec 4 IA et 1 joueur, une IA qui ne vise personne en particulier donne environ 25 % (chaque IA a 4 adversaires).
