# BOT INVASION — Stratégie virale (v0.4, 30 novembre 2026)

**Connect. Infect. Conquer.** · **One Bot. One Army. One Winner.**

Principe directeur : un jeu amusant, compétitif, spectaculaire et naturellement partageable **avant** toute dépense d'acquisition. Aucun pay-to-win, monétisation non développée à ce stade (seulement « prête » dans l'architecture).

## 1. Analyse de l'existant → écarts (gap analysis)

| Exigence du brief viral | État avant (v0.3) | État maintenant (v0.4) | Reste à faire |
|---|---|---|---|
| Matchs de 3 minutes | 5 min | ✅ 180 s, assaut final à 45 s, **Surcharge** (15 dernières s : hack ×1,7 plus rapide, chaînes +2) pour le suspense de fin | Playtests pour régler la Surcharge |
| Chaînes spectaculaires, remontées d'une petite armée | Chaînes, pénalité de taille, sauvetage | ✅ + Surcharge ; remontées détectées et mises en avant dans les replays | Mesurer le taux de remontada réel |
| Compétence > taille / chance | Hack plus lent pour les grosses armées, mort = −40 % | inchangé (testé) | Boule de neige encore présente (voir BALANCING.md) |
| Défi instantané (lien navigateur, sans installation) | Lien `?join=CODE` | ✅ inchangé + texte de défi | Hébergement public (accord requis) |
| Revenge Challenge | ❌ | ✅ bouton REVANCHE : salle privée avec les mêmes adversaires, les autres reçoivent l'offre | — |
| Viral Replay (meilleurs moments, 9:16, 10–15 s, sans enregistrement vidéo serveur) | ❌ | ✅ serveur = **journal d'entrées** (~10–60 Ko par match réel, 230 Ko pire cas mesuré) ; le client re-simule, détecte les moments forts, enregistre un clip vertical 540×960 ~13 s (MP4 ou WebM selon le navigateur) et l'ouvre dans la feuille de partage native (TikTok / Reels / Shorts) ou le télécharge | Encodage binaire du journal ; filigrane avec pseudo ; test sur iOS Safari réel |
| Creator Arena | ❌ | 🟡 salles privées de 2 à 8 places (choix de capacité), lien de partage | Mode spectateur, salle persistante, statistiques créateur |
| World War (classement hebdo par pays) | ❌ | ⬜ | Nécessite comptes + base de données → validation coût/infra |
| Défi du jour | ❌ | ✅ graine + objectif du jour identiques pour tous (7 objectifs en rotation), local (coût serveur nul), score partageable `?daily=AAAA-MM-JJ` | Classement serveur du jour |
| Parrainage | ❌ | 🟡 mesure seulement (invite_share / invite_open / K-factor) | Récompenses cosmétiques de parrainage (après comptes) |
| Bots clairement identifiés | 🤖 dans le lobby | ✅ 🤖 partout (lobby, étiquettes en jeu, podium) | — |
| Anti-triche / autorité | Serveur autoritaire, validation stricte, débit | ✅ + entrées quantifiées côté serveur (journal = vérité) | Vérification de replays suspects |
| Analytics produit | ❌ | ✅ beacon pseudonyme opt-in `/a` + `/metrics` : D1/D7/D30, matchs/joueur, durée de session, invitations, conversion, K-factor, replays générés/partagés, revanche, défis du jour, évaluations d'agents | CAC/LTV quand acquisition/monétisation existeront ; tableau de bord |
| Web / Android / iOS | Web | Web (PWA-ready) | Capacitor (jalon 4) |
| Modèle économique prêt (F2P, skins, pass, pubs récompensées, IAP), sans pay-to-win | XP cosmétique | inchangé — **non développé volontairement** | Après validation du fun et de la rétention |

## 2. Confrontation aux références

| Jeu | Ce qui le rend viral | Ce que BOT INVASION reprend | Ce qu'il fait différemment |
|---|---|---|---|
| Agar.io / Slither.io | Navigateur, 0 friction, « je deviens énorme », retournements | Ouverture instantanée, croissance visible, vol | Matchs courts à fin nette (pas de partie infinie), hack = retournement délibéré |
| Hole.io / Paper.io 2 | Sessions de 2–3 min, chiffre final, revanche immédiate | 3 min, classement final, REVANCHE | Combat et stratégie (bâtiments, événements) |
| Brawl Stars | Sessions courtes, lisibilité mobile, contenu à partager | Twin-stick, paliers visibles, moments forts | Aucune progression de puissance payante |
| Clash Royale | Replays, revanche entre amis, tension de fin (overtime) | Replays, revanche, Surcharge finale | Pas de deck à acheter |
| Stumble Guys / Fall Guys | Chaos spectaculaire, clips drôles | Clips automatiques 9:16 | Moins aléatoire : la compétence prime |
| Among Us | Jouer entre amis via un code | Codes de salle, liens d'invitation | — |
| Wordle | Un défi par jour, identique pour tous, résultat partageable | **Défi du jour** déterministe partageable | — |

Point faible honnête : sans hébergement public, la boucle virale (lien → clic → partie) ne fonctionne qu'en LAN. C'est le premier bloqueur pour mesurer quoi que ce soit.

## 3. Priorisation (impact viral / complexité / coût)

| # | Fonction | Impact | Complexité | Coût d'exploitation | Décision |
|---|---|---|---|---|---|
| 1 | Matchs 3 min + Surcharge | Fort | Faible | 0 | ✅ fait |
| 2 | Revanche | Fort | Faible | ≈0 | ✅ fait |
| 3 | Viral Replay côté client | Très fort | Moyenne | ≈0 (pas de vidéo serveur) | ✅ fait |
| 4 | Défi du jour local | Fort (rétention D1/D7) | Faible | 0 | ✅ fait |
| 5 | Analytics pseudonymes (opt-in) | Indispensable pour décider | Faible | ≈0 (fichier JSONL) | ✅ fait |
| 6 | AI Lab / Academy | Différenciant, partage de stratégies | Moyenne | 0 (tout sur l'appareil) | ✅ MVP |
| 7 | Hébergement public | Bloquant | Faible | Faible (1 petite VM) | ⏸ **votre accord requis** |
| 8 | Comptes + DB → World War, parrainage récompensé, classements du jour | Fort | Élevée | Faible à moyen | ⬜ après mesures |
| 9 | Creator Arena complète (spectateurs) | Moyen | Moyenne | Moyen (bande passante) | ⬜ |
| 10 | Monétisation cosmétique | — | Moyenne | — | ⬜ après rétention validée |

## 4. Indicateurs (déjà collectés par `/a`, lus sur `/metrics`)
`installs` (identifiant aléatoire local, pseudonyme, après consentement), `d1/d7/d30`, `matchesPerPlayer`, `avgSessionMin`, `invitesSent`, `inviteConversion` (ouvertures d'invitation / partages), `kFactor` (≈ invitations × conversion / joueurs), `replaysGenerated`, `replaysShared`, `rematchRate`, `dailyPlays`, `agentEvals`. CAC et LTV : non calculables tant qu'il n'y a ni acquisition payante ni revenus (volontaire).

Confidentialité : statistiques **opt-in** (bandeau de consentement), identifiant aléatoire pseudonyme, pas de cookie, pas d’IP stockée, rétention 90 jours ; liste blanche d’événements, 16 Ko max par envoi. Détails : PRIVACY-DRAFT.md.

## 5. Risques
| Risque | Effet | Parade |
|---|---|---|
| Pas d'hébergement → aucune donnée réelle | Décisions à l'aveugle | Héberger une bêta (VM ~5 €/mois) **après votre accord** |
| Boule de neige | Les perdants quittent | Surcharge, pénalité de taille, sauvetage ; à mesurer en playtest |
| Clips peu lisibles sur petit écran | Partages faibles | Zoom ×1,35, légendes ; à tester sur vrais téléphones |
| iOS Safari et MediaRecorder | Export vidéo variable selon la version | Repli automatique en image PNG |
| Journal de replay volumineux si les sticks bougent sans arrêt | Bande passante | Compression WebSocket ; encodage binaire prévu |
| Triche via clients modifiés | Classements faussés | Serveur autoritaire ; classements seulement sur matchs serveur |
| Analytics jugées intrusives | Confiance | Anonyme, minimal, documenté ; consentement à ajouter avant publication en stores (RGPD) |

## 6. Décisions prises
1. Pas de vidéo côté serveur : uniquement le journal d'entrées déterministe (coût ≈ 0, re-simulation exacte testée par hash).
2. Défi du jour en local (aucun coût) ; classement serveur plus tard.
3. Revanche = nouvelle salle privée (aucun état partagé entre matchs).
4. Analytics maison minimalistes plutôt qu'un service tiers payant (règle : pas de service payant sans accord).
5. Monétisation : rien d'implémenté au-delà de l'XP cosmétique ; les règles « aucun avantage de jeu achetable » sont inscrites dans GAME_DESIGN.md.
