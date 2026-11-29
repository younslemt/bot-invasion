# PROGRESS — état réel (29 novembre 2026, jalon 2)

Légende : **Implémenté** · **Testé** (test automatisé qui passe) · **Simulé** (remplace localement le vrai système) · **Planifié** · **Bloqué**.

## Exécutions réelles (cette session)
| Vérification | Résultat |
|---|---|
| `npm run typecheck` (TS strict) | ✅ 0 erreur |
| `npm test` | ✅ **38/38** (géométrie, ville, navigation, formations, déplacement, visée, dash, tir, murs, tir ami, bouclier, Guardians, soldats/medics/EMP, mort/réapparition, hack, ligne de vue, interférence, difficulté, chaînes, robot doré, évolution + hystérésis, paliers, bâtiments, largage, casse de données, prime, chrono/assaut final, classement, entrées invalides, substitution IA, snapshot, déterminisme, 3 matchs IA de 5 min, 8 joueurs, calendrier d'événements, stress) |
| `npm run build` | ✅ `dist/index.html` 177,8 Ko, reproductible (esbuild) |
| `npm run e2e` (Chromium headless) | ✅ **33/33** : multi-touch réel twin-stick (déplacement + visée + tir simultanés), hack au bouton, évolution, capture d'usine, compte à rebours d'événement + ramassage, clavier + souris, pause, match complet → résultats, collection, réglages, portrait |
| Perf navigateur (844×390 @2x, Chromium **sans GPU**) | Partie normale : **58,7 FPS moyens** (min 51), 152 unités ; stress : **48,4 FPS moyens** (min 25,4) avec 282 unités, la qualité adaptative est descendue au niveau 2 |
| Perf sur téléphone réel | ⛔ **Non mesurée** (pas d'appareil dans l'environnement). La cible de 60 FPS sur mobile n'est donc **pas** démontrée. |

Captures inspectées : `artifacts/m2-*.png` (menu, matchmaking, twin-stick, hack, évolution, capture, événement, bureau, bataille, stress, résultats, collection, réglages, portrait). Corrections faites après inspection : robots agrandis à l'écran (lisibilité), zoom resserré, bannière d'événement compactée, indicateurs hors-écran décalés, caméra qui ne cache plus le commandant sous les boutons, barre d'énergie lisible.

## Critères d'acceptation (§22)
| # | Critère | Statut |
|---|---|---|
| 1 | Déplacement libre dans toutes les directions | ✅ testé (unitaire + e2e) |
| 2 | Déplacement et visée indépendants | ✅ testé (unitaire + multi-touch e2e) |
| 3 | Le tir inflige de vrais dégâts | ✅ testé |
| 4 | Projectiles arrêtés par les obstacles | ✅ testé |
| 5 | Ville identifiable | ✅ captures |
| 6 | Hack et vol délibérés | ✅ testé (unitaire + e2e) |
| 7 | Classes aux fonctions distinctes | ✅ testé (soldat, medic, guardian, hacker) |
| 8 | Avantages réels des grandes armées | ✅ testé (PV, armes, escortes, hack, chaîne) |
| 9 | Évolution visible du commandant | ✅ e2e + capture (8 châssis distincts) |
| 10 | Minimap fonctionnelle | ✅ (bâtiments possédés, événement, armées, vue) — vérifiée visuellement |
| 11 | Objectifs chronométrés qui influencent les décisions | ✅ testé ; l'IA s'y rend (11 événements remportés sur 3 matchs) |
| 12 | Bâtiments à récompense réelle | ✅ testé (usine, centrale, atelier) |
| 13 | L'IA utilise les mécaniques stratégiques | ✅ testé (tir, hack, capture, production, évolution, événements, bouclier, dash) |
| 14 | Partie jouable du début à la fin | ✅ e2e |
| 15 | Multi-touch mobile | ✅ e2e (CDP, 2 points simultanés) — **pas encore essayé sur un vrai téléphone** |
| 16 | Tests essentiels conservés / migrés | ✅ migrés (déterminisme, invariants, énergie, recharges, entrées, substitution IA, classement…) |
| 17 | Nouvelles mécaniques testées | ✅ |
| 18 | Build reproductible | ✅ |
| 19 | Prêt pour l'autoritatif en ligne | ✅ préparé (inputs validés, snapshot, hash, substitution) — serveur non écrit |
| 20 | Supérieur au Sprint 1 | ✅ |

## Simulé / planifié / bloqué
- **Simulé** : matchmaking (écran local qui remplit 4 places IA, étiqueté « mode local ») ; adversaires = IA locales.
- **Planifié (jalon 3)** : serveur autoritaire, salles, joueurs humains en ligne, synchronisation, reconnexion, limitation de débit, tests multi-clients.
- **Planifié** : classes Sniper/Bomber/Engineer/Jammer/Heavy (affichées « Bientôt ») ; événements Blackout et Reactor Meltdown ; bâtiments Arsenal, Labo, Tour de communication, Tourelle, Data center.
- **Bloqué sans votre intervention** : mesures sur téléphones réels ; hébergement d'une bêta (nécessite votre accord).

## Écarts assumés
- Canvas 2D maison au lieu de Phaser (installation impossible hors ligne ; rendu isolé et remplaçable).
- node:test au lieu de Vitest.
- Les jalons 2A à 2D ont été développés dans une même passe intégrée (les systèmes dépendent les uns des autres), puis vérifiés ensemble ; l'historique git le reflète.
