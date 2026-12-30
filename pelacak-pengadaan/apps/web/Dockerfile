# Image web: hasil build Vite disajikan server/serve.mjs (404 dari server untuk alamat yang tidak dikenal).
# APP_ENV dibaca saat berjalan, tidak ditanam di image.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @pelacak/web

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/apps/web/dist dist
COPY --from=build /app/apps/web/server/serve.mjs server/serve.mjs
COPY --from=build /app/packages/shared/src/routes.json routes.json
ARG VERSION
ARG GIT_COMMIT
LABEL org.opencontainers.image.version=$VERSION org.opencontainers.image.revision=$GIT_COMMIT
USER node
ENV WEB_DIST=/app/dist WEB_ROUTES=/app/routes.json WEB_PORT=8080
EXPOSE 8080
STOPSIGNAL SIGTERM
CMD ["node", "server/serve.mjs"]
