# PROGRESS — état réel

## v0.4.1-beta — préparation de la bêta publique (30 novembre 2026, 14 h)

**Pas encore déployé : aucune URL publique n'existe.** Le dépôt est prêt ; la mise en ligne demande vos comptes GitHub et Railway et l'activation d'un plan payant (≈ 5–12 $/mois).

| Vérification (exécutée dans cette session) | Résultat |
|---|---|
| `npm run typecheck` | ✅ 0 erreur |
| `npm test` | ✅ **65/65** en ~63 s (dont sécurité : origine WebSocket, capacité, abus par IP, lobbys abandonnés, en-têtes/CSP, admin protégé, rétention des statistiques, config ; synchronisation tirs + piratages entre 2 clients) |
| `npm run build` | ✅ client 282 Ko + service worker, manifeste, icônes, pages légales ; serveur 285 Ko autonome |
| `npm run e2e` (solo, Chromium) | ✅ toutes les vérifications |
| `npm run e2e:online` (serveur réel + 2 navigateurs) | ✅ 11/11 |
| `npm run e2e:viral` | ✅ 11/11 |
| `npm run e2e:beta` (consentement, PWA, pages légales, admin protégé, serveur plein, serveur coupé, aide iPhone par émulation) | ✅ 14/14 |
| `npm run loadtest` (local, 2 vCPU partagés avec le générateur) | ✅ 2/8/20/50 joueurs stables (30 ticks/s, 0 déconnexion, 0 erreur, salles nettoyées) ; **100 joueurs : cœur saturé, RTT p95 ≈ 400 ms** → limite fixée à 12 salles / 100 connexions par instance |
| Image Docker | ⛔ non construite ici (pas de démon Docker) — la CI la construit au premier push |
| CI GitHub Actions | ⛔ écrite, jamais exécutée (pas de dépôt distant) |
| Vrais téléphones (Android Chrome, iPhone Safari) | ⛔ non testés : tout le mobile a été vérifié par **émulation** Chromium (paysage, tactile, safe areas, user-agent iPhone). L'export vidéo et l'ajout à l'écran d'accueil sur iOS restent à tester sur appareil. |

Bloqueurs restants (tous externes) : dépôt GitHub privé à créer ; compte Railway + plan + limite de dépense ; `METRICS_KEY` ; responsable et contact à inscrire dans les pages de confidentialité et conditions ; validation juridique des projets (mineurs, durée de conservation chez l'hébergeur) ; tests sur vrais téléphones.

---

## v0.4 (30 novembre 2026, matin)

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
