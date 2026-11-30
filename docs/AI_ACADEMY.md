# AI LAB & AI ACADEMY — apprendre en jouant (MVP v0.4)

## Vision
Apprendre à concevoir un **agent IA** en configurant et en améliorant une stratégie de commandant, puis en la mesurant contre des adversaires de référence. On apprend le prompt engineering, le contexte, les contraintes, les outils, la mémoire, la planification, l'évaluation et l'itération **en jouant**, pas par un cours théorique.

Choix MVP (conforme au brief) : **configuration et optimisation de stratégies structurées**, pas de réentraînement de modèles. Tout tourne sur l'appareil du joueur : **coût serveur nul**, aucune IA générative appelée.

## Boucle de jeu
1. **Concevoir** : écrire une instruction en langage naturel (FR ou EN) → le **compilateur de prompt** déterministe la traduit en spécification structurée et montre *ce que l'agent a compris* (phrase → effet → concept), avec des alertes pédagogiques (trop vague, contradiction, trop de priorités, outil manquant, budget dépassé). Chaque réglage reste modifiable à la main.
2. **Évaluer** : 3 ou 5 matchs headless de 90 s contre 4 bots de référence (graines fixes → comparaison équitable et reproductible).
3. **Comparer** : tableau version actuelle vs précédente (score, rang moyen, victoires, armée, vols, bâtiments, morts, gain en fin de partie), historique des 10 dernières versions.
4. **Coach** : diagnostics à base de règles reliant les mesures aux concepts (« il meurt trop → contraintes », « contexte trop large → décisions lentes »…).
5. **Itérer** : changer une chose, retester. Les missions se valident sur les résultats mesurés.
6. **Partager / affronter** : code de partage (lien `?agent=…`), duel d'agents, défi hebdomadaire (mêmes graines pour tous cette semaine).

## Concepts ↔ mécanique réelle

| Concept | Ce que le joueur règle | Effet dans l'IA (`AgentBrain`) | Compromis enseigné |
|---|---|---|---|
| Prompt engineering | Texte libre | Intentions extraites (mots-clés FR/EN, négations, marqueurs de priorité) | Précision > longueur ; contradictions diluent |
| Rôle / instructions système | Conquérant, Voleur, Bâtisseur, Chasseur, Opportuniste | Poids de base de la fonction d'utilité | Le rôle cadre tout le reste |
| Objectifs | Recruter, Voler, Combattre, Bâtiments, Événements (0–3) | Multiplicateurs des poids d'utilité, **budget 8 points** | Tout prioriser = rien prioriser |
| Contraintes | Seuil de retraite, ratio de force minimal, réserve d'énergie | Garde-fous durs | Trop strict = passif |
| Outils | Piratage, bouclier, dash, bâtiments | Capacités autorisées | Cohérence objectifs ↔ outils |
| Mémoire | Persistance des objectifs, rappel des dangers (s) | Hystérésis des buts, zone dangereuse évitée | Stabilité vs opportunités manquées |
| Planification | Horizon, poussée finale | Décroissance de l'utilité avec la distance, urgence en assaut final | Court terme vs long terme |
| Contexte | Champ de perception | Rayon de perception **et** coût de décision (réflexion plus lente si plus large) | Plus d'infos ≠ meilleur |
| Évaluation | Test rapide / complet | Benchmark déterministe | Taille d'échantillon |
| Boucle de feedback | Versions successives | Historique + coach | Un changement à la fois |

## Progression
Niveaux : **AI Beginner (0) → Prompt Engineer (100) → AI Strategist (250) → Agent Architect (450) → AI Master (700 XP)**. 11 missions (750 XP au total), chacune liée à un concept et validée par des **mesures** (ex. « Survivre : ≤ 0,4 mort par match en restant dans le top 3 », « Boucle de feedback : 3 versions qui progressent », « Maître des agents : 40 % de victoires sur 5 matchs »). Les explications s'enrichissent à partir du niveau AI Strategist (version avancée de chaque concept).

## Équité, simplicité, coût
- **Les agents personnalisés ne jouent jamais dans les matchs entre humains** : uniquement dans l'Arène (contre les bots de référence ou d'autres agents partagés). Vérifié par un test serveur (aucun `brain` personnalisé dans une salle en ligne).
- Les bots de référence et les IA de remplissage en ligne utilisent les 5 personnalités d'origine ; le cerveau par défaut reproduit bit à bit l'ancienne IA (testé par hash).
- Codes de partage : uniquement la stratégie (pas le texte libre), validés et bornés à l'import (entrée non fiable).
- Coût : 0 serveur. Mesuré : 3 matchs de 90 s ≈ 7 s en Chromium headless sur CPU de bureau ; sur téléphone ce sera plus long (non mesuré).

## Limites du MVP / suite
- Le compilateur de prompt est à mots-clés : il enseigne la précision mais ne comprend pas tout. Option future (après accord coût) : un LLM pour expliquer/critiquer un prompt, **jamais** pour décider en match.
- Classements communautaires, compétitions d'agents et partage de stratégies côté serveur : nécessitent comptes + base de données (même chantier que World War).
- Parcours pédagogique scénarisé (situations imposées par mission), visualisation des décisions de l'agent en replay (« pourquoi il a fait ça »).
