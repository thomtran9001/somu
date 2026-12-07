# ---- build PWA ----
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/
COPY packages/sync-engine/package.json packages/sync-engine/
RUN npm ci --workspace @cs/web --include-workspace-root --ignore-scripts --no-audit --no-fund \
 && npm rebuild esbuild
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/sync-engine packages/sync-engine
COPY apps/web apps/web
RUN npm run build --workspace @cs/web

# ---- Nginx (không chạy bằng root, cổng 8080) ----
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.inc /etc/nginx/snippets/security-headers.inc
COPY --from=build /src/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
