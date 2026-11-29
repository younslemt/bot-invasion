# ARCHITECTURE

## Principe directeur
**La simulation est un module TypeScript pur, déterministe et autoritaire**, sans DOM, sans horloge, sans `Math.random()`. Le client actuel l'exécute localement ; au Sprint 3, exactement le même code tournera dans la salle serveur. Les clients n'envoient que des `PlayerInput` `{mx, my, shield, overclock}` ; le serveur décide de tout le reste.

```
            ┌──────────── src/shared ────────────┐
            │ CONFIG (équilibrage) · Rng seedé    │
            │ types (Robot, Player, GameEvent…)   │
            └───────────────┬────────────────────┘
                            │
 ┌──────────── src/sim ─────┴──────────────┐      ┌──── src/ai ────┐
 │ World.step() @30 Hz                      │◄────►│ computeAIInput │
 │  abilities → respawn → move → grid →     │      │ (même format   │
 │  connect → infect/chain → crash →        │      │  qu'un humain) │
 │  energy → spawn → arena events           │      └────────────────┘
 │ setInput() valide/assainit les inputs    │
 │ checkInvariants() · hash() (désynchro)   │
 └──────────────┬───────────────────────────┘
                │ lecture seule
 ┌──────────── src/client ─────────────────────────────────────────┐
 │ GameSession : pas fixe 30 Hz + rendu interpolé (rAF, 60+ FPS)   │
 │ Renderer Canvas 2D · sprites procéduraux en cache · Fx en pool  │
 │ InputController (joystick flottant, clavier, souris)            │
 │ Hud (DOM, mis à jour seulement si valeur change) · App (écrans) │
 │ Sfx (WebAudio procédural) · storage (localStorage, try/catch)   │
 └─────────────────────────────────────────────────────────────────┘
```

## Évaluation de la pile proposée et décision

| Proposé | Décision Sprint 1 | Raison |
|---|---|---|
| TypeScript strict | ✅ adopté | `strict`, `noUncheckedIndexedAccess`. |
| Phaser 3 | ⏸ **reporté** — Canvas 2D maison | L'environnement de dev n'avait pas d'accès réseau pour installer Phaser. Le besoin MVP (sprites, lignes, particules) tient en ~700 lignes de rendu ; le bundle complet fait ~105 Ko. Comme la simulation est indépendante du moteur, passer à Phaser ou PixiJS (WebGL) reste une décision locale au dossier `client/render`. À réévaluer au Sprint 4 après mesures sur téléphones réels. |
| Capacitor | 📅 Sprint 4 | Le build produit un `index.html` autonome, directement empaquetable. |
| Colyseus | 📅 Sprint 3 (recommandé) | Salles, sérialisation delta, reconnexion intégrée. Le `World` s'exécutera dans `Room.setSimulationInterval`. Alternative sans dépendance : `ws` (disponible) + protocole maison — plus de travail, moins de fonctionnalités. |
| Node.js | ✅ outillage ; serveur au Sprint 3 | |
| PostgreSQL / Redis | ❌ pas avant le Sprint 5–6 | Inutiles pour valider le fun ; profil et XP restent en `localStorage`. |
| Vitest | ↔ remplacé par `node:test` + `tsx` | Zéro dépendance supplémentaire ; migration triviale (mêmes `assert`). |
| Playwright | ✅ adopté | Tests e2e mobile (tactile réel via CDP), clavier, paysage. |
| GitHub Actions | 📅 | Pipeline prête à écrire : `npm run check && npm run e2e`. |

## Choix techniques clés
- **Pas fixe 30 Hz + interpolation** : chaque robot garde sa position du tick précédent (`px, py`) ; le rendu interpole. Identique à l'interpolation de snapshots réseau à venir.
- **Grille spatiale uniforme** (cellules 64 px) reconstruite chaque tick : connexions, infections et IA en O(n·k).
- **Topologie réseau précalculée** : formation « tournesol » (angle d'or) et parent de chaque emplacement → lignes d'énergie et chemins de propagation des chaînes. Les emplacements restent compacts : quand un suiveur part, le dernier prend sa place (un seul robot bouge).
- **Résolution des conversions simultanées** : progression la plus haute, puis identifiant le plus bas ; un robot ne peut être revendiqué qu'une fois par tick.
- **Invariants vérifiables** (`checkInvariants`) : propriétaire unique, emplacements cohérents, énergie bornée, compte par type, plafond de robots, positions finies.
- **Rendu** : plateau statique pré-rendu une fois (2048 px) puis découpé à la vue ; sprites robots cuits une fois par (type, couleur, yeux) ; particules/textes en pools fixes ; culling hors champ ; DPR plafonné à 2.
- **Accessibilité** : palette Okabe-Ito + glyphes par joueur, effets réduits (respecte aussi `prefers-reduced-motion`), vibrations désactivables, FR/EN.

## Plan multijoueur (Sprint 3)
1. `server/` : salle Colyseus `ConquestRoom` qui possède un `World`, tick 30 Hz, inputs bornés en fréquence (ex. 40 msg/s/client).
2. Snapshots : positions quantifiées des robots visibles + état joueurs, delta.
3. Client : buffer d'interpolation (~100 ms), prédiction locale du cœur uniquement, réconciliation.
4. Déconnexion → `World.setAIControl(id, true)` (déjà implémenté et testé) ; reconnexion dans la fenêtre → `setAIControl(id, false)`.
5. Matchmaking : file simple en mémoire → Redis seulement si plusieurs instances.
6. Tests d'intégration multi-clients simulés (plusieurs clients `colyseus.js` dans `node:test`).
