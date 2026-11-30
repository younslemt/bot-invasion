# RELEASE CHECKLIST — bêta publique v0.4.1-beta

Légende : ✅ vérifié dans cette session (commande réellement exécutée) · ⏳ à faire par le product owner · 📱 nécessite de vrais appareils.

## A. Avant la mise en ligne (fait ici, le 30/11/2026)
| Critère | Statut | Preuve |
|---|---|---|
| TypeScript strict sans erreur | ✅ | `npm run typecheck` |
| Tests automatiques du jeu | ✅ | `npm test` → **65/65** (règles, déterminisme, serveur, sécurité, replays, défi du jour, AI Lab) |
| Build de production | ✅ | `npm run build` → `dist/` (client, service worker, manifeste, icônes, pages légales, `server.cjs`) |
| Le serveur démarre, `/health` répond | ✅ | tests serveur + e2e (le bundle tourne sans `node_modules`) |
| 2 clients indépendants dans la même salle | ✅ | `npm run e2e:online` (2 navigateurs) + test serveur |
| Tirs et piratages synchronisés (décidés par le serveur, vus par l'autre client) | ✅ | test « sync: shots and hacks… » |
| Lien d'invitation | ✅ | e2e en ligne (`?join=CODE`) |
| Reconnexion | ✅ | e2e (rechargement → reprise) + test (jeton) ; coupure → IA de remplacement |
| Fin de match et résultats synchronisés | ✅ | e2e en ligne |
| Limites de ressources configurées | ✅ | `MAX_ROOMS=8`, `MAX_CONNECTIONS=60` (lancement ; 12/100 mesurés sûrs en local), `MAX_PER_IP=6`, `ROOM_CREATE_PER_MIN=6` ; refus « serveur complet » testé |
| Endpoints d'analyse protégés | ✅ | `/admin`, `/admin.json`, `/metrics` → 404 sans `METRICS_KEY` |
| Politique d'origine WebSocket, CSP, en-têtes | ✅ | `tests/security.test.ts` |
| Consentement statistiques (opt-in) | ✅ | `npm run e2e:beta` (rien stocké avant le choix ; refus respecté) |
| PWA (manifeste, icônes, service worker réseau-d'abord) | ✅ | `npm run e2e:beta` |
| Messages « serveur complet » / « serveur indisponible, le solo marche » | ✅ | `npm run e2e:beta` |
| Test de charge | ✅ (local) | `docs/loadtest-report.md` : stable jusqu'à 50 joueurs / 10 salles ; saturé à 100 |
| Lockfile reproductible, CI GitHub Actions | ✅ (écrits) | `package-lock.json`, `.github/workflows/ci.yml` — **la CI n'a pas encore tourné sur GitHub** |
| Image Docker | ⏳ | Dockerfile prêt ; **non construit ici** (pas de démon Docker) → vérifié par la CI au premier push |
| Documentation | ✅ | DEPLOYMENT, SECURITY, PRIVACY-DRAFT, TERMS-DRAFT, MOBILE_ROADMAP, CHANGELOG |

## B. Mise en ligne (vous — voir DEPLOYMENT.md)
- [ ] ⏳ Créer le dépôt GitHub **privé** `bot-invasion` et pousser (`git push --all origin`)
- [ ] ⏳ Vérifier que la CI GitHub est verte (typecheck, tests, build, e2e en ligne, image Docker)
- [ ] ⏳ Railway : projet depuis GitHub, plan Hobby, **plafond de dépense 15 $** (Usage → Set Usage Limits), région EU West (Amsterdam)
- [ ] ⏳ Variables : `METRICS_KEY` (secret), `TRUST_PROXY=1`, `ANALYTICS_FILE=/data/analytics.jsonl` (pas de `RAILWAY_RUN_UID`) ; `MAX_ROOMS=8`, `MAX_CONNECTIONS=60` ; volume `/data`
- [ ] ⏳ Healthcheck `/health`, redémarrage « On failure », générer le domaine `*.up.railway.app`
- [ ] ⏳ Compléter les champs `[à compléter]` de `/privacy.html` et `/terms.html` (responsable, contact)

## C. Vérifications sur l'URL publique (après déploiement)
- [ ] `https://<domaine>/health` → `{"ok":true,…}`
- [ ] `https://<domaine>/admin` → 404 ; avec `Authorization: Bearer <METRICS_KEY>` → rapport
- [ ] La page charge en HTTPS ; le jeu se connecte en `wss://` (indicateur réseau vert)
- [ ] 📱 Android Chrome : solo, en ligne, salle privée, lien d'invitation, revanche, clip partagé
- [ ] 📱 iPhone Safari : idem + export vidéo (sinon repli image) + « Sur l'écran d'accueil »
- [ ] 📱 Deux téléphones sur deux réseaux différents (4G + Wi-Fi) dans la même salle
- [ ] 📱 Couper le réseau 5 s pendant un match → reprise ; 2 min → IA de remplacement puis retour
- [ ] Optionnel : `node scripts/loadtest.mjs` ne vise qu'un serveur local ; en production, surveiller `/admin` (santé de la boucle) lors d'un test à 10–20 joueurs réels

## D. Critères d'arrêt (retour arrière immédiat)
- Boucle de jeu en retard (`/admin` : retard du timer > 100 ms soutenu) ou erreurs répétées
- Facture Railway qui dépasse la limite fixée
- Faille de sécurité signalée → voir SECURITY.md
