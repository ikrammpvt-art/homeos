# HomeoOS server image (jkexp / new stack). Two stages: build the website, then a small runtime
# that runs as an ordinary user instead of root.
#
# NOT yet built or run by the assistant (no Docker on the dev machine); first build happens in chunk 10.

# ---- stage 1: build the website ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Public values the browser needs are passed at build time (they are not secrets).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build

# ---- stage 2: run the server ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server ./server
COPY --chown=node:node --from=build /app/dist ./dist
# The repertory is stored compressed; the server unpacks it into data/ when it starts, so that folder must be writable.
COPY --chown=node:node data/homeopathy_master.db.gz ./data/homeopathy_master.db.gz
RUN chown -R node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/prodServer.js"]
