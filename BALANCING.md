# BALANCING (jalon 2)

Tout est dans `src/shared/config.ts`. Unités : px monde, secondes, ⚡, PV. Ville 3600 × 2600, simulation 30 Hz, match 300 s, 5 commandants.

## Valeurs clés
| Domaine | Valeur | Intention |
|---|---|---|
| Vitesse commandant | 225 px/s × palier (1,10 → 0,82) | Les petits fuient et contournent, les gros pèsent |
| Énergie | 100 max, départ 60, +5/s, +20/s sur borne, +4/s par centrale | Choix permanent tir / hack / bouclier / dash |
| Hack | 16 ⚡ (40 % au départ), 1,0 s de base, portée 240, immunité 4 s | Assez long pour être interrompu, assez court pour être tentant |
| Interférence | progression −1,4 × (dégâts / PV max du hacker) | Tirer sur un hacker le stoppe |
| Résistance réseau | +3,5 % par robot adverse à moins de 110 px de la cible (max +35 %) | Les bords d'une armée sont son point faible |
| Chaîne | 2 directs, 3 total (+0..3 par palier), 80 px, 8 ⚡/robot, recharge 3 s | Coups d'éclat sans effacer une armée |
| Bouclier | 30 ⚡, 2,5 s (+0,15 s / Guardian, max +1 s), recharge 10 s | Contre décisif au hack et au burst |
| Dash | 16 ⚡, 760 px/s pendant 0,2 s, recharge 3,5 s | Fuite / engagement |
| Mort du commandant | 40 % de l'armée dispersée, réapparition 4 s + 3 s de bouclier | Punitif sans éliminer |
| Récupération | 35 % des robots détruits redeviennent des neutres étourdis (50 % PV) | Le combat nourrit aussi le vainqueur local |
| Recrutement | 0,35 s, ×0,55 pour le plus petit, ×(1 + 0,6 % par robot, max +80 %) pour les grosses armées | Rattrapage, rendements décroissants |
| Paliers | 0/5/10/20/35/50/75/100 robots, PV 100 → 270 (+10 à +20 % par palier), hystérésis 2 robots + 1,5 s | Croissance linéaire, pas de clignotement |
| Bâtiments | capture 4 s (jusqu'à −33 % avec l'armée), neutralisation 2,5 s, usine 1 robot/7 s, centrale +4 ⚡/s, atelier 14 PV/s | Objectifs qui rapportent sans camper |
| Événements | 1ᵉʳ à 30 s, puis 30–40 s (×0,6 en assaut final), annonce 6 s, aucun dans les 20 dernières s | ~5 moments d'urgence par match |
| Neutres | 80 au départ, cible 85 (110 en assaut final), 2,4/s (4,5/s), plafond 420 unités | Toujours de quoi recruter |

## Mesures (8 matchs IA contre IA, 5 minutes, graines 101–108, après réglage)
- Victoires par personnalité : Agressif 3, Défenseur 3, Expansionniste 1, Hacker 1, Opportuniste 0 (avant réglage : Expansionniste 6 sur 8).
- Armée du vainqueur : 130–191 (médiane ~160) ; dernier : 0–12.
- Par match : ~77 robots volés, ~31 captures de bâtiment, ~3,5 événements remportés, ~3,5 morts par commandant ; le palier OMEGA est atteint dans chaque match.
- Coût simulation (Node) : ~0,6 ms/tick en moyenne, pire tick ~6 ms ; scénario de stress (≈230–280 unités, ~35 projectiles) ~0,55 ms/tick.

Réglages appliqués pendant ce jalon : récupération des épaves (35 %), rendements décroissants de recrutement, résistance réseau **locale** (au lieu de la taille globale de l'armée, qui protégeait trop les gros), perte à la mort 50 % → 40 %, poids IA ajustés.

## Points de vigilance (à trancher en playtest humain)
1. **Effet boule de neige** : l'écart entre 1ᵉʳ et dernier reste très grand en mêlée générale. Leviers prêts : `deathLossFraction` ↓, `bountyHunt.leadMargin` ↓ (prime plus fréquente), `recruit.sizePenaltyPer` ↑, plafond d'usine `factory.maxArmy` ↓.
2. **Difficulté IA pour un débutant** : les IA visent avec 0,08 rad d'erreur et 0,25 s de réaction ; à augmenter pour un mode « facile ».
3. **Hauts paliers** : OMEGA atteint à chaque match — seuils à remonter si la progression paraît trop rapide en jeu réel.
4. Personnalité Opportuniste sous-performante.
