# syntax=docker/dockerfile:1.7

# ---- Stage 1: deps ----------------------------------------------------------
# Install production dependencies. We compile better-sqlite3 + bcrypt against
# this exact Node/OS pair so the native .node files match the runner stage.
#
# Base choice: Debian-slim (not Alpine). bcrypt + better-sqlite3 publish
# prebuilt binaries targeting glibc; Alpine's musl forces a from-source build
# that needs python + make + g++ and pulls down node-gyp toolchain every time.
# On slim we skip the compile step almost entirely — faster, more reliable.
FROM node:22-slim AS deps

WORKDIR /app

# Toolchain for any native module that still needs to compile locally.
# (better-sqlite3 and bcrypt usually have prebuilds for linux/amd64+glibc, but
# `npm ci` will fall back to source if they're missing — keep the compiler
# available during install, then drop it from the runner stage.)
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 \
      make \
      g++ \
      ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

# --omit=dev: no vite, eslint, vitest, react, etc. in the runtime image.
# --ignore-scripts=false is the default; better-sqlite3's install script must
# run so the .node binary is produced.
RUN npm ci --omit=dev \
 && npm cache clean --force


# ---- Stage 2: runner --------------------------------------------------------
FROM node:22-slim AS runner

ENV NODE_ENV=production \
    AMAS_API_PORT=8080 \
    AMAS_API_HOST=0.0.0.0 \
    AMAS_API_DATA_DIR=/data

WORKDIR /app

# Copy production node_modules (with compiled native binaries) from deps.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./

# Ship only the pieces the HTTP server actually needs. The frontend, scripts/,
# recovered simulator bundle, and iOS shell all stay on the build host.
COPY server ./server

# Persistent volume mount point. Fly will mount a volume here at runtime; the
# directory must exist so startup before the volume attaches (e.g. in `docker
# run` without --mount) still works, and so the `node` user has write perms.
RUN mkdir -p /data \
 && chown -R node:node /data /app

USER node

EXPOSE 8080

# Simple HTTP health check that matches Fly's own /health probe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.AMAS_API_PORT || 8080) + '/health').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "./server/index.mjs"]
