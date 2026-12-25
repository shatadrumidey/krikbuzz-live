# syntax=docker/dockerfile:1
# Three images from one file: --target server, --target worker, --target web.
# Build from the repository root: docker build -f infra/Dockerfile --target server .

ARG NODE_VERSION=24
ARG PNPM_VERSION=12.30.1

FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm CI=true
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /app

FROM base AS source
COPY . .

# Production dependencies only, for the server and the packages it imports.
FROM source AS server-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@krikbuzz/server..."

FROM source AS worker-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@krikbuzz/worker..."

FROM source AS web-build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@krikbuzz/web..."
RUN pnpm --filter @krikbuzz/web build

FROM node:${NODE_VERSION}-bookworm-slim AS server
LABEL org.opencontainers.image.source="https://github.com/shatadrumidey/krikbuzz-live"
ENV NODE_ENV=production
WORKDIR /app/apps/server
COPY --from=server-deps --chown=node:node /app /app
USER node
CMD ["node_modules/.bin/tsx", "src/index.ts"]

FROM node:${NODE_VERSION}-bookworm-slim AS worker
LABEL org.opencontainers.image.source="https://github.com/shatadrumidey/krikbuzz-live"
ENV NODE_ENV=production
WORKDIR /app/apps/worker
COPY --from=worker-deps --chown=node:node /app /app
USER node
CMD ["node_modules/.bin/tsx", "src/index.ts"]

# Not a web server: it only copies the built site into a shared volume that Caddy serves,
# so a new site version never restarts Caddy (which would drop every connected fan).
FROM busybox:1.37 AS web
LABEL org.opencontainers.image.source="https://github.com/shatadrumidey/krikbuzz-live"
COPY --from=web-build /app/apps/web/dist /dist
CMD ["sh", "-c", "cp -r /dist/. /srv/ && echo site copied"]
