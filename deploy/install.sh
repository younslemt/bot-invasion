#!/usr/bin/env sh
# One-time setup on a fresh Ubuntu/Debian VM (run as root). Installs Docker, opens 22/80/443, starts the game.
set -eu
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
if command -v ufw >/dev/null; then ufw allow OpenSSH; ufw allow 80; ufw allow 443; ufw --force enable; fi
cd "$(dirname "$0")"
[ -f .env ] || { echo "Create deploy/.env from .env.example first (DOMAIN, METRICS_KEY)"; exit 1; }
docker compose up -d --build
echo "Done. Check: https://$(grep ^DOMAIN= .env | cut -d= -f2)/health"
