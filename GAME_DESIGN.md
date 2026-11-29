# GAME DESIGN — BOT INVASION (v0.1)

## Fantasme central
Commencer seul. Construire un réseau. Devenir une armée. Conquérir l'arène.

## Version la plus simple qui soit fun (choix Sprint 0)
Un seul verbe actif : **se déplacer**. Tout le reste découle du contact :
- toucher un robot gris = le connecter ;
- toucher un robot ennemi = le convertir ;
- toucher un cœur plus petit = le crasher.

Deux boutons seulement (Bouclier, Turbo), une jauge (énergie), un chiffre qui compte (taille du réseau). Pas de tutoriel obligatoire : 4 indices courts s'affichent pendant la toute première partie.

## Boucle de jeu
Explorer → Connecter → Grandir → Attaquer → Convertir → Défendre → Conquérir (3 min).

## Entités
| Entité | Rôle |
|---|---|
| Cœur (core) | Le robot du joueur. Seul il connecte, infecte et crashe. |
| Suiveurs | Robots connectés, rangés en formation « tournesol » autour du cœur, reliés par des lignes d'énergie animées (arbre parent/enfant). |
| Neutres | Robots gris qui errent ; apparaissent sur des « sockets ». |
| Pads d'énergie | 5 zones (centre + 4 coins) : recharge rapide. |
| Puces (obstacles) | Bloquent cœurs et neutres, créent des couloirs. |
| Nœuds d'événement | Lieux où se produisent les événements aléatoires. |

## Règles
- **Connexion** : un neutre dans le rayon (64) du cœur le plus proche est connecté en 0,3 s. Les petits réseaux connectent jusqu'à ~1,8× plus vite (rattrapage).
- **Conversion** : le cœur touche un suiveur ennemi (portée 49) pendant 0,55 s → le robot change de camp. Coût 12 ⚡. Sans énergie : impossible. Le robot converti est immunisé 3 s (pas de ping-pong).
- **Réaction en chaîne** : la conversion peut entraîner jusqu'à 2 enfants directs dans l'arbre, 3 robots maximum, s'ils sont à moins de 62 du robot converti. Chaque robot chaîné coûte 8 ⚡ ; sans énergie il est seulement déconnecté (neutre étourdi). Les SHIELD ne propagent jamais. Recharge de chaîne : 2 s. → Jamais de destruction d'un gros réseau en une action.
- **Crash de cœur** : un cœur ayant ≥ 3 suiveurs de plus touche un cœur adverse 1,1 s → le réseau de la victime se disperse en neutres étourdis (1 s, récupérables par tous). Réapparition après 3 s sur le point le plus éloigné des ennemis, avec 3 s de bouclier.
- **Bouclier** : 35 ⚡, 2,5 s (+0,2 s par SHIELD, max +1 s), recharge 9 s. Protège tout le réseau contre conversion et crash. Pendant le bouclier, on ne peut pas attaquer.
- **Turbo** : 20 ⚡, ×1,55 vitesse et ×2 vitesse de connexion pendant 2 s, recharge 6 s.
- **Énergie** : 0–100, +5/s, +22/s sur un pad. Ne peut jamais être négative (vérifié par tests).
- **Taille** : chaque suiveur ralentit le cœur de 0,35 % (max −30 %) → les gros sont chassables.

## Types de robots (MVP : 4)
| Type | Rareté | Effet |
|---|---|---|
| BOT-01 | Commun | Standard. |
| SPEED | Rare | +2,5 % vitesse du cœur (max +15 %). |
| SHIELD | Rare | 2,2× plus long à infecter, bloque les chaînes, prolonge le bouclier. |
| MAGNET | Rare | +8 rayon de connexion (max +40). |

Feuille de route (affichés « Bientôt » dans la Collection) : VIRUS, HEALER, GHOST, BOMB, CHAOS, OVERLORD.

## Événements d'arène (aléatoire contrôlé, seedé)
Premier à 25 s, puis toutes les 28–38 s, annoncés 3 s à l'avance (bannière + son + marqueur sur la carte et la minimap) :
- **Migration** : 14 neutres jaillissent d'un nœud.
- **Surtension** : régénération d'énergie ×2,5 pendant 8 s.
- **Largage rare** : 4 robots SPEED/SHIELD/MAGNET.

Le nœud est tiré avec un poids croissant avec la distance au leader : les événements ne nourrissent pas systématiquement le plus fort. Aucun événement dans les 12 dernières secondes.

## Mécaniques de comeback
1. Connexion plus rapide pour les petits réseaux.
2. Ralentissement des gros réseaux.
3. Apparition des neutres pondérée loin du leader et jamais collée à un cœur.
4. Les bords d'un gros réseau sont loin de son cœur : un petit joueur peut y voler des robots.
5. Crash = dispersion (pas transfert) : tout le monde peut récupérer.
6. **Frénésie finale** : 30 dernières secondes, apparition ×2 et population cible plus haute.

## Score et victoire (Conquête)
Score = robots actifs contrôlés (suiveurs + cœur s'il est en vie). Départage transparent : robots actifs › réseau max atteint › conversions › captures › ordre d'entrée. Écran de fin : réseau final, réseau max, robots capturés, ennemis convertis, défenses réussies, meilleure chaîne, XP gagnée.

## Critères d'acceptation Sprint 1 (et statut)
| Critère | Statut |
|---|---|
| Le joueur déplace son robot au doigt et au clavier | ✅ testé (e2e tactile réel via CDP + clavier) |
| Les neutres rejoignent automatiquement le réseau | ✅ testé |
| Le réseau suit et s'affiche avec lignes d'énergie | ✅ visuel vérifié (captures) |
| 3 IA adverses jouent une partie complète | ✅ testé (6 seeds + e2e) |
| Minuteur, score, classement en direct | ✅ |
| Écran de résultats avec stats et récompenses | ✅ testé e2e |
| Partie de 3 min jouable du début à la fin sans erreur | ✅ (e2e sur parties raccourcies + simulations complètes) |
| 60 FPS sur smartphone courant | ⏳ **non mesuré sur appareil réel** |
