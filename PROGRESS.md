# PROGRESS — état réel (29 novembre 2026)

Légende : **Implémenté** = code présent · **Testé** = couvert par un test automatisé qui passe · **Simulé** = fonctionne localement à la place du vrai système · **Planifié** · **Bloqué**.

## Résultats d'exécution (cette session)
- `npm run typecheck` : ✅ 0 erreur (TypeScript strict).
- `npm test` : ✅ **29/29** tests passent (règles, matchs complets sur 6 seeds, déterminisme, 8 joueurs, comeback).
- `npm run build` : ✅ `dist/index.html` autonome, 104,7 Ko.
- `npm run e2e` (Chromium headless, Playwright) : ✅ **20/20** vérifications — mobile 390×844 au tactile réel, ordinateur au clavier, paysage 844×390 en autoplay jusqu'à l'écran de résultats ; 0 erreur JS.
- Coût de simulation mesuré : ~0,08 ms/tick (30 ticks/s) → négligeable.
- FPS : 60 en headless mobile, 44–49 en headless desktop (rendu **logiciel** sans GPU). **Aucune mesure sur un vrai téléphone n'a été faite** : la cible 60 FPS reste à valider.

## Fonctionnalités

| Fonctionnalité | Statut |
|---|---|
| Arène « Motherboard Alpha » (puces, pads, sockets, nœuds, symétrie 4 joueurs) | Implémenté |
| Déplacement joystick flottant / clavier / souris | Implémenté · Testé (e2e) |
| Recrutement automatique des neutres + barre de progression | Implémenté · Testé |
| Réseau en formation + lignes d'énergie animées | Implémenté · vérifié visuellement |
| Conversion d'ennemis (coût, immunité, conversions simultanées) | Implémenté · Testé |
| Réactions en chaîne plafonnées (énergie, topologie, distance, SHIELD, recharge) | Implémenté · Testé |
| Crash de cœur + dispersion + réapparition protégée | Implémenté · Testé |
| Énergie, pads, bouclier, turbo, cooldowns | Implémenté · Testé |
| 4 types de robots (BOT-01, SPEED, SHIELD, MAGNET) | Implémenté · partiellement testé (SHIELD) |
| Événements d'arène seedés (migration, surtension, largage rare) | Implémenté · Testé |
| Mécaniques de comeback + frénésie finale | Implémenté · Testé (respawn) ; effet sur le fun : à valider en playtest |
| 3 IA à personnalités différentes | Implémenté · Testé (matchs complets) |
| Minuteur, score, classement live, minimap, indicateurs hors-écran | Implémenté |
| Écrans : splash, menu (fond animé IA), matchmaking, jeu, pause, résultats, collection, profil, réglages | Implémenté · Testé (e2e) |
| XP / niveau cosmétique (localStorage) | Implémenté · Testé (e2e) |
| Sons procéduraux, vibrations, effets réduits, mode daltonien, FR/EN | Implémenté (sons non testés automatiquement) |
| Validation serveur des inputs (assainissement, vitesse bornée) | Implémenté dans `World.setInput` · Testé — **mais exécuté côté client en mode local** |
| Substitution IA d'un joueur déconnecté | Implémenté dans la simulation · Testé — branchement réseau planifié |
| Matchmaking | **Simulé** (écran local qui remplit 3 places IA, clairement étiqueté) |
| Multijoueur en ligne, salles, synchronisation, reconnexion, rate limiting | **Planifié (Sprint 3)** — non implémenté |
| Packaging Android/iOS (Capacitor) | Planifié (Sprint 4) |
| Mesure FPS / batterie sur appareils réels | Planifié — **bloqué** : nécessite des téléphones physiques |
| Déploiement, analytics, rapports d'erreurs | Planifié (Sprint 5) — nécessite votre accord (hébergement) |
| Comptes, boutique cosmétique, classements | Planifié (Sprint 6) |

## Écarts par rapport au cahier des charges
- **Phaser 3 non utilisé** (pas d'accès réseau pour l'installer dans l'environnement ; Canvas 2D maison, voir ARCHITECTURE.md).
- **Vitest remplacé par `node:test`** (même raison, équivalent fonctionnel).
- Sprint 2 largement réalisé en avance, car un jeu où l'on ne peut qu'accumuler des neutres n'est pas fun : la conversion et le bouclier sont le cœur de la tension.
