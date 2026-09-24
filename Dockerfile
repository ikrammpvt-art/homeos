# Production runtime container for Homeos
FROM node:22-bookworm-slim

WORKDIR /app

# Copy dependency manifests and install production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy all application code, prebuilt dist, and clinical data
COPY . .

ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

# Start production server
CMD ["node", "server/prodServer.js"]
