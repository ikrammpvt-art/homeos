FROM node:22-bookworm-slim

WORKDIR /app

# Copy package descriptors
COPY package.json package-lock.json ./

# Install runtime dependencies only (super fast, under 3 seconds)
RUN npm ci --omit=dev

# Copy application source code (including pre-built dist)
COPY . .

# Expose Railway web port
ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

# Start unified production server
CMD ["node", "server/prodServer.js"]
