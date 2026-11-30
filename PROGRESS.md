# PROGRESS — état réel (30 novembre 2026, v0.4)

Légende : ✅ implémenté **et** testé automatiquement · 🟡 partiel · ⬜ planifié · ⛔ bloqué (dépend de vous ou d'un appareil).

## Exécutions réelles (cette session)
| Vérification | Résultat |
|---|---|
| `npm run typecheck` | ✅ 0 erreur (TS strict) |
| `npm test` | ✅ **57/57** en ~61 s : règles du jeu, déterminisme, matchs IA de 3 min, serveur (validation, partie rapide, salle privée, déconnexion/reprise, abus, miroir client, revanche, analytics, **replay serveur exact + équité AI Lab**), replays (hash identique après re-simulation, avec substitution IA), moments forts, défi du jour, compilateur de prompt, codes de partage, cerveau par défaut ≡ ancienne IA, évaluation déterministe |
| `npm run build` | ✅ `dist/index.html` 272 Ko · `dist/server.cjs` 268 Ko (autonome, tourne sans `node_modules`, vérifié) |
| `npm run e2e` (solo, Chromium) | ✅ toutes les vérifications ; un contrôle de hack était sensible au timing → remplacé par une attente active, 2 exécutions consécutives vertes |
| `npm run e2e:online` (serveur réel + 2 navigateurs) | ✅ 11/11 (salle privée, lien d'invitation, 2 humains + 3 IA 🤖, mouvement vu par l'autre, prédiction, reprise après rechargement, déconnexion → IA, résultats) |
| `npm run e2e:viral` | ✅ 11/11 : menu, défi du jour, bouton Meilleurs moments actif, moments détectés, **clip MP4 9:16 exporté (≈2 Mo pour ~13 s, 540×960)**, prompt compilé (5 intentions), évaluation AI Lab + coach (≈7 s pour 3 matchs de 90 s), missions validées, lien `?agent=` |
| Taille d'un journal de replay | < 60 Ko (test serveur réel) ; pire cas synthétique 3 humains : 232 Ko JSON / 80 Ko gzip |
| Perf téléphone réel | ⛔ non mesurée (aucun appareil). 60 FPS mobile **non démontré**. |
| Dockerfile | 🟡 écrit, **non construit** (Docker indisponible ici) ; le bundle serveur a été lancé seul avec succès |

Captures : `docs/screenshots/m4-*.png` (menu, défi du jour, enregistrement d'un clip, clip prêt, AI Lab académie/conception/évaluation/arène) et `m4-sample-clip.mp4`. Rapport : `docs/e2e-report-m4.json`.

## Stratégie virale
| Fonction | Statut |
|---|---|
| Matchs 3 min + Surcharge finale | ✅ |
| Défi instantané par lien | ✅ (LAN ; public ⛔ hébergement) |
| Revanche | ✅ |
| Salles créateur 2–8 places | ✅ (spectateurs ⬜) |
| Viral Replay : journal serveur sans vidéo, moments forts, clip 9:16, partage/téléchargement | ✅ (iOS Safari réel non testé) |
| Défi du jour | ✅ local + partage (classement serveur ⬜) |
| World War hebdo par pays | ⬜ (comptes + base de données) |
| Parrainage | 🟡 mesuré, non récompensé |
| Analytics D1/D7/D30, K-factor, conversion, replays, revanche | ✅ (CAC/LTV ⬜ : ni acquisition ni revenus, volontairement) |
| Monétisation | ⬜ volontairement non développée ; principe « cosmétique uniquement » écrit |

## AI Lab / AI Academy (MVP)
✅ spécification structurée (rôle, objectifs avec budget, contraintes, outils, mémoire, planification, contexte) · ✅ compilateur de prompt FR/EN déterministe avec trace et alertes · ✅ évaluation headless contre 4 bots de référence · ✅ comparaison de versions · ✅ coach à règles · ✅ 11 missions, 5 niveaux (AI Beginner → AI Master) · ✅ explications adaptées au niveau · ✅ codes de partage, duels, défi hebdomadaire · ✅ équité (jamais dans les matchs humains, testé) · ⬜ classements et compétitions côté serveur.

## Bloqué / à décider par vous
- **Hébergement public** (coût faible mais réel) → seul moyen d'obtenir de vraies données virales.
- Mesures sur vrais téléphones ; playtests humains.

## Risques connus
- Boule de neige toujours présente (voir BALANCING.md) ; la Surcharge n'a pas été validée en playtest.
- Seuils des missions calibrés sur peu de simulations ; à ajuster avec de vrais joueurs.
- Le compilateur de prompt est à mots-clés : il comprend les formulations courantes, pas tout.
