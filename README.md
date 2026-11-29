# BOT INVASION

**Connect. Infect. Conquer.** Jeu mobile casual en temps réel : vous commencez seul, connectez les robots neutres, convertissez les réseaux ennemis et terminez avec la plus grande armée de robots en 3 minutes.

> **Statut : prototype Sprint 1 (+ cœur du Sprint 2), mode LOCAL.**
> Les adversaires sont des IA qui tournent dans votre navigateur. Le multijoueur en ligne (serveur autoritaire) est planifié au Sprint 3 et n'est **pas** encore implémenté. Voir [PROGRESS.md](PROGRESS.md).

## Jouer

- **Le plus simple** : ouvrir `dist/index.html` (fichier unique autonome, ~105 Ko, aucune dépendance réseau) dans Chrome, Safari, Edge ou Firefox, sur ordinateur ou téléphone.
- **Mobile sur le même Wi-Fi** : `npm run dev`, puis ouvrir `http://<IP-de-votre-PC>:5173/` sur le téléphone.

### Contrôles

| Action | Mobile | Ordinateur |
|---|---|---|
| Se déplacer | Glisser n'importe où (joystick flottant) | ZQSD / WASD / flèches, ou clic maintenu vers la direction |
| Bouclier | Bouton ⬡ | Espace |
| Turbo | Bouton » | Maj ou E |
| Pause | Bouton ‖ | Échap ou P |

### Règles en 30 secondes

1. Approchez les **robots gris** : ils rejoignent votre réseau.
2. Touchez un **robot ennemi** avec votre cœur : il passe de votre côté (coûte de l'énergie ⚡).
3. Plus gros de 3 robots qu'un rival ? Touchez son **cœur** pour le crasher : tout son réseau se disperse.
4. **Bouclier** = tout votre réseau est protégé 2,5 s.
5. Au bout de 3 minutes, le plus grand réseau gagne.

### Paramètres d'URL (développement / tests)

`?seed=123` partie reproductible · `?duration=60` durée en secondes · `?autoplay=1` l'IA joue à votre place · `?debug=1` FPS + vérification d'invariants · `?skipintro=1` · `?lang=fr|en`

## Développement

Prérequis : Node.js ≥ 20.

```bash
npm install         # typescript, tsx, esbuild, playwright
npm run typecheck   # TypeScript strict
npm test            # 29 tests unitaires + intégration (node:test via tsx)
npm run build       # → dist/index.html (fichier unique)
npm run e2e         # tests navigateur Playwright (mobile tactile, clavier, paysage)
npm run dev         # serveur local + rebuild auto
```

## Structure

```
src/shared/   config (TOUT l'équilibrage), RNG seedé, types, maths
src/sim/      simulation autoritaire pure (aucun DOM) : world, arène, topologie réseau, grille spatiale
src/ai/       IA adversaires (produisent les mêmes inputs qu'un humain)
src/client/   rendu Canvas 2D, contrôles, HUD, écrans, sons procéduraux
tests/        tests de règles, de matchs complets, de déterminisme
scripts/      build single-file, test e2e Playwright
```

Documentation : [GAME_DESIGN](GAME_DESIGN.md) · [ARCHITECTURE](ARCHITECTURE.md) · [BALANCING](BALANCING.md) · [ROADMAP](ROADMAP.md) · [PROGRESS](PROGRESS.md)

Toutes les mécaniques d'« infection » et de « virus » sont des systèmes de jeu fictifs, sans aucune fonctionnalité de cybersécurité réelle.
