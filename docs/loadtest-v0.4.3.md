# Test de charge multijoueur — résultats LOCAUX

Généré par `node scripts/loadtest.mjs` le 2026-11-30T16:38:55.857Z · matchs de 60 s · 5 humain(s) par salle de 5 places (places vides = IA serveur) · entrées à 30 Hz par client.

Machine : 2 vCPU (Intel(R) Xeon(R) Processor @ 2.10GHz), Node v22.23.5. **Les clients simulés tournent sur la même machine que le serveur** : ils consomment eux-mêmes du CPU (colonne « CPU générateur »), donc ces chiffres ne sont **pas** des mesures de production.

| Joueurs | Salles | Démarrés | Matchs finis | Déconnexions imprévues | CPU serveur moy / max | RAM max | Boucle moy / max | Retard timer max | Ticks/s vus | Intervalle snapshots p50 / p95 / p99 | RTT p50 / p95 / max | Erreurs | Salles restantes après fermeture | CPU générateur |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 8 | 2 | 8/8 | 8/8 | 0 | 14.3 % / 26 % | 124 Mo | 0.28 / 52.3 ms | 48 ms | 30.0 | 67 / 71 / 73 ms | 1.4 / 5.6 / 8 ms | 0 | 0 | 4 s |
| 40 | 8 | 40/40 | 40/40 | 0 | 43.2 % / 69 % | 140 Mo | 1.21 / 125.8 ms | 121 ms | 30.0 | 67 / 75 / 79 ms | 12.5 / 21.7 / 26 ms | 0 | 0 | 11 s |

Lecture : 30 ticks/s et des snapshots toutes les ~67 ms = simulation stable. CPU en % d'un cœur (Node.js exécute la simulation sur un seul cœur : 100 % = plafond). « Salles restantes » : vérifié 5 s après la fin (durée de maintien réduite à 3 s pour le test ; 60 s en production pour la revanche et le replay).
