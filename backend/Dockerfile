# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo:  docker build -f backend/Dockerfile -t cloudjudge-backend .

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
RUN npm ci -w backend --include-workspace-root=false --ignore-scripts

FROM deps AS build
COPY backend backend
RUN npm run build -w backend

FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
RUN npm ci -w backend --include-workspace-root=false --omit=dev --ignore-scripts \
  && npm cache clean --force

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node backend/package.json backend/package.json
COPY --from=build --chown=node:node /app/backend/dist backend/dist
USER node
WORKDIR /app/backend
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health/live || exit 1
CMD ["node", "dist/server.js"]
