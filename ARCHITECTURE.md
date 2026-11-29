# ARCHITECTURE (jalon 2)

## Principe
**Simulation autoritaire pure et déterministe** (TypeScript, aucun DOM, aucune horloge, aucun `Math.random()`), pas fixe 30 Hz. Les clients n'envoient que des commandes `PlayerInput` validées ; tout le reste (déplacement, tir, dégâts, hack, propriété, énergie, recharges, captures, événements, évolution, score) est décidé dans `World.step()`. Le même code tournera dans la salle serveur au jalon 3.

```
src/shared   config.ts (tout l'équilibrage) · rng.ts · types.ts · math.ts (segments, angles)
src/sim
  world.ts       état + orchestration : IA → capacités → réapparitions → évolution → commandants
                 → formations/liens → champs de flux → suiveurs → neutres → grille → recrutement
                 → hacking → combat → bâtiments → événements → énergie → apparitions → nettoyage
  map.ts         ville déterministe (rues, îlots, solides avec hauteur, zones, spawns)
  collision.ts   grille statique 128 px : résolution cercle/rectangle, ligne de vue, raycast
  nav.ts         grille de navigation auto (40 px, 8-connexe, plus grande composante connexe),
                 A* + lissage, champs de flux Dijkstra
  spatial.ts     grille dynamique 64 px (proximité unités, projectiles, IA)
  formation.ts   formations par classe et par mode, liens réseau
  combat.ts      armes, pool de projectiles, dégâts, EMP, morts, tirs autonomes, soins
  hacking.ts     hack canalisé, difficulté, interruption, chaînes
  buildings.ts   capture générique + récompenses
  events.ts      gestionnaire d'événements (annonce/compte à rebours/actif/expiration)
  snapshot.ts    état sérialisable (JSON) pour la synchronisation en ligne
src/ai/commander-ai.ts   IA utilitaire (produit des PlayerInput)
src/client
  game.ts        session : pas fixe + interpolation, événements → FX/son/HUD
  input.ts       twin-stick multi-touch + clavier/souris
  render/        renderer.ts (caméra, ordre de profondeur, qualité adaptative), city.ts (sol en
                 morceaux LRU, bâtiments pseudo-3D à parallaxe), sprites.ts (robots cuits), fx.ts
  ui/            hud.ts (paysage), app.ts (écrans)       scenarios.ts (QA, ?debug=1 seulement)
```

## Décisions techniques
| Sujet | Choix | Raison |
|---|---|---|
| Moteur | Canvas 2D maison (pas Phaser) | Pas d'accès réseau pour installer Phaser dans cet environnement ; le rendu est isolé dans `client/render`, donc remplaçable par Phaser/Pixi (WebGL) sans toucher aux règles. Mesuré : ~56 FPS moyens en Chromium **sans GPU** à 844×390 @2x. |
| Profondeur | Sol cuit en morceaux de 512 px (cache LRU 18), bâtiments dessinés par image : toit décalé selon la distance au centre de l'écran × hauteur (parallaxe « vue de dessus urbaine »), murs visibles seulement | Effet 3D convaincant pour ~15 bâtiments visibles ; toits en cache. |
| Sprites | Procéduraux, cuits une fois par (classe/palier, couleur, frame de chenille) : ombre + châssis (rotation = déplacement) + tourelle (rotation = visée) | Une `drawImage` par pièce ; remplaçable par un atlas. |
| Collisions | AABB statiques en grille, cercles pour les unités, projectiles balayés (segment/cercle, segment/AABB) | Pas d'effet tunnel à 1000 px/s. |
| Navigation | Grille auto-générée + élagage à la composante principale (tout point important est atteignable, testé), A* lissé pour l'IA, champs de flux pour les suiveurs, regroupement anti-blocage | Aucun waypoint à maintenir à la main. |
| Performance | Grilles spatiales, pools (projectiles, particules), culling, IA à 3 Hz, champ de flux d'un joueur par 2 ticks, qualité adaptative (DPR et effets réduits sous 40 FPS, relevés au-dessus de 57) | Voir mesures dans PROGRESS.md. |
| Tests | node:test + tsx (Vitest indisponible hors ligne), Playwright pour le navigateur | |

## Préparation au multijoueur (jalon 3)
- `PlayerInput {mx,my,ax,ay,fire,hack,shield,dash}` validé (`setInput`) : NaN/Infini/chaînes rejetés, amplitudes bornées ; cadence de tir, énergie, portée, ligne de vue, recharges appliquées côté simulation (testé).
- `snapshot(w)` : état compact JSON (unités quantifiées, joueurs, projectiles, bâtiments, événement) — testé aller-retour, < 20 Ko pour 3 joueurs.
- `hash()` pour détecter les désynchronisations ; déterminisme testé.
- `setAIControl(id)` : substitution IA d'un joueur déconnecté (testé).
- Plan : salle Colyseus (ou `ws`) possédant un `World`, 30 Hz, deltas de snapshots à 15–20 Hz, interpolation client ~100 ms, prédiction locale du seul commandant, limitation à ~40 inputs/s/client, reconnexion avec fenêtre de grâce → IA.
