# DEPLOYMENT

> **Rien n'a été déployé.** Héberger le jeu sur Internet implique un coût (petit, mais réel) et un nom de domaine : cela nécessite **votre accord explicite**. Ce document décrit comment faire le moment venu.

## 1. Réseau local (gratuit, aujourd'hui)
```bash
npm install && npm run build
npm run serve                      # écoute sur 0.0.0.0:8080
```
Les joueurs du même Wi-Fi ouvrent `http://<IP-du-PC>:8080`. Pare-feu : autoriser le port 8080.

## 2. Une petite VM (bêta publique)
Un seul processus Node sert la page **et** le WebSocket (`/ws`) sur le même port : pas de CDN ni de base de données nécessaires pour la bêta.

```bash
docker build -t bot-invasion .
docker run -d --restart=unless-stopped -p 8080:8080 \
  -e METRICS_KEY=<secret-aléatoire> -e ANALYTICS_FILE=/data/analytics.jsonl \
  -v bot-invasion-data:/data bot-invasion
```
Placer devant un reverse proxy HTTPS (Caddy ou nginx + Let's Encrypt) : le partage natif de fichiers et `navigator.share` exigent HTTPS sur mobile. Le WebSocket passe par le même hôte (`wss://domaine/ws`).

Variables : `PORT` (8080), `HOST` (0.0.0.0), `METRICS_KEY` (protège `/metrics` ; ne jamais le committer), `ANALYTICS_FILE` (JSONL optionnel), `MATCH_SECONDS`, `QUICK_WAIT_MS`, `ROOM_CAPACITY`.

Santé : `GET /health`. Métriques produit : `GET /metrics?key=…`.

## 3. Avant d'ouvrir au public (checklist)
- [ ] Votre accord sur l'hébergeur et le coût
- [ ] Test de charge (nombre de salles par vCPU) et limite `maxRooms` ajustée
- [ ] HTTPS + domaine
- [ ] Mention d'information analytics (anonyme) / consentement si publication en stores (RGPD)
- [ ] Sauvegarde du fichier analytics
- [ ] Mesures sur 2–3 vrais téléphones

## 4. Mobile natif (plus tard)
Capacitor emballe le même `dist/index.html` pour Android/iOS ; l'appli se connecte au serveur via `?server=` ou une URL compilée.
