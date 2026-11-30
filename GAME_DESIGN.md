# GAME DESIGN — BOT INVASION (v0.4)

**Connect. Infect. Conquer.** · **One Bot. One Army. One Winner.**

## Nouveautés v0.4 (stratégie virale + AI Lab)
- **Matchs de 3 minutes** : assaut final à 45 s, puis **Surcharge** les 15 dernières secondes (hack 1,7× plus rapide, chaînes +2) → les dernières secondes peuvent tout renverser ; la compétence prime sur la taille (le hack reste plus lent pour les grosses armées).
- **Boucles virales** : défi par lien (sans installation), **Revanche** en un bouton, salles créateur 2–8 places, **Meilleurs moments** (clips verticaux 9:16 de ~13 s générés sur l'appareil, prêts pour TikTok/Reels/Shorts), **Défi du jour** (même carte, mêmes IA, même objectif pour tous ; 7 objectifs en rotation ; score partageable).
- **AI Lab / AI Academy** : concevoir, évaluer et améliorer un agent IA (voir [docs/AI_ACADEMY.md](docs/AI_ACADEMY.md)). Les agents personnalisés n'entrent jamais dans les matchs entre humains.
- **Bots identifiés** : 🤖 dans le lobby, en jeu et sur le podium.
- **Monétisation (principes, non implémentée)** : free-to-play ; seuls des éléments **cosmétiques** pourront être vendus (skins, effets, pass de saison cosmétique, pubs récompensées cosmétiques). **Aucun avantage de jeu achetable**, jamais. Rien n'est développé avant validation du fun et de la rétention.

Stratégie détaillée : [docs/VIRAL_STRATEGY.md](docs/VIRAL_STRATEGY.md). Le reste de ce document (v0.2) reste valable sauf la durée de match.

## Fantasme
Petit robot → explorer la ville → recruter → voler les robots ennemis → affronter les commandants rivaux → devenir un seigneur de guerre mécanique → dominer la ville.

## Monde : « Neon District 7 » (3600 × 2600)
Grille de rues avec deux avenues principales (verticale x=1800, horizontales y=930 et y=1670), 12 îlots :
| Îlot | Contenu | Rôle tactique |
|---|---|---|
| Îlots denses (×2) | 4 immeubles autour d'une croix de **ruelles** de 86 px | Raccourcis, embuscades ; les gros commandants (OMEGA, rayon 28) y passent tout juste |
| Place « Neon Square » (×2, centre) | Jardinières (bloquent les tirs), barrières basses (bloquent le passage, pas les tirs), kiosques | Grande zone de combat ouverte, terminal du Casse de données |
| Cour industrielle | Complexe en L + annexe | Point d'étranglement à 2 entrées |
| Parking + laboratoire abandonné | Rangées de voitures | Couverture mobile |
| Installations stratégiques (×6) | Usine A/B, Centrale Nord/Sud, Atelier Ouest/Est, avec **cour de capture** | Objectifs |
Plus : 4 bornes d'énergie aux carrefours secondaires, 32 points d'apparition de robots neutres le long des rues, 8 points d'apparition de commandants, 9 emplacements d'événements, mobilier urbain (caisses, conteneurs, barrières).

## Contrôles (paysage, deux pouces)
Stick gauche flottant analogique = déplacement 360° ; stick droit flottant = visée, **tir automatique** au-delà d'un seuil configurable ; 3 boutons contextuels HACK / BOUCLIER / DASH. Le recrutement reste automatique. Multi-touch réel (identifiants de pointeur).

## Combat
| Arme | Dégâts | Cadence | Particularité | Accès |
|---|---|---|---|---|
| Pulse | 14 | 0,30 s | fiable | SCOUT, HUNTER |
| Twin | 2×12 | 0,28 s | deux canons parallèles | COMMANDER, WARLORD |
| Tri | 3×11 | 0,26 s | éventail | OVERLORD+ |
| Heavy | 42 | 0,80 s | zone 60 px | TITAN+ (2ᵉ arme), largage |
| Rapid | 7 | 0,09 s | dispersion | largage |
| EMP | 5 | 1,1 s | **désactive** 1,6 s dans 90 px, coupe les liens réseau, annule un hack | OMEGA, largage |
| Unit blaster | 6 | 0,85 s | soldats et escortes armées | autonome |
Projectiles réels (vitesse, portée, durée de vie) bloqués par bâtiments et caisses ; tir ami désactivé ; les neutres ne sont jamais touchés. Bouclier = toute l'armée invulnérable 2,5 s. Guardians : −15 % de dégâts par Guardian proche (max −45 %). Commandant détruit → **la moitié** de l'armée se disperse en neutres étourdis, réapparition 4 s plus tard au point le plus sûr avec 3 s de bouclier ; l'armée restante tient sa position puis rejoint le commandant.

## Hack (identité du jeu)
1. Cible ennemie valide (portée 240 + bonus de palier, **ligne de vue**, pas immunisée, propriétaire non protégé par un bouclier ; priorité : dans l'axe de visée, proche, abîmée). 2. 40 % du coût (16 ⚡) payé au début, 60 % à la réussite. 3. Canalisation visible (éclair + anneau de progression au-dessus de la cible). 4. Pendant le hack : vitesse ×0,55, pas de tir. 5. Chaque dégât reçu fait reculer la progression ; perte de portée/vue > 0,4 s = annulation ; bouclier adverse = annulation + « défense réussie ». 6. Succès : changement de propriétaire, nouvelle couleur, place dans la formation, **immunité 4 s**.

Durée = 1,0 s × classe (Worker 1 / Soldier 1,25 / Hacker 1,15 / Medic 1,1 / Guardian 1,8) × santé (0,45 à 1) × (1 + Guardians adverses proches) × (1 + taille du réseau adverse, max +35 %) × EMP (0,6) ÷ (puissance de hack du palier × (1 + 15 % par Hacker allié proche, max +60 %)). Aucun hasard : la préparation décide.

**Chaîne** : le robot hacké peut entraîner jusqu'à 2 robots reliés directement à lui dans le réseau, 3 au total (+1 à +3 selon le palier), à moins de 80 px, 8 ⚡ par robot (sinon simplement déconnectés), jamais les Guardians, recharge 3 s.

## Classes
| Classe | PV | Rôle | Formation |
|---|---|---|---|
| Worker | 30 | Recrue de base ; armée en escorte à partir de COMMANDER | Coin arrière |
| Soldier | 42 | Tir autonome ; cible prioritaire = commandant qui vous hacke | Arc avant (avancé en mode offensif) |
| Hacker | 28 | Accélère vos hacks | Flancs |
| Guardian | 75 | Réduit dégâts et hacks autour de lui, rallonge le bouclier | Anneau serré autour du commandant |
| Medic | 32 | Répare l'allié le plus abîmé (7 PV/s) | Arrière, protégé |
| Golden | 160 | Élite d'événement, canon lourd ; uniquement par hack | Coin arrière |
Migration Sprint 1 : BOT-01→Worker, SHIELD→Guardian, MAGNET→Hacker (rôle de soutien), SPEED→supprimé (vitesse portée par le palier SCOUT).

**Formations automatiques** : exploration (cap = déplacement, coin étiré), offensive (tir ou hack récents : soldats en avant), défensive (bouclier ou PV bas : formation resserrée ×0,72), repli (PV bas + recul : soldats et Guardians en arrière-garde face à l'ennemi). Les suiveurs contournent les bâtiments via un champ de flux ; un suiveur bloqué loin plus de 6 s rejoint son commandant.

## Évolution (8 paliers, hystérésis 2 robots + 1,5 s)
| Palier | Robots | PV | Vitesse | Armes | Hack | Bonus |
|---|---|---|---|---|---|---|
| SCOUT | 0–4 | 100 | ×1,10 | Pulse | ×1,00 | agile |
| HUNTER | 5–9 | 120 | ×1,05 | Pulse +15 % | ×1,05 | blindage 5 % |
| COMMANDER | 10–19 | 145 | ×1,00 | Twin | ×1,15 | 3 escortes armées |
| WARLORD | 20–34 | 170 | ×0,97 | Twin | ×1,35 | chaîne +1, 5 escortes |
| OVERLORD | 35–49 | 195 | ×0,94 | Tri | ×1,45 | blindage 16 %, 7 escortes |
| TITAN | 50–74 | 220 | ×0,90 | Tri + Heavy | ×1,55 | chaîne +2 |
| COLOSSUS | 75–99 | 245 | ×0,86 | Tri + Heavy | ×1,65 | 11 escortes |
| OMEGA | 100+ | 270 | ×0,82 | Tri + Heavy + EMP | ×1,80 | chaîne +3, halo |
Progression linéaire (pas d'exponentielle). Chaque palier a son propre châssis (plaques d'épaules, ailerons, nombre de canons, canon lourd, halo) et une animation + son d'évolution ; rétrogradation annoncée.

## Bâtiments stratégiques
Zone de capture de 120 px, 4 s pour un commandant seul (jusqu'à +50 % avec son armée autour), **contestée = gelée**, bâtiment adverse d'abord neutralisé (2,5 s). Récompenses : **Usine** = 1 robot toutes les 7 s (×2 en assaut final, plafond 140), **Centrale** = +4 ⚡/s partout, **Atelier** = 14 PV/s aux unités dans 190 px. Les récompenses distantes évitent le camping ; l'atelier impose une présence.

## Événements chronométrés (annonce 6 s → actif → récompense ou expiration)
| Événement | Lieu | Récompense |
|---|---|---|
| Largage | loin du leader | 1ᵉʳ commandant sur la caisse : Rapid / Heavy / EMP pendant 40 s |
| Robot doré | loin du leader | Golden à **hacker** (2,6 s) + 2 Workers + énergie pleine |
| Casse de données | terminal de la place | tenir seul 6 s : +6 robots + énergie pleine |
| Ruée d'énergie | une centrale | +30 ⚡/s dans la zone, capture ×2 |
| Chasse à la prime | le leader (si +6 robots d'avance) | abattre la cible : +6 robots ; survivre : +3 |
| Assaut final | 60 dernières s | usines ×2, apparitions ×2, alertes, compte à rebours sonore 10 s |
Calendrier et lieux seedés ; aucun événement dans les 20 dernières secondes ; aucun n'élimine un joueur.

## Match
3 min (v0.4 ; 5 min auparavant), 5 commandants (2 à 8 supportés). Phases émergentes : exploration (recrutement), expansion (bâtiments, paliers), conflit (zones, événements), domination (hauts paliers vs embuscades), assaut final. Victoire : plus grande armée active ; départage : armée max › vols › recrues. Écran de fin : armée finale, recrutés, volés, détruits, bâtiments, événements, palier max, commandants abattus, classement.

## IA
Utilitaire, 5 personnalités (Agressif, Opportuniste, Expansionniste, Défenseur, Hacker). Critères : taille/composition d'armée, PV, énergie, menaces (puissance relative), ligne de vue, temps restant, objectifs. Déplacement A* sur la grille de navigation, visée avec avance et erreur, délai de réaction 0,25 s, bouclier sur hack subi, dash de fuite. **Mêmes entrées qu'un humain.**

## Critères d'acceptation (§22) — voir PROGRESS.md pour le détail.
