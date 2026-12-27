# syntax=docker/dockerfile:1.7

# ==============================================================================
# Stage 1: Go Builder — compile static bis-api binary (local PG / REST capable)
# ==============================================================================
FROM golang:1.22-alpine AS go-builder
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/bis-api ./cmd/api

# ==============================================================================
# Stage 2: Rust Builder — compile high-performance bis-ai-router release binary
# ==============================================================================
FROM rust:1-slim-bookworm AS rust-builder
WORKDIR /src/rust
COPY ai-engine/rust/Cargo.toml ./
COPY ai-engine/rust/src ./src
RUN CARGO_BUILD_JOBS=2 cargo build --release

# ==============================================================================
# Stage 3: Frontend Builder — install dependencies and compile Vite bundle
# ==============================================================================
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi

COPY . .
RUN npm run build

# ==============================================================================
# Stage 4: Runner — lean production runtime with Poppler + compiled Go & Rust binaries
# ==============================================================================
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    TZ=Asia/Tashkent

RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-rus ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/shared ./shared
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/ai-engine ./ai-engine
COPY --from=builder --chown=node:node /app/supabase ./supabase
COPY --from=builder --chown=node:node /app/backend/migrations ./backend/migrations
COPY --from=go-builder --chown=node:node /out/bis-api ./backend/bin/bis-api
COPY --from=rust-builder --chown=node:node /src/rust/target/release/bis-ai-router ./ai-engine/rust/target/release/bis-ai-router

RUN mkdir -p /app/uploads /app/.cache \
    && chmod +x /app/backend/bin/bis-api /app/ai-engine/rust/target/release/bis-ai-router \
    && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npx", "tsx", "server.ts"]
