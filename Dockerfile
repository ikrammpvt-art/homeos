# Production runtime container for Homeos
FROM node:22-bookworm-slim

WORKDIR /app

# Copy dependency manifests and install production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application code and prebuilt browser assets
COPY . .
RUN node scripts/check_build_secrets.js

ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

# Start production server
CMD ["node", "server/prodServer.js"]
