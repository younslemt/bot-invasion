# Test de charge multijoueur — résultats LOCAUX

Généré par `node scripts/loadtest.mjs` le 2026-11-30T12:36:30.877Z · matchs de 60 s · 5 humain(s) par salle de 5 places (places vides = IA serveur) · entrées à 30 Hz par client.

Machine : 2 vCPU (Intel(R) Xeon(R) Processor @ 2.10GHz), Node v22.23.5. **Les clients simulés tournent sur la même machine que le serveur** : ils consomment eux-mêmes du CPU (colonne « CPU générateur »), donc ces chiffres ne sont **pas** des mesures de production.

| Joueurs | Salles | Démarrés | Matchs finis | Déconnexions imprévues | CPU serveur moy / max | RAM max | Boucle moy / max | Retard timer max | Ticks/s vus | Intervalle snapshots p50 / p95 / p99 | RTT p50 / p95 / max | Erreurs | Salles restantes après fermeture | CPU générateur |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2 | 1 | 2/2 | 2/2 | 0 | 6.8 % / 14 % | 93 Mo | 0.13 / 45.5 ms | 41 ms | 30.0 | 67 / 71 / 75 ms | 0.9 / 1.8 / 15 ms | 0 | 0 | 2 s |
| 8 | 2 | 8/8 | 8/8 | 0 | 13.2 % / 22 % | 118 Mo | 0.28 / 54.0 ms | 50 ms | 30.0 | 67 / 71 / 75 ms | 1.8 / 5.7 / 9 ms | 0 | 0 | 3 s |
| 20 | 4 | 20/20 | 20/20 | 0 | 24.2 % / 38 % | 127 Mo | 0.59 / 71.5 ms | 68 ms | 30.0 | 67 / 72 / 76 ms | 2.7 / 9.8 / 13 ms | 0 | 0 | 7 s |
| 50 | 10 | 50/50 | 50/50 | 0 | 48.3 % / 62 % | 144 Mo | 1.31 / 96.7 ms | 93 ms | 30.0 | 67 / 75 / 82 ms | 7.9 / 18.4 / 29 ms | 0 | 0 | 12 s |
| 100 | 20 | 100/100 | 100/100 | 0 | 88.6 % / 106 % | 237 Mo | 4.11 / 119.0 ms | 114 ms | 30.0 | 66 / 90 / 134 ms | 48.1 / 401.1 / 662 ms | 0 | 0 | 21 s |

Lecture : 30 ticks/s et des snapshots toutes les ~67 ms = simulation stable. CPU en % d'un cœur (Node.js exécute la simulation sur un seul cœur : 100 % = plafond). « Salles restantes » : vérifié 5 s après la fin (durée de maintien réduite à 3 s pour le test ; 60 s en production pour la revanche et le replay).

## Conclusion (limite initiale de la bêta)
- **Jusqu'à 50 joueurs / 10 salles simultanées** : simulation stable (30 ticks/s), ~48 % d'un cœur, RTT p95 ≈ 18 ms, 0 déconnexion, 0 erreur, toutes les salles nettoyées.
- **100 joueurs / 20 salles** : le cœur sature (pic 106 %), RTT p95 ≈ 400 ms → **inacceptable** pour un jeu d'action.
- Limite retenue par instance : **`MAX_ROOMS=12`** (lobbys et salles en fin de partie inclus) et **`MAX_CONNECTIONS=100`**. Au-delà, le joueur reçoit un message « serveur complet » (code 1013 / `server_full`) au lieu d'une dégradation pour tout le monde.
- Ces chiffres sont **locaux** (2 vCPU partagés avec le générateur de charge). À refaire contre l'instance Railway avant d'augmenter les limites : `node scripts/loadtest.mjs` mesure un serveur local ; pour la production, observer `/admin` (santé de la boucle, retard du timer) pendant un test réel.
