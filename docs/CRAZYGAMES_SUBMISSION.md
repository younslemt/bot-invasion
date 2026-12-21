# BOT INVASION — dossier CrazyGames Basic Launch (v0.5.1-beta)

Préparé le 21/12/2026. Soumissions CrazyGames rouvertes le 10/01/2027. Version Railway en production non modifiée (toujours v0.5.0, commit b04b151).

## 1. Fichier à importer

`bot-invasion-crazygames.zip` : un seul fichier `index.html` (≈ 0,33 Mo), chemins relatifs, aucun fichier externe.
Construit par `npm run build:portal` depuis la branche `feature/v0.5.0-commercial`.

## 2. Réponses aux champs du formulaire

| Champ | Réponse |
| --- | --- |
| Game engine | Other / custom HTML5 (TypeScript + Canvas 2D, no third-party engine) |
| Progress save | Yes, using the Data Module from the CrazyGames SDK |
| Mobile devices support | Yes — phones and tablets, landscape orientation |
| Online multiplayer | No (single-player against AI commanders) |
| Audio muting through CrazyGames SDK | Yes (`muteAudio` respected at start and on live changes) |
| Orientation | Landscape |
| Ads | None (no ad request in the build) |
| Chat | None |

## 3. Textes

- **Title:** BOT INVASION
- **Short description:** Lead a robot army, hack your rivals' robots and become the biggest swarm in the city.
- **Description:** Start with a lone commander and grow an army of robots. Recruit free robots, hack enemy units to steal them, capture buildings and race four AI commanders for the biggest army before the timer ends. Charge your MEGA PULSE by fighting and hacking, then blast the crowd. Grab mystery crates, jump through teleport portals and chase the Golden Robot in the final seconds. Level up to unlock new army colours, MEGA PULSE colours and ranks. Four difficulty levels, from relaxed Recruit to brutal Omega. 3-minute matches, instant rematch.
- **Controls (desktop):** WASD / arrow keys to move, mouse to aim, left click to fire, right click / Q / F to hack, Space = shield, Shift = dash, E = MEGA PULSE, Esc = pause.
- **Controls (mobile):** Left stick to move. FIRE button: tap to shoot the nearest enemy, hold for continuous fire, drag to aim. HACK steals the targeted robot. SHIELD, DASH and MEGA (when the gauge glows).
- **How to play:** Walk into grey robots to recruit them. Get close to an enemy robot and press HACK to steal it. A bigger army unlocks a stronger commander. Fill the MEGA gauge by fighting and hacking, then unleash the shockwave. The biggest army when the timer ends wins.

## 4. Vignettes et bande-annonce

| Fichier | Format |
| --- | --- |
| cover-landscape-1920x1080.png | 1920 x 1080 |
| cover-portrait-800x1200.png | 800 x 1200 |
| cover-square-800x800.png | 800 x 800 |
| preview-landscape-1920x1080.mp4 | 1920 x 1080, 17 s, H.264, sans son, 1re image = couverture |
| preview-portrait-1080x1620.mp4 | 1080 x 1620, 17 s, H.264, sans son, 1re image = couverture |

Images et vidéos tirées de vraies parties de la version CrazyGames (interface masquée), générées par `node scripts/kit.mjs`.

## 5. Vérification des exigences officielles (documentation consultée le 21/12/2026)

| Exigence | État |
| --- | --- |
| Taille initiale ≤ 20 Mo (éligibilité mobile), total ≤ 250 Mo, ≤ 1 500 fichiers | 0,33 Mo, 1 fichier |
| Chemins relatifs uniquement | Oui (fichier unique, aucun chemin absolu chargé) |
| Gameplay start (et stop) via le SDK | Oui, testé (démarrage, pause, résultats) ; pas d'appel lors d'un simple changement d'onglet |
| Type d'appareil via les infos système du SDK | Oui (boutons tactiles affichés selon `device.type`) |
| Langue : locale du SDK, anglais par défaut | Oui (anglais sauf locale française) |
| `user-select: none` avec préfixes sur `body` | Oui |
| Son iOS relancé sur `touchend` / `click` | Oui |
| Texte lisible ≥ 11 px à 800 x 450 | Oui (tailles CSS relevées à 11 px minimum) ; commandes testées à 800 x 450 |
| Physique indépendante du taux de rafraîchissement | Oui (simulation fixe à 30 ticks/s) |
| Pas de bouton plein écran maison, pas de promotion externe, pas de lien vers un autre site | Oui (mode en ligne, partages et installation retirés de la version portail) |
| Aucune publicité en Basic Launch | Oui (aucun appel publicitaire) |
| Données personnelles au-delà du SDK | Aucune (statistiques maison désactivées dans la version portail) |
| PEGI 12 | Robots stylisés, pas de sang ni de violence réaliste |
| Atterrissage en jeu | Nouveau joueur : partie RECRUE lancée directement avec le tutoriel ; ensuite 1 clic |

## 6. Résultats des tests (exécutés le 21/12/2026)

- 98 tests automatiques : 98 réussis.
- Navigateur (Chromium, émulation téléphone paysage et ordinateur) : 9 suites réussies — solo, en ligne, viral, bêta, gameplay, commandes (17/17), chaos (11/11), version portail (14/14), intégration SDK CrazyGames simulée (19/19).
- Le SDK réel n'est pas joignable depuis la machine de test : son intégration a été testée avec une doublure locale qui reproduit son interface publiée. À valider dans l'outil Preview de CrazyGames avant soumission.
- Aucun test sur téléphone physique n'a été fait.

## 7. Licences et droits des assets

| Élément | Origine | Droits |
| --- | --- | --- |
| Code du jeu | Écrit pour le projet (TypeScript) | Propriété du projet |
| Graphismes en jeu | Dessinés par le code (Canvas 2D), aucune image importée | Propriété du projet |
| Sons | Synthétisés en temps réel (Web Audio), aucun fichier audio | Propriété du projet |
| Polices en jeu | Polices système de l'appareil du joueur, aucune police intégrée | Pas de redistribution |
| Titre des vignettes | Rendu avec Anton (SIL Open Font License 1.1) | Usage commercial dans des images autorisé |
| Bibliothèques dans le jeu | Aucune (le module `ws` ne sert qu'au serveur, absent de la version portail) | — |
| Nom « BOT INVASION » | Un petit jeu PC homonyme existe sur itch.io | Risque de confusion faible ; un sous-titre peut être ajouté si CrazyGames le demande |

## 8. À faire par Younes le 10/01/2027

1. Importer le zip, ouvrir **Preview** et jouer une partie complète sur ordinateur et sur téléphone (QR code de l'outil Preview).
2. Faire jouer une partie complète par une autre personne (case obligatoire du formulaire).
3. Remplir les champs avec le tableau du point 2, coller les textes du point 3, déposer vignettes et vidéos.
