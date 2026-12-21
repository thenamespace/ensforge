# syntax=docker/dockerfile:1.7
#
# The docs site as a Node server (Nitro's node-server output). The dependency layer comes from the lockfile alone
# (`pnpm fetch`), so it is reused until the lockfile changes; the install after it is offline. The store lives in that
# layer, not in a cache mount: CI caches layers (`deploy-docs.yml`), and a cached layer without its store would leave
# the offline install nothing to install from. Only the runner stage ships.
#
# Build from the repository root:
#   docker build -f apps/docs/Dockerfile --secret id=dotenv,src=apps/docs/.env.production .
# The optional `dotenv` secret holds the build's VITE_* (and PostHog upload) variables; it never reaches an image
# layer.

ARG NODE_IMAGE=docker.io/library/node:26.15.1-bookworm-slim

FROM ${NODE_IMAGE} AS builder
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm:$PATH" \
    npm_config_store_dir="/pnpm/store"
# Node 25+ ships without corepack: the root package.json's packageManager. Pages read their last change from git
# history, and the API reference links sources on the origin remote.
RUN npm install --global --no-audit --no-fund pnpm@12.30.1 \
    && apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

COPY . .
# No lifecycle scripts: the root `prepare` installs git hooks and patches the type checker, which the build does
# not use.
RUN pnpm install --offline --frozen-lockfile --ignore-scripts

ARG GIT_SHA=dev
# A hash of the dotenv secret: secrets do not change the cache key, so a new one rebuilds this step.
ARG DOTENV_SHA256=""
RUN --mount=type=secret,id=dotenv,required=false \
    if [ -f /run/secrets/dotenv ]; then cp /run/secrets/dotenv apps/docs/.env.production; fi \
    && NODE_ENV=production GIT_SHA="$GIT_SHA" pnpm docs:build \
    && rm -f apps/docs/.env.production

FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV="production" \
    HOST="0.0.0.0" \
    PORT="8080"
WORKDIR /app
# Nitro traces the server's dependencies (takumi's native binary included) into .output.
COPY --from=builder --chown=node:node /app/apps/docs/.output/ ./.output/
USER node
EXPOSE 8080
CMD ["node", ".output/server/index.mjs"]
