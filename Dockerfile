FROM node:26.15.0-bookworm-slim AS base

WORKDIR /app

# FxEmbed's build script shells out to git for release metadata.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps

COPY package.json package-lock.json ./
COPY packages/atmosphere/package.json ./packages/atmosphere/package.json
RUN npm ci

# Keep workspace-local dependencies as well as the root node_modules.
FROM deps AS build

COPY . .

RUN test -f wrangler.toml || cp wrangler.example.toml wrangler.toml
RUN test -f .env || cp .env.example .env
RUN npm run build:atmosphere && npm run build-local
# The worker is already bundled. Don't rebuild it at every container restart.
RUN sed -i '/^\[build\]/,$d' wrangler.toml

FROM base AS runtime

ENV NODE_ENV=production
ENV WRANGLER_SEND_METRICS=false

RUN groupadd --gid 1001 fxembed \
  && useradd --uid 1001 --gid fxembed --home-dir /app --no-create-home --shell /usr/sbin/nologin fxembed

COPY --from=build --chown=fxembed:fxembed /app /app
RUN chown fxembed:fxembed /app

EXPOSE 8787

USER fxembed

CMD ["./node_modules/.bin/wrangler", "dev", "./dist/worker.js", "--no-bundle", "--local", "--ip", "0.0.0.0", "--port", "8787"]
