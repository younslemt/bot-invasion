# BOT INVASION game server (serves the client page and the WebSocket on one port).
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 CLIENT_HTML=/app/dist/index.html
# dist/server.cjs bundles its dependencies (ws): no node_modules needed at runtime.
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "dist/server.cjs"]
