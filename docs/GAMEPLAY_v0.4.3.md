# BOT INVASION v0.4.3 — Combat mobile et chaos

Branche `feature/v0.4.3-mobile-combat-chaos`. **Non déployé** : la production (v0.4.2) reste inchangée jusqu'à votre validation.

Légende : **[implémenté + testé]** = code livré et couvert par un test automatique exécuté · **[implémenté]** = livré, vérifié à l'écran ou indirectement · **[proposé]** = non fait, piste pour la suite.

## 1. Phase A — Bouton FEU et disposition mobile

| Élément | Statut | Comportement |
|---|---|---|
| Bouton FEU (116 px, 104 px sur petits écrans), en bas à droite sous le pouce | implémenté + testé | Appui court = un tir sur l'ennemi valide le plus proche ; maintien = tir continu avec ciblage assisté ; glisser depuis FEU (> 22 px) = direction manuelle ; relâcher = arrêt |
| Ciblage assisté | implémenté + testé | Décidé **par le serveur** : ennemi visible, à portée de l'arme, **ligne de vue obligatoire** (jamais à travers un bâtiment). Priorité : proche, commandant, blessé, et on garde la cible courante (pas de saut de cible permanent). Jamais pour les IA (elles visent avec leurs propres règles de difficulté) |
| Déplacement + tir simultanés | implémenté + testé | Chaque doigt a son identifiant ; joystick et FEU indépendants (vérifié : déplacement vers l'ouest en tirant vers l'est, diagonale + tir) |
| HACK / BOUCLIER / DASH pendant le déplacement | implémenté + testé | Aucun bouton n'interrompt le joystick |
| Doigt annulé, perte de focus, onglet masqué | implémenté + testé | Tout est relâché, aucune commande bloquée ; pas de défilement de page |
| HUD | implémenté | Gauche : joystick. Droite : FEU + HACK / BOUCLIER / DASH en arc. Haut : armée, palier, PV/énergie, chrono, mini-carte. Marges des encoches respectées |
| Réglages | implémenté | Taille des commandes (80–130 %), opacité (40–100 %), aide à la visée (on/off) |
| Ordinateur | implémenté + testé | Bouton FEU masqué ; clic souris inchangé |

## 2. Phase B — Portails et caisses mystère

### Portails de téléportation [implémenté + testé]
- 2 paires par match, positions **tirées par la graine** parmi les points de route, loin des points de départ, ≥ 1 500 px entre les deux portails d'une paire. Même disposition pour tous (envoyée dans la configuration du match).
- Rester **1 s** dans le portail → le commandant **et toute son armée** apparaissent au portail lié. Chaque robot garde sa position relative dans la formation (limitée à 170 px), sur une case libre (**jamais dans un bâtiment**). Propriétaire, nombre et identité des robots conservés (test : 80 robots, aucun créé, perdu ni dupliqué).
- Recharge **14 s** par joueur (anti-va-et-vient). Être touché pendant l'activation **remet le compteur à zéro** (pas de fuite gratuite en plein combat).
- Rendu : anneaux animés (violet / turquoise par paire), arc de progression, onde de départ et d'arrivée, liaison visible sur la mini-carte, notification « Téléporté avec ton armée ! », caméra recadrée.

### Caisses mystère [implémenté + testé]
Gagnées **uniquement en jouant** (on marche dessus). Aucun achat, aucune monnaie, aucun lien avec de l'argent réel.

| Rareté | Probabilité | Récompenses possibles (une au hasard) |
|---|---|---|
| Commune (gris) | 50 % | +2 robots · réparation 50 % PV · +60 énergie |
| Rare (bleu) | 30 % | Vitesse +20 % (10 s) · piratage accéléré (14 s) · bouclier gratuit 3 s · +4 robots |
| Épique (violet) | 15 % | Arme spéciale 15 s · onde IEM · escouade d'élite (soldat + gardien + médecin) · cadence de tir +40 % (12 s) |
| Légendaire (or) | 5 % | SURCADENCE (cadence + dégâts +20 % + vitesse, 12 s) · +6 robots |

- Apparaissent sur des points de route accessibles, de préférence loin des commandants et des autres caisses (exploration), 3 maximum en même temps, 35 s de durée de vie (clignotent avant de disparaître).
- **Exclusivité** : une caisse ne peut être prise qu'une fois ; si deux commandants arrivent dessus au même tick, le plus proche l'obtient (égalité → règle déterministe). Testé en local et à travers le vrai serveur WebSocket.
- Les caisses rares et plus prises par un adversaire sont annoncées dans le fil d'actualité.

## 3. Phase C — Robot doré, capsules, IEM

| Élément | Statut | Détail |
|---|---|---|
| Robot doré final | implémenté + testé | Dans les 30–45 dernières secondes, une course au Robot doré est **toujours** lancée (annonce à tous, marqueur sur la mini-carte, compte à rebours de capture visible, plusieurs joueurs peuvent se le disputer). Les événements ordinaires qui tomberaient dessus sont reportés |
| Pouvoir du Robot doré capturé | implémenté + testé | Petite onde IEM toutes les 10 s autour de lui (150 px, 1,5 s d'étourdissement) — utile mais pas décisive |
| Capsules d'évolution | implémenté + testé | Une capsule = un bonus temporaire au hasard : cadence, piratage, bouclier renforcé (durée ×1,6), vitesse, dégâts. Durée restante affichée en puce dans le HUD. **Ne changent jamais le palier** (l'évolution reste liée à la taille de l'armée) |
| Bonus IEM ramassable | implémenté + testé | À partir de 45 s. Étourdit 2,5 s les robots ennemis dans 230 px — **pas les commandants** — et ouvre une fenêtre de piratage. Robots touchés immunisés 8 s (pas de chaîne infinie). Joueurs sous bouclier épargnés |
| Pas de cumul | implémenté + testé | Un même bonus reçu deux fois rafraîchit la durée (la plus longue), il ne se multiplie jamais |

### Directeur d'événements [implémenté + testé]
| Règle du brief | Mesuré (48 matchs simulés) |
|---|---|
| 1er objet entre 15 et 25 s | médiane 21,4 s (15,3 – 23,8) |
| Une caisse toutes les 20–35 s | médiane 28,6 s (p10 21,6 – p90 34,4) |
| Événement majeur toutes les 45–75 s | 3,5 par match de 3 min, finale comprise |
| Objectif final dans les 30–45 dernières s | 24/24 matchs, annoncé à 44,5 s de la fin en moyenne |

Les positions ne dépendent pas du classement (ni aide au premier, ni punition) ; aucun objet ne désigne de vainqueur sans action.

## 4. IA

- Ramassent caisses, capsules et IEM selon leur valeur, la distance et leur difficulté (RECRUE ×0,45 : ne rafle pas tout ; OMEGA ×1,2 : priorise les objectifs).
- Utilisent les portails pour **fuir** (en retraite, portail proche, sortie loin de la menace) ou comme **raccourci** (trajet direct > 1 300 px et passage par le portail < 60 %).
- Profitent de leurs bonus (combat plus agressif avec cadence/dégâts, piratage plus fréquent avec piratage accéléré).
- Mêmes règles que les humains : elles doivent marcher sur l'objet, attendre l'activation, subir les recharges.
- Correctif découvert par les tests : en RECRUE, pendant la protection de départ, les IA ne s'approchent plus à moins de 520 px de l'armée du joueur (avant, une IA pouvait passer devant ses robots, se faire tirer dessus automatiquement et donc « riposter » légalement dès 13 s).

## 5. Multijoueur

- Le serveur valide tout : ramassage (proximité, exclusivité), activation et recharge des portails, durées des bonus, propriété des robots téléportés.
- Synchronisation : portails dans la configuration du match ; objets, bonus restants, activation de portail et recharge dans chaque instantané ; événements ramassage / téléportation / IEM envoyés à tous.
- Protocole rétrocompatible (bit d'entrée `autoAim` = 32, champs optionnels). Les replays restent déterministes.

## 6. Équilibrage (simulations, pas de tests humains)

Rapports complets : `docs/CHAOS_REPORT_v0.4.3.md` (IA contre IA, chaos ON/OFF, mêmes graines) et `docs/balance-sim-v0.4.3.md` (joueur simulé × difficulté).

- **La chance n'est pas décisive** : le joueur qui ramasse le plus d'objets gagne 8 % des matchs (hasard pur : 20 %), corrélation objets ↔ part d'armée finale r = −0,08. Les caisses profitent surtout aux joueurs en retard (49 objets sur 100 pris par les deux derniers, 12 par le leader du moment).
- Armée finale du vainqueur quasi identique avec ou sans chaos (112,6 contre 111,8 robots) : pas d'inflation.
- Rareté observée sur 110 caisses : 54,5 / 27,3 / 15,5 / 2,7 % (échantillon faible) ; le tirage lui-même est vérifié sur 40 000 tirages (écart < 1,2 point).
- Courbe de difficulté conservée (RECRUE la plus facile, OMEGA la plus dure) ; en RECRUE les dégâts subis dans les 30 premières secondes tombent à 0–3 PV.

## 7. Performances (mesurées sur la machine de développement)

| Mesure | Résultat |
|---|---|
| Simulation serveur, ms par tick (moyenne / p99) | 0,529 / 1,397 ms avec chaos contre 0,520 / 1,375 sans (budget 33 ms) |
| Test de charge local, 8 joueurs | CPU 14 % moy., 124 Mo, 30 ticks/s, 0 déconnexion |
| Test de charge local, 40 joueurs (8 salles) | CPU 43 % moy., 140 Mo, 30 ticks/s, RTT p95 22 ms, 40/40 matchs finis |
| Client (Chromium émulé, sans GPU) | 39–59 FPS affichés par le compteur de debug — **pas une mesure téléphone** |

Aucun test sur téléphone physique n'a été effectué.

## 8. Limites connues

- Pas de test sur appareil réel (iPhone/Android) : multi-touch vérifié en émulation Chromium (CDP).
- Équilibrage issu de simulations IA ; à confirmer par des parties humaines (surtout la valeur des portails et la fréquence des IEM).
- Le ciblage assisté choisit la cible côté serveur : en ligne, avec une forte latence, la tourelle peut pivoter avec ~1 ping de retard.
- Sons : réutilisation des effets existants (pas de nouveaux fichiers audio).
- Le fil d'actualité n'annonce que les caisses épiques et légendaires des adversaires (volontaire, pour éviter le bruit).

## 9. Pistes [proposé]
- Mode « classé » sans objets de chance pour les joueurs compétitifs.
- Indicateur directionnel en bord d'écran pour les caisses légendaires.
- Statistiques analytiques opt-in sur l'usage des portails et des caisses pour régler les valeurs avec de vrais joueurs.
