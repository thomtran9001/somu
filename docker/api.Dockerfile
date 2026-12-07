# ---- build ----
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/
COPY packages/sync-engine/package.json packages/sync-engine/
RUN npm ci --workspace @cs/api --include-workspace-root --ignore-scripts --no-audit --no-fund \
 && npm rebuild esbuild
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/database packages/database
COPY apps/api apps/api
RUN node apps/api/build.mjs

# ---- runtime (không có node_modules, không có mã nguồn) ----
FROM node:22-alpine
ENV NODE_ENV=production MIGRATIONS_DIR=/app/migrations
WORKDIR /app
COPY --from=build /src/apps/api/dist/ ./
USER node
EXPOSE 3000
CMD ["node", "--enable-source-maps", "server.js"]
