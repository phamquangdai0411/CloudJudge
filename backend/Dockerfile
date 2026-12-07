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
# Runtime chỉ cần `node`: bỏ npm/npx/corepack/yarn đi kèm image node (npm mang theo thư viện `tar` có lỗ hổng,
# tiêu chí 7.4, infrastructure/security/scan-images.sh) và lấy bản vá bảo mật của Alpine lúc build.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && apk upgrade --no-cache
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node backend/package.json backend/package.json
COPY --from=build --chown=node:node /app/backend/dist backend/dist
# Hợp đồng JSON Schema (kiểm tra GradingJob/GradingEvent), migration và đề mẫu cho dist/cli/db-setup.js.
# Thuộc root, user node chỉ đọc được.
COPY contracts/*.schema.json contracts/
COPY database/migrations database/migrations
COPY problems problems
USER node
WORKDIR /app/backend
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health/live || exit 1
CMD ["node", "dist/server.js"]
