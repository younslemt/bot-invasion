# ROADMAP

| Sprint | Objectif | Statut |
|---|---|---|
| 0 | Design, architecture, règles, équilibrage, critères | ✅ fait |
| 1 | Prototype local jouable (arène, robot, contrôles, neutres, recrutement, suivi, minuteur, score, IA, animations, résultats) | ✅ fait |
| 2 | Stratégie : conversion, énergie, bouclier, vulnérabilité, chaînes, 4 types, événements | 🟡 **cœur fait en avance** (tout sauf des réglages issus de playtests) |
| 3 | Multijoueur en ligne autoritaire (salles, sync, matchmaking, reconnexion, substitution IA, tests multi-clients) | ⬜ à faire |
| 4 | Expérience mobile : perf mesurée sur appareils, Capacitor Android/iOS, polish, sons | 🟡 écrans/sons/HUD responsive déjà là ; perf réelle et packaging à faire |
| 5 | Bêta privée : déploiement, URL partageable, analytics, erreurs, feedback | ⬜ (nécessite votre accord : hébergement) |
| 6 | Préparation commerciale : comptes, cosmétiques, progression, classements, stores | ⬜ seulement après validation du fun |

## Prochaines étapes recommandées
1. **Playtest** de la version actuelle (5–10 personnes, 3 parties chacune) : le fun, la lisibilité, la difficulté IA.
2. Ajuster `BALANCING.md` selon les retours.
3. Sprint 3 : serveur Colyseus + tests multi-clients.
4. Mesurer FPS/batterie sur 2–3 téléphones milieu de gamme (Android + iPhone).
