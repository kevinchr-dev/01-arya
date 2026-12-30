# Image API. Dipakai juga untuk worker (node apps/api/dist/worker.js) dan CLI (node apps/api/dist/cli.js).
# Dibangun dari akar repo:  sh scripts/build-images.sh
# APP_ENV TIDAK ditanam di image: dibaca saat berjalan, wajib diisi lewat compose/.env.
FROM node:26-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @pelacak/shared && npm run build -w @pelacak/api

FROM node:26-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund -w @pelacak/api -w @pelacak/shared

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/shared/src/routes.json packages/shared/src/routes.json
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
# /dev membandingkan migrasi di image dengan schema_migrations.
COPY db/migrations db/migrations
ARG VERSION
ARG GIT_COMMIT
ARG GIT_BRANCH
ARG BUILT_AT
ARG LAST_MIGRATION
ARG DIRTY=false
RUN test -n "$VERSION" && test -n "$GIT_COMMIT" && test -n "$BUILT_AT" && \
    printf '{"version":"%s","commit":"%s","branch":"%s","builtAt":"%s","lastMigration":"%s","dirty":%s}\n' \
      "$VERSION" "$GIT_COMMIT" "$GIT_BRANCH" "$BUILT_AT" "$LAST_MIGRATION" "$DIRTY" > /app/build-info.json && \
    mkdir -p /data/files && chown node:node /data/files
LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$GIT_COMMIT
USER node
ENV MIGRATIONS_DIR=/app/db/migrations BUILD_INFO_PATH=/app/build-info.json STORAGE_PATH=/data/files
EXPOSE 3000
STOPSIGNAL SIGTERM
CMD ["node", "apps/api/dist/main.js"]
