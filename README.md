# BOT INVASION

**Connect. Infect. Conquer. — One Bot. One Army. One Winner.**

Jeu mobile d'action-stratégie en vue de dessus : un petit robot commandant recrute une armée dans une ville futuriste, tire, **pirate** les robots ennemis pour les voler, capture des bâtiments, évolue, et doit avoir la plus grande armée au bout de **3 minutes**.

> **Statut v0.4.1-beta** : prêt pour une bêta publique web (Railway, HTTPS, WSS), **pas encore déployé** — aucune URL publique pour l'instant. Multijoueur en ligne autoritaire, Revanche, salles 2–8 places, Meilleurs moments (clips 9:16), Défi du jour, AI Lab / AI Academy, PWA installable, statistiques **pseudonymes et opt-in**. Branche `feature/v0.4.2-gameplay-balancing` : 4 difficultés, prise en main, aide à la visée, repères de piratage ([docs/GAMEPLAY_v0.4.2.md](docs/GAMEPLAY_v0.4.2.md)). Détails : [PROGRESS.md](PROGRESS.md) · mise en ligne : [DEPLOYMENT.md](DEPLOYMENT.md) · [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) · [SECURITY.md](SECURITY.md) · [PRIVACY-DRAFT.md](PRIVACY-DRAFT.md).

## Jouer

**Solo / Défi du jour / AI Lab** : ouvrir `dist/index.html` (fichier unique) dans un navigateur. Sur téléphone : en paysage.

**En ligne (avec amis sur le même Wi-Fi)** :
```bash
npm run build
npm run serve            # → http://<IP-du-PC>:8080
```
Chacun ouvre `http://<IP-du-PC>:8080` → **EN LIGNE** → partie rapide, ou « Créer une salle » (2–8 places) puis partager le lien `?join=CODE`. Les places vides sont remplies par des IA marquées 🤖.
Le jeu publié comme artefact claude.ai fonctionne en solo, mais **pas en ligne** (le navigateur y bloque les connexions WebSocket vers un autre serveur). Pour jouer en ligne sur Internet, il faut héberger le serveur : voir [DEPLOYMENT.md](DEPLOYMENT.md) (rien n'est déployé sans votre accord).

| Action | Mobile (paysage) | Ordinateur |
|---|---|---|
| Se déplacer | Stick gauche | WASD / ZQSD / flèches |
| Viser + tirer | Stick droit (tir auto) | Souris + clic gauche |
| PIRATER | Bouton ⌁ | Clic droit, Q (A en AZERTY) ou F |
| Bouclier / Dash | ⬡ / » | Espace / Maj |

Après chaque match : **🎬 MEILLEURS MOMENTS** (clip vertical à partager ou télécharger), **⚔ REVANCHE** (en ligne), score du **Défi du jour** à partager.

Paramètres d'URL : `?join=CODE` · `?daily=AAAA-MM-JJ` · `?agent=CODE` (agent partagé, ouvre l'Arène) · `?server=URL` · `?seed=` · `?duration=` · `?players=2..8` · `?autoplay=1` · `?debug=1[&scenario=hack|evolve|capture|event|stress]` · `?skipintro=1` · `?lang=fr|en`

## Développement
```bash
npm install
npm run typecheck   # TypeScript strict
npm test            # 57 tests node:test (règles, déterminisme, serveur, replays, défi du jour, AI Lab)
npm run build       # dist/index.html + dist/server.cjs
npm run e2e         # navigateur, solo (multi-touch, hack, évolution, capture…)
npm run e2e:online  # 2 navigateurs + serveur réel
npm run e2e:viral   # clips, défi du jour, AI Lab, lien d'agent
npm run serve       # serveur de jeu (PORT, HOST, METRICS_KEY, ANALYTICS_FILE)
```

## Documentation
[GAME_DESIGN](GAME_DESIGN.md) · [ARCHITECTURE](ARCHITECTURE.md) · [Stratégie virale](docs/VIRAL_STRATEGY.md) · [AI Academy](docs/AI_ACADEMY.md) · [BALANCING](BALANCING.md) · [ROADMAP](ROADMAP.md) · [PROGRESS](PROGRESS.md) · [DEPLOYMENT](DEPLOYMENT.md)

Toutes les mécaniques de piratage sont des systèmes de jeu fictifs, sans aucune fonctionnalité de cybersécurité réelle. Univers, carte, personnages et noms sont originaux.
