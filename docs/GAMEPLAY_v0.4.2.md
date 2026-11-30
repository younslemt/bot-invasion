# BOT INVASION v0.4.2 — Équilibrage et prise en main

Branche `feature/v0.4.2-gameplay-balancing`. **Non déployé** : la production (v0.4.1) reste inchangée jusqu'à votre validation.

## 1. Audit — pourquoi les IA étaient trop fortes

Les règles du jeu (PV, dégâts, énergie, portées, temps de piratage) étaient déjà **identiques** pour les humains et les IA. La difficulté venait de **l'exécution** des IA, impossible à égaler au pouce sur un téléphone :

| Facteur | v0.4.1 | Effet pour un débutant |
|---|---|---|
| Visée de l'IA | Anticipation **parfaite** de la vitesse de la cible (calcul exact du temps de vol), erreur ±0,08 rad (±4,6°) | Les tirs de l'IA touchent presque toujours un joueur qui bouge ; un humain sur écran tactile ne peut pas anticiper ainsi |
| Réaction | 0,25 s avant de tirer sur une nouvelle cible, nouvelle cible choisie toutes les 133 ms | Réflexes surhumains |
| Décisions | Toutes les 0,3 s, aucune erreur | Aucune hésitation, toujours le meilleur plan |
| Piratage de l'IA | Visée exacte sur la cible voulue au moment de l'appui | Les humains devaient viser précisément pour choisir leur cible |
| Bouclier réflexe | Déclenché dès que l'IA se fait pirater (≥ 30 % de progression) | Les premiers piratages du joueur échouaient souvent |
| Début de partie | Aucune protection ; les IA ciblent le commandant le plus faible (souvent le débutant) | Premières morts en moins d'une minute |
| Robots disponibles | Répartition aléatoire sur toute la ville | Le débutant cherche ses premiers robots |
| Perception | 650–900 px selon l'objectif (pas d'omniscience, déjà correct) | — |
| Vitesse, PV, dégâts, énergie, paliers | Identiques pour tous | **Pas la cause** : non modifiés |

Mesure de référence (simulation, `scripts/balance-legacy.mts`, 10 graines) : avec l'IA v0.4.1, un joueur simulé débutant ne gagne **aucun** match, meurt 3,4 fois par partie et perd 161 PV dans les 30 premières secondes.

## 2. Ce qui change

### Quatre difficultés (solo et salles privées)
Elles ne modifient **que la prise de décision et l'exécution** des IA — jamais les PV, dégâts ou règles (vérifié par un test sur la liste des paramètres).

| | RECRUE (défaut) | COMMANDANT | TITAN | OMEGA |
|---|---|---|---|---|
| Cadence de décision | ×2,0 (0,6 s) | ×1,3 | ×1,0 | ×0,8 |
| Réaction avant de tirer | 0,85 s | 0,4 s | 0,28 s | 0,18 s |
| Erreur de visée | ±0,34 rad | ±0,15 | ±0,09 | ±0,05 |
| Anticipation des cibles mobiles | aucune | 50 % | 85 % | 100 % |
| Agressivité (poids du combat) | ×0,45 | ×0,9 | ×1,15 | ×1,3 |
| Fréquence de piratage | ×0,5 | ×0,9 | ×1,1 | ×1,25 |
| N'attaque que si plus fort de | +45 % | +10 % | −5 % | −12 % |
| Perception | ×0,75 | ×0,9 | ×1,0 | ×1,1 |
| Erreurs tactiques (2e meilleur plan) | 25 % | 10 % | 3 % | 0 % |
| Protection de départ | 30 s | 10 s | — | — |
| Intérêt pour les humains | ×0,5 | ×0,85 | ×1 | ×1 |
| Réflexe bouclier | 35 % | 70 % | 90 % | 100 % |
| Pression coordonnée sur le leader | — | — | +35 % | +50 % |
| Robots neutres posés devant le joueur | 10 | 4 | — | — |

- **Protection de départ** : pendant 30 s en RECRUE, aucune IA (ni son commandant, ni ses robots) n'attaque ni ne pirate un joueur humain… **sauf s'il l'attaque d'abord** (riposte autorisée pendant 4 s). Les IA continuent de se battre entre elles.
- **TITAN / OMEGA** : les IA convergent sur le leader (humain ou IA), visent mieux, anticipent, réagissent vite, piratent davantage et capturent les bâtiments.
- **Multijoueur public** : toujours COMMANDANT, imposé par le serveur. Les salles privées affichent la difficulté choisie par l'hôte. Le Défi du jour utilise toujours COMMANDANT (même partie pour tout le monde).
- Aucune règle n'est modifiée en cachette pour les humains : la protection, l'aide à la visée et les robots de départ sont des règles visibles, les mêmes pour chaque place humaine.

### Les 60 premières secondes
10 robots neutres devant le joueur en RECRUE → premières recrues en quelques secondes ; 30 s de protection ; première confrontation progressive (les IA restent prudentes : +45 % de supériorité exigée). Rien ne garantit la victoire.

### Commandes mobiles
- **Aide à la visée douce** (réglage, activée par défaut sur écran tactile, désactivée à la souris) : dans un cône de ±14° autour de la visée, le tir se courbe de 65 % vers l'ennemi visible le plus proche. Elle ne tire jamais seule et n'atteint rien hors du cône. **Même règle pour tous les humains qui l'activent**, appliquée par le serveur en ligne (bit d'entrée, rejouée à l'identique dans les replays).
- **Piratage sans viser** : si le joueur n'a pas visé depuis 0,4 s (pouce sur le bouton HACK seulement), le robot choisi est le plus proche et le plus abîmé — plus besoin de précision.
- Joysticks : flottants, zone morte 10 %, accélération exponentielle (~80 ms pour 63 % de la vitesse) — jugés corrects, non modifiés. Les recharges des boutons étaient déjà affichées.

### Satisfaction du piratage
- Les robots piratables à portée et en ligne de vue sont **entourés** ; celui que HACK prendra porte un **réticule animé** et le symbole ⌁.
- Le cercle de portée se renforce dès qu'une cible existe ; le **bouton HACK pulse**.
- Les robots abîmés étaient déjà plus rapides à pirater (jusqu'à −55 % de temps) ; leur priorité de ciblage augmente encore.
- Retour de succès inchangé (onde, éclats, texte « PIRATÉ ×N », son, vibration), coût/portée/recharge/interruption inchangés (le piratage reste plus rentable que la destruction : un robot volé change de camp).

### Prise en main contextuelle
Une pastille en haut de l'écran, une étape à la fois, qui avance dès que le joueur l'a réellement fait : DÉPLACE-TOI → RECRUTE TON PREMIER ROBOT → CONSTRUIS TON ARMÉE (5) → VISE ET TIRE → PIRATE UN ROBOT ENNEMI → CAPTURE UN BÂTIMENT → DOMINE LA VILLE. Bouton PASSER, progression mémorisée d'un match à l'autre, aucune pause, aucune fenêtre.

### Inchangé volontairement
Évolutions, armes, formations, tirs autonomes, carte, densité de robots, durée de 3 min, montée en tension (assaut final à 45 s, Surcharge à 15 s) : les mesures n'indiquent pas de besoin. Les grosses armées gardent tous leurs avantages.

## 3. Résultats mesurés (SIMULATION, pas des joueurs humains)

Détail complet : [balance-sim-v0.4.2.md](balance-sim-v0.4.2.md) (120 matchs de 3 min) et [balance-sim-legacy.md](balance-sim-legacy.md) (30 matchs).

| Adversaires | Joueur simulé | Victoires | Rang moyen | Morts / match | Armée à 60 s | Dégâts subis 0–30 s |
|---|---|---|---|---|---|---|
| **v0.4.1 (avant)** | débutant | 0 % | 3,40 | 3,40 | 14,9 | 161 |
| **RECRUE** | débutant | 20 % | 2,90 | 1,60 | 30,2 | 40 |
| COMMANDANT | débutant | 20 % | 3,00 | 2,70 | 17,0 | 84 |
| TITAN | débutant | 0 % | 3,40 | 3,80 | 13,7 | 153 |
| OMEGA | débutant | 10 % | 3,60 | 4,10 | 16,9 | 163 |
| RECRUE | confirmé | 40 % | 2,00 | 0,30 | 29,3 | 30 |
| OMEGA | confirmé | 10 % | 3,60 | 2,70 | 22,2 | 145 |

Lecture :
- En RECRUE, un débutant simulé meurt **2 fois moins** qu'avant, subit **4 fois moins** de dégâts au départ et a **deux fois plus** de robots à 1 minute (100 % des parties ≥ 5 robots à 60 s).
- Morts et dégâts augmentent de RECRUE à OMEGA pour chaque niveau de joueur ; les victoires sont plus bruitées (10 graines par case) et le classement final dépend aussi des combats entre IA.
- Les IA ne s'acharnent pas sur l'humain : en COMMANDANT, la part de leurs destructions qui visent le joueur reste proche de la part « neutre » de 25 % (test automatisé < 45 %).
- Limites : 10 graines par case (écart des taux de victoire ±15 points environ) ; le joueur simulé n'est qu'une approximation d'un humain. Le vrai juge reste vos tests sur téléphone.

## 4. Tests
- 75 tests automatiques (dont 9 nouveaux : profils, protection de départ et riposte, robots de départ, ordre des difficultés en simulation, non-focalisation sur l'humain, aide à la visée, replays exacts avec difficulté + aide, étapes de prise en main, protocole des salles privées).
- Navigateur : suites solo, en ligne (2 navigateurs), virale, bêta + nouvelle suite `e2e:gameplay` (14 contrôles, captures `docs/screenshots/v042-*.png`).
