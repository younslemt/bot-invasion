# BALANCING — valeurs initiales

Toutes les valeurs vivent dans `src/shared/config.ts` (objet `CONFIG`). Unités : pixels-monde, secondes, points d'énergie. Arène 2200 × 2200.

| Paramètre | Valeur | Pourquoi |
|---|---|---|
| Tick de simulation | 30 Hz | Cadence typique d'un serveur temps réel ; le client interpole à 60+ FPS. |
| Durée de match | 180 s (+3 s de décompte) | Cible 3–5 min. |
| Vitesse cœur | 235 px/s | Traverser l'arène ≈ 9 s : interaction fréquente, pas de camping. |
| Ralentissement par suiveur | 0,35 % (max 30 %) | Les gros réseaux deviennent chassables. |
| Rayon de connexion | 64 (+8/MAGNET, max +40) | Généreux : recruter doit être immédiat et satisfaisant. |
| Temps de connexion | 0,3 s (×0,55 à ×1 selon taille relative) | Rattrapage des petits. |
| Portée d'infection | 49 (rayon cœur + robot + 22) | Il faut vraiment « toucher ». |
| Temps d'infection | 0,55 s (×2,2 sur SHIELD) | Assez long pour réagir avec le bouclier. |
| Coût conversion | 12 ⚡ | ~8 conversions sur une jauge pleine. |
| Immunité après conversion | 3 s | Pas de ping-pong. |
| Chaîne | 2 directs, 3 max, 8 ⚡/robot, portée 62, recharge 2 s | Moments spectaculaires sans effacement total. |
| Crash | avantage ≥ 3 suiveurs, contact 1,1 s | Punir l'imprudence, pas l'égalité. |
| Réapparition | 3 s + 3 s de bouclier | Pas d'exclusion du match. |
| Énergie | max 100, départ 60, +5/s, +22/s sur pad | Les pads deviennent des points stratégiques. |
| Bouclier | 35 ⚡, 2,5 s, recharge 9 s | Défense décisive mais rare. |
| Turbo | 20 ⚡, ×1,55, 2 s, recharge 6 s | Fuite ou poursuite. |
| Neutres | 58 au départ, cible 62 (88 en frénésie), 2,5/s (5/s en frénésie) | Toujours de quoi faire. |
| Plafond robots | 320 (24 réservés aux événements) | Lisibilité + performance. |
| Raretés | BOT-01 80 %, SPEED 8 %, SHIELD 6 %, MAGNET 6 % | Rares visibles mais pas omniprésents. |
| Événements | 1er à 25 s, puis 28–38 s, préavis 3 s | ~4 événements par partie. |

## Mesures (simulations IA vs IA, 6 seeds, 180 s)
- Toutes les parties se terminent avec un état valide à chaque tick vérifié.
- Les 4 IA recrutent ; des conversions ont lieu dans chaque partie ; des crashes apparaissent dans la plupart.
- Exemple (seed 2) : scores finaux 131 / 117 / 35 / 25, 86 conversions, 19 chaînes, 4 crashes, 4 événements.
- Coût simulation mesuré : ~0,08 ms/tick (avec contrôles d'invariants) sur le conteneur de développement.

## À surveiller en playtest
- Les IA collectent efficacement : un débutant peut se sentir distancé → ajuster la difficulté IA (temps de réflexion, agressivité) si besoin.
- Le plafond de 320 robots est atteint vers 2 min : la fin de partie devient surtout du vol/crash. Vérifier que c'est fun, sinon recycler des neutres.
- Fréquence des crashes : si trop punitive, passer l'avantage requis de 3 à 5.
