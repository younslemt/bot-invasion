# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) · versions [SemVer](https://semver.org/lang/fr/).

## [0.5.1-beta] — 2026-12-21 — dossier CrazyGames Basic Launch (branche, non déployée)
### Ajouté
- Progression permanente : déblocages cosmétiques par niveau (couleurs d'armée, couleurs de MEGA PULSE, grades), écran de personnalisation, déblocages affichés en fin de partie.
- Intégration SDK CrazyGames : sauvegarde via le Data Module, coupure du son par la plateforme (au démarrage et en direct), type d'appareil et langue tirés des infos système, happytime sur les déblocages.
- Nouveau joueur sur un portail : partie RECRUE lancée immédiatement avec le tutoriel. Revanche instantanée (sans écran de recherche).
- Effets de combat renforcés (destructions, impacts, MEGA PULSE).
- `npm run e2e:crazygames` (19 vérifications), `tests/unlocks.test.ts`, `docs/CRAZYGAMES_SUBMISSION.md`.
### Modifié
- Texte minimum 11 px ; `user-select: none` avec tous les préfixes ; pas d'événement gameplayStop lors d'un simple changement d'onglet.

## [0.5.0-beta] — 2026-12-21 — MEGA PULSE, version portail, kit de soumission
### Ajouté
- MEGA PULSE : attaque spéciale qui se charge en combattant, en piratant et en ramassant des objets (environ 3 par partie, première vers 1 min). Onde de choc autour du commandant : dégâts, recul et paralysie des robots ennemis (les ouvriers survivent, prêts à être piratés). Bloquée par les boucliers, respecte la protection de départ. Bouton MEGA sur mobile, touche E ou R sur ordinateur. Les IA l'utilisent selon leur niveau.
- Version portail (`npm run build:portal`) : CrazyGames (SDK v3, événements gameplay start/stop) et itch.io ; sans service worker, sans statistiques, sans mode en ligne ni lien vers un autre site ; anglais par défaut.
- Kit de soumission (`node scripts/kit.mjs`) : couvertures 1920x1080, 800x1200, 800x800, vidéos d'aperçu paysage et portrait, captures, textes, e-mail de licence.
- Tests : `tests/mega.test.ts`, `npm run e2e:portal` (14 vérifications, dont la taille mobile CrazyGames 800x450).
### Modifié
- Son relancé au toucher et au clic (iPhone, après mise en arrière-plan).
- Entrées réseau : bit MEGA (64) ; validation serveur jusqu'à 127 ; charge MEGA dans les instantanés (rétrocompatible).

## [0.4.4-beta] — 2026-12-04 — premier niveau plus facile
### Modifié
- RECRUE (niveau par défaut de la première partie) nettement plus facile : bots plus lents à réagir, visée moins précise, moins agressifs, piratent moins, ne ciblent presque pas le joueur, protection de départ 45 s (au lieu de 30), 14 robots neutres près du joueur (au lieu de 10).
- RECRUE uniquement : les IA infligent 50 % de dégâts au joueur et mettent 1,8× plus de temps à pirater ses robots. COMMANDANT et au-dessus, ainsi que toutes les parties publiques en ligne, restent inchangés.
- Simulation (8 graines) : joueur débutant simulé 88 % de victoires (50 % avant), jamais éliminé.

## [0.4.3-beta] — 2026-11-30 — combat mobile et chaos (branche de test, non déployée)
### Ajouté
- Bouton FEU mobile : appui = tir sur l'ennemi le plus proche, maintien = tir continu avec ciblage assisté décidé par le serveur (cible visible, à portée, jamais à travers un bâtiment), glisser = visée manuelle ; multi-touch par identifiant de doigt, récupération après annulation / perte de focus. Réglages taille et opacité des commandes.
- Portails de téléportation (2 paires par match) : commandant + armée entière, formation conservée, arrivée sur cases libres, activation 1 s interrompue par les dégâts, recharge 14 s.
- Caisses mystère gagnées en jeu (50/30/15/5 %), capsules d'évolution (bonus temporaires sans cumul, durée affichée), bonus IEM (robots ennemis, immunité 8 s), Robot doré final garanti dans les 30–45 dernières secondes avec onde IEM périodique une fois capturé.
- Directeur d'événements (1er objet 15–25 s, caisses toutes les 20–35 s, événements majeurs ~toutes les 50 s).
- IA : ramassage selon la difficulté, portails pour fuir ou raccourcir, usage des bonus.
- `tests/chaos.test.ts` (12 tests), test de synchronisation serveur, `npm run e2e:chaos`, `scripts/chaos-report.mts`, scénarios QA `?scenario=portal|crates`.
### Modifié
- Protocole : bit d'entrée `autoAim` (32), portails dans la configuration du match, objets/bonus/portail dans les instantanés — rétrocompatible.
- Événements d'arène : premier à 30 s, écart 25–40 s après la fin du précédent.
- RECRUE : pendant la protection de départ, les IA gardent leurs distances avec l'armée du joueur ; les tirs perdus d'une IA traversent l'armée protégée.

## [0.4.2-beta] — 2026-11-30 — équilibrage et prise en main (branche de test, non déployée)
### Ajouté
- 4 difficultés solo / salles privées : RECRUE (défaut), COMMANDANT, TITAN, OMEGA — seules la décision et l'exécution des IA changent (réaction, visée, anticipation, agressivité, piratage, perception, erreurs, protection de départ, pression sur le leader). Multijoueur public : COMMANDANT imposé par le serveur.
- Protection de départ (30 s en RECRUE, 10 s en COMMANDANT) avec riposte autorisée si le joueur attaque ; robots neutres posés devant le joueur (10 en RECRUE, 4 en COMMANDANT).
- Aide à la visée douce optionnelle (même règle pour tous, appliquée par le serveur, rejouée dans les replays) ; piratage sans viser.
- Repères de piratage : robots piratables entourés, réticule sur la cible du bouton HACK, bouton qui pulse.
- Prise en main contextuelle en 7 étapes, passable.
- Choix de la difficulté au menu, dans la création de salle privée, rappel sur l'écran de résultats + proposition du niveau suivant après une victoire.
- `scripts/balance.mts` (simulations par difficulté × niveau de joueur), `scripts/balance-legacy.mts` (référence v0.4.1), `npm run e2e:gameplay`, 9 tests.
### Modifié
- Protocole : bit d'entrée `assist` (16), champ `difficulty` (création de salle, lobby, configuration de match) — rétrocompatible.
- AI Lab : banc d'essai en exécution TITAN pour tous les agents.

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
