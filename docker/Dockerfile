###############################################################
###         STAGE 1: Build cheqd studio app                 ###
###############################################################

FROM node:22.23.4-bookworm-slim AS builder

# Install scripts of dependencies run as an ordinary user, here and in the runner
WORKDIR /home/node/app
RUN chown node:node /home/node/app
USER node

# Installing dependencies: the manifests, the patches the postinstall script applies and the vendored tarballs come
# first, so a change to the source alone reuses this layer.
# PUPPETEER_SKIP_DOWNLOAD: npm prepares two git dependencies of the Verida connector by installing their development
# dependencies, which would otherwise download a Chromium that nothing uses (and that does not exist for arm64)
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node patches ./patches
COPY --chown=node:node vendor ./vendor
RUN PUPPETEER_SKIP_DOWNLOAD=true npm ci

# Copy source
COPY --chown=node:node . .

# Build the app
RUN npm run build


###############################################################
###         STAGE 2: Build cheqd studio runner              ###
###############################################################

FROM node:22.23.4-bookworm-slim AS runner

# Set Node.js environment
ENV NODE_ENV=production

# Set working directory, owned by the user that installs into it and runs the app
WORKDIR /home/node/app
RUN chown node:node /home/node/app

# Install pre-requisites
# Debian (glibc) rather than Alpine (musl): Askar and AnonCreds ship glibc-only native libraries
# wget: Alpine's BusyBox provided it, and the compose health check (docker/with-external-db) calls it
RUN apt-get update && \
    apt-get install -y --no-install-recommends bash ca-certificates wget && \
    update-ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Everything from here on runs as a non-root user, including the install scripts of dependencies
USER node

# Copy files from builder
COPY --from=builder --chown=node:node /home/node/app/*.json /home/node/app/*.md ./
COPY --from=builder --chown=node:node /home/node/app/dist ./dist
# Dependency patches, applied by the postinstall script during npm ci
COPY --from=builder --chown=node:node /home/node/app/patches ./patches
# Vendored Credo fork tarballs, referenced by file: dependencies in package.json
COPY --from=builder --chown=node:node /home/node/app/vendor ./vendor

# Install production dependencies
RUN PUPPETEER_SKIP_DOWNLOAD=true npm ci && rm -rf ~/.npm

# Base arguments: build-time
ARG NPM_CONFIG_LOGLEVEL=warn
ARG PORT=3000

# Network API endpoints: build-time
ARG MAINNET_RPC_URL=https://rpc.cheqd.net:443
ARG TESTNET_RPC_URL=https://rpc.cheqd.network:443
ARG RESOLVER_URL=https://resolver.cheqd.net/1.0/identifiers/

# Veramo Database configuration: build-time
ARG ENABLE_EXTERNAL_DB=false

#  LogTo: build-time
ARG ENABLE_AUTHENTICATION=false
ARG LOGTO_ENDPOINT
ARG LOGTO_DEFAULT_RESOURCE_URL
ARG LOGTO_APP_ID
ARG CORS_ALLOWED_ORIGINS
ARG LOGTO_M2M_APP_ID
ARG LOGTO_MANAGEMENT_API
ARG LOGTO_TESTNET_ROLE_ID
ARG LOGTO_DEFAULT_ROLE_ID
ARG LOGTO_MAINNET_ROLE_ID
ARG LOG_LEVEL=info

# API generation
ARG API_KEY_EXPIRATION=30

# Verida connector: build-time
ARG ENABLE_VERIDA_CONNECTOR=false
ARG POLYGON_RPC_URL=https://rpc.ankr.com/polygon_mumbai
ARG FAUCET_URI=https://faucet-api.cheqd.network/credit
ARG FAUCET_ACCESS_CLIENT_ID

# Stripe
ARG STRIPE_ENABLED=false
ARG STRIPE_PUBLISHABLE_KEY
ARG STRIPE_BUILD_PLAN_ID
ARG STRIPE_TEST_PLAN_ID

# Environment variables: base configuration
ENV NPM_CONFIG_LOGLEVEL=${NPM_CONFIG_LOGLEVEL}
ENV PORT=${PORT}

# Environment variables: network API endpoints
ENV MAINNET_RPC_URL=${MAINNET_RPC_URL}
ENV TESTNET_RPC_URL=${TESTNET_RPC_URL}
ENV RESOLVER_URL=${RESOLVER_URL}
ENV APPLICATION_BASE_URL=${APPLICATION_BASE_URL}

# Environment variables: Veramo Database configuration
ENV ENABLE_EXTERNAL_DB=${ENABLE_EXTERNAL_DB}

# Environment variables: LogTo
ENV ENABLE_AUTHENTICATION=${ENABLE_AUTHENTICATION}
ENV LOGTO_ENDPOINT=${LOGTO_ENDPOINT}
ENV LOGTO_DEFAULT_RESOURCE_URL=${LOGTO_DEFAULT_RESOURCE_URL}
ENV LOGTO_APP_ID=${LOGTO_APP_ID}
ENV CORS_ALLOWED_ORIGINS=${CORS_ALLOWED_ORIGINS}
ENV LOGTO_M2M_APP_ID=${LOGTO_M2M_APP_ID}
ENV LOGTO_MANAGEMENT_API=${LOGTO_MANAGEMENT_API}
ENV LOGTO_TESTNET_ROLE_ID=${LOGTO_TESTNET_ROLE_ID}
ENV LOGTO_DEFAULT_ROLE_ID=${LOGTO_DEFAULT_ROLE_ID}
ENV LOGTO_MAINNET_ROLE_ID=${LOGTO_MAINNET_ROLE_ID}
ENV LOG_LEVEL=${LOG_LEVEL}

# API generation
ENV API_KEY_EXPIRATION=${API_KEY_EXPIRATION}

# Faucet setup
ENV FAUCET_URI=${FAUCET_URI}
ENV FAUCET_ACCESS_CLIENT_ID=${FAUCET_ACCESS_CLIENT_ID}

# Environment variables: Verida connector
ENV ENABLE_VERIDA_CONNECTOR=${ENABLE_VERIDA_CONNECTOR}
ENV POLYGON_RPC_URL=${POLYGON_RPC_URL}

# Environment variables: Stripe
ENV STRIPE_PUBLISHABLE_KEY=${STRIPE_PUBLISHABLE_KEY}
ENV STRIPE_ENABLED=${STRIPE_ENABLED}
ENV STRIPE_TEST_PLAN_ID=${STRIPE_TEST_PLAN_ID}
ENV STRIPE_BUILD_PLAN_ID=${STRIPE_BUILD_PLAN_ID}

# Specify default port
EXPOSE ${PORT}

# Set shell
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]

# Secrets (DB credentials, LogTo/Stripe/faucet secrets, private keys, provider API keys)
# must be injected at runtime, never baked into the image.

# Run the application: what `npm start` runs, without npm in between, so `docker stop` and a DigitalOcean deploy send
# SIGTERM to Studio itself and it shuts down in order
CMD ["node", "dist/index.js"]
