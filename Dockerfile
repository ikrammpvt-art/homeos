# Multi-stage production build for Homeos
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Copy dependency manifests
COPY package*.json ./

# Install ALL dependencies (including Vite & TypeScript devDependencies)
RUN npm ci

# Copy all source files
COPY . .

# Compile Vite client SPA into /app/dist
RUN npm run build

# Production runtime stage
FROM node:22-bookworm-slim

WORKDIR /app

# Install runtime dependencies only
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled frontend bundle from builder stage
COPY --from=builder /app/dist ./dist

# Copy backend server code, master compressed database, assets, and data
COPY . .

# Ensure dist exists in final container
ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

# Start production server
CMD ["node", "server/prodServer.js"]
