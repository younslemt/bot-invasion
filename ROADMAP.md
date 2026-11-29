# ROADMAP

| Jalon | Contenu | Statut |
|---|---|---|
| Sprint 0–1 | Design, prototype local en arène | ✅ |
| **2A** | Ville, bâtiments, collisions, HUD paysage, twin-stick, caméra, minimap, sprites | ✅ |
| **2B** | Visée indépendante, projectiles, armes, PV, destruction, soldats autonomes, retours | ✅ |
| **2C** | HACK dédié, vol, chaînes, 5 classes, 8 paliers visibles, formations | ✅ |
| **2D** | Capture de bâtiments (3 types), 5 événements + assaut final, IA stratégique, rythme | ✅ |
| **2E** | Équilibrage, perf mesurée (navigateur sans GPU), polish, e2e | 🟡 fait en local ; **playtests humains et mesures sur vrais téléphones à faire** |
| **3** | Serveur autoritaire, salles, vrais clients humains, matchmaking, sync, reconnexion, substitution IA, anti-triche, tests multi-clients | ⬜ prochain |
| 4 | Capacitor Android/iOS, perf réelle, audio échantillonné, art professionnel (atlas) | ⬜ |
| 5 | Bêta privée (hébergement, URL, analytics, erreurs) — nécessite votre accord pour l'hébergement | ⬜ |
| 6 | Comptes, cosmétiques, classements, stores | ⬜ après validation du fun |

## Prochaines étapes recommandées
1. Playtest humain (5–10 joueurs, téléphones en paysage) : prise en main du twin-stick, lisibilité du hack, effet boule de neige.
2. Mesure FPS/batterie sur 2–3 téléphones milieu de gamme ; si < 50 FPS, migrer le rendu vers WebGL (PixiJS/Phaser) — la simulation ne change pas.
3. Jalon 3 : salle Colyseus (ou `ws`) autour de `World`, snapshots delta, tests multi-clients.
