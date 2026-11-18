# HomeoOS server image (jkexp / new stack). Two stages: build the website, then a small runtime
# that runs as an ordinary user instead of root.
#
# NOT yet built or run by the assistant (no Docker on the dev machine); first build happens in chunk 10.

# Exact Node version + digest, so every build gets the same patched runtime. 22.23.4 fixes the
# October 2026 Node security release (Brotli RCE CVE-2026-111497, TLS/DNS hostname bypasses).
# Dependabot (docker) proposes the next one. Change both FROM lines together.
ARG NODE_IMAGE=node:22.23.4-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d

# ---- stage 1: build the website ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package*.json ./
# --ignore-scripts: no package we use needs an install script, and worm-infected npm releases spread through them.
RUN npm ci --ignore-scripts
COPY . .
# Public values the browser needs are passed at build time (they are not secrets).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build
# The repertory is stored compressed in git. Unpack it HERE, once, so the live server only has to open it.
# (Unpacking at start-up took about 3 minutes on Cloud Run, which gives a server almost no CPU while it is idle.)
RUN gunzip -c data/homeopathy_master.db.gz > /app/homeopathy_master.db

# ---- stage 2: run the server ----
FROM ${NODE_IMAGE}
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node server ./server
# The nightly backup job (Cloud Run job homeos-backup) runs from this same image. Only the three backup
# files are copied; restore stays on the owner's own computer, because only it holds the private key.
COPY --chown=node:node scripts/backup-lib.mjs scripts/backup-gcs.mjs scripts/backup-db.mjs ./scripts/
COPY --chown=node:node --from=build /app/dist ./dist
# The ready-to-open repertory from the build stage. The server only unpacks a .gz if this file is missing.
RUN mkdir -p /app/data && chown node:node /app/data
COPY --chown=node:node --from=build /app/homeopathy_master.db ./data/homeopathy_master.db
# Lay-word -> repertory-word dictionary used by the voice analysis (server/aiVoiceSynthesizer.js).
COPY --chown=node:node data/repertory_synonyms.json ./data/repertory_synonyms.json
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/prodServer.js"]
