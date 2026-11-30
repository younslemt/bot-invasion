# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) · versions [SemVer](https://semver.org/lang/fr/).

## [0.4.1-beta] — 2026-11-30 — préparation de la bêta publique
### Ajouté
- Configuration de production par variables d’environnement (`.env.example`), limites de capacité configurables (défauts mesurés : 12 salles, 100 connexions par instance), message « serveur complet / indisponible » côté joueur.
- Sécurité : politique d'origine WebSocket, CSP par empreinte, en-têtes de sécurité, limite de création de salles par IP, expiration des lobbys abandonnés, isolation des erreurs (client / salle), arrêt propre avec avertissement des joueurs, purge des jetons et compteurs.
- `/admin` (rapport HTML) et `/admin.json` protégés ; nouvelles métriques (joueurs actifs du jour, nouveaux, solo/en ligne/défi, taux de fin de match, échecs de connexion, santé de la boucle de jeu).
- Statistiques **opt-in** (bandeau de consentement, retrait dans les Réglages), rétention 90 jours, horodatage serveur, aucune IP stockée.
- PWA : manifeste, icônes originales, service worker réseau-d'abord (ne touche jamais `/ws`), installation (Android) et aide iOS, annonce de mise à jour.
- Pages `/privacy.html` et `/terms.html` (projets), PRIVACY-DRAFT.md, TERMS-DRAFT.md, SECURITY.md, RELEASE_CHECKLIST.md, DEPLOYMENT.md (Railway), feuille de route mobile.
- Test de charge reproductible (`npm run loadtest`), CI GitHub Actions (typecheck, tests, build, smoke serveur, e2e en ligne, image Docker), lockfile, Dockerfile durci, IaC Railway.
- Indicateur « BÊTA PUBLIQUE » discret ; menu compact en paysage.
### Modifié
- Lancement : `MAX_ROOMS=8`, `MAX_CONNECTIONS=60` ; une instance en UE Ouest (Amsterdam).
- Volume persistant sans exécuter le serveur en root : démarrage root limité à la préparation de `/data`, puis bascule définitive vers `node` (`RUN_AS`), refus de démarrer si la bascule échoue.
- Statistiques décrites comme **pseudonymes** (et non anonymes).
- Journaux serveur sans pseudo.

## [0.4.0] — 2026-11-30
Revanche, salles 2–8 places, matchs de 3 min + Surcharge, Meilleurs moments (clips 9:16), Défi du jour, AI Lab / AI Academy, analytics.

## [0.3.0] — 2026-11-30
Multijoueur en ligne autoritaire (salles, prédiction, reconnexion, substitution IA).

## [0.2.0] — 2026-11-29
Ville, combat, piratage, classes, paliers, bâtiments, événements, IA stratégique.

## [0.1.0] — 2026-11-29
Prototype jouable local.
