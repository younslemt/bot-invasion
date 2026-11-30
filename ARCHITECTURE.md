# ARCHITECTURE (v0.4)

## Principe
**Simulation autoritaire pure et déterministe** (TypeScript, aucun DOM, aucune horloge, aucun `Math.random()`), pas fixe 30 Hz. Le même `World.step()` tourne : dans le navigateur (solo, défi du jour, replays, AI Lab) et dans le serveur Node (matchs en ligne). Les clients n'envoient que des intentions validées.

```
src/shared   config.ts (tout l'équilibrage) · rng.ts · types.ts · math.ts · roster.ts (IA de remplissage)
             analytics.ts (liste blanche + calcul des métriques) · daily.ts (défi du jour)
src/sim      world.ts (état + orchestration) · map · collision · nav · spatial · formation · combat
             hacking · buildings · events · snapshot
             replay.ts (journal d'entrées, re-simulation) · highlights.ts (détection des moments forts)
src/ai       commander-ai.ts (IA utilitaire paramétrée par un AgentBrain)
             agent.ts (AgentSpec, compilateur de prompt, coach, missions, niveaux, codes de partage)
             evaluate.ts (benchmark headless contre bots de référence)
src/net      protocol.ts (messages JSON versionnés) · codec.ts (snapshots filtrés par intérêt, miroir client)
src/server   server.ts (HTTP + WebSocket, validation, débit, analytics) · room.ts (salle, boucle 30 Hz,
             substitution IA, revanche, journal de replay) · main.ts
src/client   game.ts (session locale ou en ligne : prédiction + réconciliation, enregistrement du replay)
             net.ts · analytics.ts · clip.ts (re-simulation → clip 9:16 MediaRecorder → partage)
             lab.ts + lab-text.ts (AI Lab) · render/ (Canvas 2D) · ui/ (écrans, HUD) · input.ts
```

## En ligne (jalon 3)
- Node + `ws`, un processus, plusieurs salles. Salle : lobby → playing → ended. Remplissage par IA (🤖), début automatique (partie rapide) ou par l'hôte (salle privée, 2–8 places).
- 30 Hz de simulation, snapshots à 15 Hz **filtrés par zone d'intérêt** (unités proches de la vue), stats toutes les secondes, radar toutes les ~0,5 s ; permessage-deflate.
- Client : monde miroir + interpolation ; prédiction du seul commandant local, réconciliée avec le numéro d'input acquitté.
- Robustesse : jetons de reconnexion, substitution IA pendant la déconnexion, reprise.
- Sécurité : validation stricte de chaque message, trames ≤ 1 Ko, seau de jetons par connexion, 8 connexions/IP, entrées bornées puis **quantifiées côté serveur**.

## Viral Replay sans vidéo serveur
1. Le serveur (et le client en solo) enregistre seulement les entrées humaines **quand elles changent** + les bascules de substitution IA (`ReplayRecorder`).
2. En fin de match, le client demande `{t:'replay'}` → reçoit le journal (taille mesurée : < 60 Ko dans le test serveur ; 232 Ko JSON / 80 Ko gzip dans le pire cas synthétique de 3 humains changeant d'entrée toutes les 100 ms).
3. Le client re-simule (exactitude vérifiée par hash final), score les moments (chaînes, vols, commandants abattus, évolutions, événements, remontadas, victoire, bonus Surcharge), choisit les meilleures fenêtres de 12 s sans chevauchement.
4. Rendu hors écran 540×960 + surcouches (logo, slogans, légende, appel à l'action, barre de progression, carte de fin) enregistré en temps réel par `MediaRecorder` → MP4/WebM, partagé via `navigator.share({files})` ou téléchargé. Repli : image PNG.

Coût serveur : quelques Ko de RAM par salle terminée, aucune vidéo, aucun stockage.

## AI Lab
`AgentSpec` (structure lisible) → `compileSpec` → `AgentBrain` (poids + contraintes + outils + perception + horizon + mémoire + cadence) consommé par `commander-ai`. Le cerveau par défaut de chaque personnalité reproduit exactement l'ancienne IA (test de hash). Évaluation incrémentale dans le navigateur (tranches de 30 ms). Aucune donnée envoyée au serveur sauf les événements statistiques pseudonymes, et seulement si le joueur les a acceptés.

## Analytics
`POST /a` (sendBeacon) : événements en liste blanche, identifiant d'installation aléatoire (pseudonyme, créé seulement après consentement), ≤ 16 Ko. `GET /metrics` (protégé par `METRICS_KEY` si défini) : agrégats en mémoire ; `ANALYTICS_FILE` pour persister en JSONL.

## Montée en charge et coûts
- Mesure existante (jalon 3) : la boucle d'une salle de 5 joueurs coûte de l'ordre de la milliseconde par tick sur un cœur ; une petite VM peut héberger plusieurs dizaines de salles (à confirmer par test de charge avant bêta).
- Horizontal : salles indépendantes → plusieurs processus/instances derrière un routage par code de salle (le code peut porter l'instance). Pas d'état partagé nécessaire avant les comptes.
- Ce qui coûte réellement : bande passante des snapshots (~quelques Ko/s par joueur après compression) ; aucune vidéo, aucun calcul d'IA générative.
- Plateformes : Web aujourd'hui ; Android/iOS via Capacitor (même bundle) au jalon 4 ; le serveur est inchangé.

## Décisions techniques
| Sujet | Choix | Raison |
|---|---|---|
| Moteur | Canvas 2D maison | Rendu isolé, remplaçable par WebGL ; pas d'installation possible hors ligne |
| Réseau | `ws` + JSON + deflate | Simple, débogable ; binaire possible plus tard |
| Replays | Journal d'entrées déterministe | Coût ≈ 0, exactitude prouvée par hash |
| Clips | MediaRecorder côté client | Zéro calcul serveur |
| IA pédagogique | Utilitaire paramétrée, pas de ML | Transparente, explicable, équitable, gratuite |
| Tests | node:test + tsx ; Playwright | Vitest indisponible hors ligne |
