# Plan Milestone 2 — transformation en jeu d'action urbain

## Audit du Sprint 1 (ce qui est gardé)
| Composant | Décision |
|---|---|
| `shared/rng.ts` (mulberry32 seedé) | Gardé tel quel. |
| `shared/config.ts` centralisé | Gardé comme principe, contenu réécrit (armes, classes, paliers, bâtiments, événements). |
| `sim/spatial.ts` (grille dynamique) | Gardé : proximité unités, projectiles, IA. |
| `World` pur, pas fixe 30 Hz, `step()`, `setInput()`, `checkInvariants()`, `hash()`, `setAIControl()` | Gardé ; le World devient un orchestrateur de systèmes (mouvement, combat, hacking, évolution, bâtiments, événements). |
| Interpolation `px/py` + rendu Canvas 2D + sprites cuits + FX en pool | Gardé et étendu (rotation, tourelles, projectiles, décalques). |
| Écrans (`App`), stockage, sons procéduraux, i18n | Gardés et étendus. |
| Tests node:test + e2e Playwright | Gardés ; migrés vers les nouvelles règles. |

## Hypothèses obsolètes
- Arène carrée ouverte « circuit » → **ville** : rues, bâtiments solides, ruelles, places, props.
- Conversion par simple contact + crash de cœur par contact → **hack dédié** (canalisé, interruptible) + **combat à distance** (PV, projectiles).
- Formation tournesol unique → **formations par classe** et par mode (exploration/offensive/défensive/repli).
- Types SPEED/SHIELD/MAGNET → **classes** Worker/Soldier/Hacker/Guardian/Medic (+ Golden) ; migration : BOT-01→Worker, SHIELD→Guardian, MAGNET→Hacker (bonus de hack), SPEED→retiré (vitesse portée par le palier Scout).
- Joystick unique portrait → **twin-stick paysage** + 3 boutons contextuels.
- Match 3 min / 4 joueurs → **5 min / 5 commandants**.

## Changements d'architecture
```
src/sim/map.ts        ville déterministe : rues, blocs, bâtiments (hauteur), props, zones, spawns
src/sim/collision.ts  grille statique de rectangles : collision cercle, ligne de vue, raycast projectile
src/sim/nav.ts        grille de navigation auto-générée, A*, champs de flux (followers)
src/sim/formation.ts  formations par classe + mode
src/sim/combat.ts     armes, projectiles poolés, dégâts, mort, boucliers, tirs autonomes
src/sim/hacking.ts    hack canalisé, difficulté, interruption, chaînes
src/sim/evolution.ts  paliers avec hystérésis
src/sim/buildings.ts  capture générique + récompenses (usine, centrale, réparation)
src/sim/events.ts     gestionnaire d'événements (annonce → compte à rebours → actif → récompense/expiration)
src/sim/snapshot.ts   état sérialisable pour le futur serveur
src/ai/commander-ai.ts IA utilitaire à 5 personnalités, A* sur la navgrid
```
Entrée joueur étendue : `{mx,my, ax,ay, fire, hack, shield, dash}` validée par `World.setInput`.

## Ordre d'exécution
2A ville + collisions + nav + caméra + twin-stick + minimap + sprites → 2B combat → 2C hack/classes/évolution/formations → 2D bâtiments/événements/IA → 2E tests, perf mesurée, polish, docs.
Chaque jalon : typecheck + tests + build + captures inspectées + commit.
