# DEPLOYMENT

> **Rien n'a été déployé.** Héberger le jeu sur Internet implique un coût (petit, mais réel) et un nom de domaine : cela nécessite **votre accord explicite**. Ce document décrit comment faire le moment venu.

## 1. Réseau local (gratuit, aujourd'hui)
```bash
npm install && npm run build
npm run serve                      # écoute sur 0.0.0.0:8080
```
Les joueurs du même Wi-Fi ouvrent `http://<IP-du-PC>:8080`. Pare-feu : autoriser le port 8080.

## 2. Bêta publique sur une petite VM (kit prêt dans `deploy/`)
Un seul processus Node sert la page **et** le WebSocket (`/ws`) ; Caddy devant obtient et renouvelle le certificat HTTPS automatiquement.

1. Créer une VM Ubuntu (2 vCPU / 4 Go, datacenter UE), ajouter votre clé SSH.
2. Chez votre registraire, pointer un nom de domaine (ou sous-domaine) vers l'IP de la VM (enregistrement A).
3. Copier le projet sur la VM (`scp bot-invasion-v0.4.zip root@IP:` puis `unzip`).
4. Sur la VM : `cd bot-invasion/deploy && cp .env.example .env`, renseigner `DOMAIN` et `METRICS_KEY` (`openssl rand -hex 24`), puis `sh install.sh`.
5. Vérifier `https://DOMAINE/health`, jouer sur `https://DOMAINE`, lire les métriques sur `https://DOMAINE/metrics?key=…`.

Mise à jour : recopier le projet puis `docker compose up -d --build` dans `deploy/`.

Variables : `PORT` (8080), `HOST` (0.0.0.0), `TRUST_PROXY=1` (déjà mis dans le kit : IP client lue dans `X-Forwarded-For`, uniquement derrière le proxy), `METRICS_KEY` (ne jamais le committer), `ANALYTICS_FILE`, `MATCH_SECONDS`, `QUICK_WAIT_MS`, `ROOM_CAPACITY`.

## 3. Avant d'ouvrir au public (checklist)
- [ ] Votre accord sur l'hébergeur et le coût
- [ ] Test de charge (nombre de salles par vCPU) et limite `maxRooms` ajustée
- [ ] HTTPS + domaine
- [ ] Mention d'information analytics (anonyme) / consentement si publication en stores (RGPD)
- [ ] Sauvegarde du fichier analytics
- [ ] Mesures sur 2–3 vrais téléphones

## 4. Mobile natif (plus tard)
Capacitor emballe le même `dist/index.html` pour Android/iOS ; l'appli se connecte au serveur via `?server=` ou une URL compilée.
