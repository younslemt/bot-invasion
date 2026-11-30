# DEPLOYMENT — bêta publique BOT INVASION (v0.4.1)

> **Statut : rien n'est déployé.** Aucune URL publique n'existe encore. Les étapes ci-dessous demandent vos comptes (GitHub, Railway) et l'activation d'un plan payant Railway : je ne les ai pas faites sans votre accord.

## Architecture de production
Un seul service Node.js (`dist/server.cjs`) sert **sur la même origine HTTPS** :
- la page du jeu (`/`), le manifeste PWA, l'icône, le service worker, `/privacy.html`, `/terms.html` ;
- le WebSocket multijoueur `/ws` — le client utilise automatiquement `wss://` quand la page est en `https://` (aucune adresse codée en dur) ;
- `/health` (contrôle de santé), `/a` (statistiques opt-in), `/admin` et `/metrics` (protégés par `METRICS_KEY`, sinon 404).

Les salles vivent en mémoire : **une seule instance** (pas de réplique). Pas de base de données, pas de Redis, pas de Kubernetes, aucune API d'IA payante (les IA du jeu et l'AI Lab tournent dans le code existant).

## Option recommandée : Railway (déploiement depuis GitHub)

### Ce que Railway fournit (documentation officielle consultée le 30/11/2026)
- Port : l'application doit écouter sur `0.0.0.0:$PORT` ; Railway injecte `PORT` → déjà géré (`HOST` vaut `0.0.0.0` par défaut).
- HTTPS automatique et domaine `*.up.railway.app` ; domaine personnalisé possible.
- WebSockets supportés en HTTP/1.1, sans limite de durée ni d'inactivité.
- L'IP client arrive dans l'en-tête `X-Real-IP` → lu automatiquement (`TRUST_PROXY`, activé d'office quand `RAILWAY_ENVIRONMENT` existe).
- Contrôle de santé : Railway attend un 200 sur `/health` avant de basculer le trafic vers un nouveau déploiement (il ne surveille plus ensuite ; le redémarrage après crash relève de la politique de redémarrage).
- Volumes : montés en root. **Ne pas** mettre `RAILWAY_RUN_UID=0` (ce réglage ferait tourner tout le serveur en root) : l'image démarre en root uniquement pour préparer `/data`, puis passe définitivement à l'utilisateur non privilégié `node` (`RUN_AS=node`, testé ; si la bascule échoue, le serveur refuse de démarrer).
- Le fichier `railway.json` (Config as Code) est **déprécié** et non disponible pour les nouveaux services ; son remplaçant est l'Infrastructure as Code (`.railway/railway.ts`, fourni). Le plus simple reste la configuration dans le tableau de bord ci-dessous.

### Coût (à confirmer sur railway.com/pricing le jour de l'activation)
- Plan **Hobby : 5 $/mois, dont 5 $ d'usage inclus** ; au-delà, l'usage (CPU, RAM, disque, trafic) est facturé à la seconde.
- Tarifs à l'usage : 20 $ par vCPU·mois, 10 $ par Go de RAM·mois, 0,05 $ par Go sortant. Mesure locale : ~5 % d'un cœur par salle active de 5 joueurs, ~100–150 Mo de RAM. Estimation bêta : 1 service (~0,1–0,5 vCPU en moyenne selon l'affluence) + 1 Go de volume → **environ 5 à 12 $/mois** ; un serveur plein en permanence (12 salles) coûterait davantage (~15 $). Fixer une **limite de dépense** dans Railway (Usage → limits) pour rester dans le budget de 5–15 €.

### Étapes (vous, ~20 minutes)
1. **GitHub** — créer un dépôt **privé** vide `bot-invasion` (sans README) sur `github.com/new` (avec votre compte GitHub, noté `VOTRE-COMPTE` ci-dessous). Puis, dans le dossier du projet :
   ```bash
   git remote add origin https://github.com/VOTRE-COMPTE/bot-invasion.git
   git push -u origin main
   git push origin release/v0.4.1-beta
   ```
   Avec le zip fourni : `git push --all origin` envoie `main` et la branche de release. Avant `railway config plan`, remplacer `CHANGE-ME` dans `.railway/railway.ts` par votre compte.
2. **Railway** — `railway.com` → se connecter avec GitHub → **New Project → Deploy from GitHub repo → `bot-invasion`**. Railway détecte le `Dockerfile`.
3. **Plan** — activer le plan Hobby (paiement : vous), puis **Workspace → Usage → Set Usage Limits** : alerte (soft) 10 $, **plafond (hard) 15 $**. Au plafond, Railway met le jeu hors ligne plutôt que de facturer plus.
4. **Variables** (Service → Variables) :
   | Variable | Valeur |
   |---|---|
   | `METRICS_KEY` | longue chaîne aléatoire (`openssl rand -hex 24`), à garder secrète |
   | `TRUST_PROXY` | `1` |
   | `ANALYTICS_FILE` | `/data/analytics.jsonl` |
   | `MAX_ROOMS` / `MAX_CONNECTIONS` / `MAX_PER_IP` | `8` / `60` / `6` (défauts de lancement) |
5. **Volume** — clic droit sur le service → *Attach volume* → chemin de montage `/data` (1 Go suffit).
6. **Santé & redémarrage** — Settings → Deploy : *Healthcheck path* `/health`, *Restart policy* `On failure`. Région : **EU West Metal — Amsterdam** (`europe-west4-drams3a`), 1 seule réplique.
7. **Domaine** — Settings → Networking → *Generate Domain* → vous obtenez `https://bot-invasion-xxxx.up.railway.app`.
8. **Vérifier** (voir RELEASE_CHECKLIST.md) : `/health` → `{"ok":true,…}` ; ouvrir l'URL sur deux téléphones, créer une salle, inviter, jouer, revanche ; `/admin` avec l'en-tête `Authorization: Bearer <METRICS_KEY>` (ou `?key=` dans le navigateur, à éviter sur un poste partagé).
9. **Mises à jour** : chaque `git push` sur `main` redéploie (CI GitHub verte d'abord). Le serveur prévient les joueurs (« le serveur redémarre ») ; les matchs en cours sont perdus → déployer en heure creuse.

### Option IaC (facultative)
`.railway/railway.ts` décrit le même service (source GitHub, `/health`, 1 réplique en `europe-west4-drams3a`, volume `/data`, variables, `METRICS_KEY` conservé). `railway config plan` pour prévisualiser, `railway config apply` pour appliquer. Non testé ici (CLI Railway indisponible dans cet environnement).

## Variables d'environnement
Voir `.env.example` (toutes documentées). Les limites dépassées produisent un refus propre : `busy` (connexions), `server_full` (salles), `rate_limit` (créations/actions), message clair côté joueur, et le mode solo reste disponible.

## Que se passe-t-il à pleine capacité ?
- Au-delà de `MAX_CONNECTIONS` ou `MAX_PER_IP` : la connexion est fermée avec le code 1013 ; le jeu affiche « serveur complet » et réessaie toutes les 10 s.
- Au-delà de `MAX_ROOMS` : création refusée (`server_full`), message « serveur plein ».
- Rien n'est mis en file d'attente côté serveur : la consommation de ressources reste bornée.

## Alternatives
- **VM + Docker + Caddy** (`deploy/`) : Hetzner ~6 € HT/mois, HTTPS automatique via Caddy, plus de maintenance (mises à jour système).
- **Local / LAN** : `npm run build && npm run serve` → `http://<IP-du-PC>:8080`.

## Retour arrière
Railway → Deployments → *Redeploy* d'un déploiement précédent. Les données statistiques sont dans le volume et survivent aux redéploiements.
