# BOT INVASION

**Connect. Hack. Fight. Dominate.** Jeu mobile d'action-stratégie en vue de dessus : un petit robot commandant explore une ville futuriste, recrute une armée, tire, **hacke** les robots ennemis pour les voler, capture des bâtiments, évolue en seigneur de guerre mécanique et domine la ville en 5 minutes.

> **Statut : Jalon 2 (2A → 2E) — mode LOCAL.** 4 commandants IA tournent dans votre navigateur avec exactement les mêmes règles que vous. Le multijoueur en ligne (serveur autoritaire) est le **jalon 3** et n'est **pas** implémenté. Voir [PROGRESS.md](PROGRESS.md).

## Jouer

- Ouvrir `dist/index.html` (fichier unique autonome, ~178 Ko) dans Chrome, Safari, Edge ou Firefox. **Sur téléphone : en paysage.**
- Téléphone sur le même Wi-Fi : `npm run dev`, puis `http://<IP-du-PC>:5173/`.

| Action | Mobile (paysage) | Ordinateur |
|---|---|---|
| Se déplacer | Stick gauche (n'importe où sur la moitié gauche) | WASD / ZQSD / flèches (touches physiques) |
| Viser + tirer | Stick droit : tir automatique au-delà du seuil | Souris pour viser, clic gauche pour tirer |
| HACK | Bouton ⌁ | Clic droit, Q (A en AZERTY) ou F |
| Bouclier | Bouton ⬡ | Espace |
| Dash | Bouton » | Maj |
| Pause | ‖ | Échap / P |

Réglages : volume, vibrations, effets réduits, couleurs daltoniens, **inversion des sticks (gaucher)**, **seuil de tir auto**, FR/EN.

### Règles en 30 secondes
1. Touchez les **robots gris** : ils rejoignent votre armée.
2. **Tirez** pour détruire les robots ennemis ; **hackez**-les pour les voler (plus efficace sur une cible abîmée).
3. Plus votre armée grandit, plus votre commandant **évolue** (8 paliers : SCOUT → OMEGA).
4. **Capturez** usines (robots gratuits), centrales (énergie) et ateliers (réparation).
5. Jouez les **événements chronométrés** (largage, robot doré, casse de données…).
6. À la fin, la plus grande armée active gagne.

### Paramètres d'URL (développement / QA)
`?seed=123` · `?duration=60` · `?players=2..8` · `?autoplay=1` (l'IA joue pour vous) · `?debug=1` (FPS, coût simulation, invariants) · `?debug=1&scenario=hack|evolve|capture|event|stress` · `?skipintro=1` · `?lang=fr|en`

## Développement
```bash
npm install        # typescript, tsx, esbuild, playwright
npm run typecheck  # TypeScript strict
npm test           # 38 tests node:test (règles, nav, IA, déterminisme, stress)
npm run build      # → dist/index.html
npm run e2e        # 33 vérifications navigateur + captures dans artifacts/
npm run dev        # serveur local avec rebuild auto
```

## Structure
```
src/shared/   CONFIG (tout l'équilibrage), RNG seedé, types, géométrie
src/sim/      simulation autoritaire pure : world, map, collision, nav, formation,
              combat, hacking, buildings, events, snapshot
src/ai/       commandants IA (utilitaire, 5 personnalités)
src/client/   rendu Canvas 2D (ville pseudo-3D, sprites, FX), twin-stick, HUD, écrans, sons
tests/        node:test        scripts/  build single-file + e2e Playwright
```
Docs : [GAME_DESIGN](GAME_DESIGN.md) · [ARCHITECTURE](ARCHITECTURE.md) · [BALANCING](BALANCING.md) · [ROADMAP](ROADMAP.md) · [PROGRESS](PROGRESS.md) · [Plan du jalon 2](docs/PLAN_M2.md)

Toutes les mécaniques de hack, virus, EMP et attaques réseau sont des systèmes de jeu fictifs, sans aucune fonctionnalité de cybersécurité réelle. Univers, carte, personnages et noms sont originaux.
