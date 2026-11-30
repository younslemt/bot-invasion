# BOT INVASION — game server image (serves the client, PWA files and the WebSocket on one port).
# Build:  docker build -t bot-invasion .     Run: docker run -p 8080:8080 -e METRICS_KEY=… bot-invasion

FROM node:22-alpine AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
# RUN_AS: the server starts as root only to prepare /data (platform volumes are mounted
# root-owned), then permanently drops to the unprivileged "node" user (see src/server/privileges.ts).
ENV NODE_ENV=production HOST=0.0.0.0 RUN_AS=node
# dist/server.cjs bundles its dependencies (ws): no node_modules at runtime.
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://127.0.0.1:${PORT:-8080}/health" >/dev/null || exit 1
CMD ["node", "dist/server.cjs"]
