# FieldBase — imagem única (Express serve a API + o build do React).
# Multi-stage: (1) build do frontend, (2) runtime do servidor com o dist incluído.
#   docker build -t fieldbase .

# ─── Stage 1: build do frontend ──────────────────────────────────────────
FROM node:20-alpine AS client-build
ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL
# Marca da instalação (shared/brand.js). No Render, as variáveis do serviço
# com estes nomes chegam aqui como build args. Vazias = marca neutra.
ARG VITE_APP_NAME=""
ARG VITE_APP_SUBTITLE=""
ARG VITE_APP_TAGLINE=""
ARG VITE_APP_LOGO=""
ARG VITE_APP_COLOR=""
ARG VITE_APP_COLOR_DARK=""
ARG VITE_APP_COLOR_LIGHT=""
ARG VITE_APP_INK=""
ARG VITE_APP_INK_DARK=""
ENV VITE_APP_NAME=$VITE_APP_NAME VITE_APP_SUBTITLE=$VITE_APP_SUBTITLE VITE_APP_TAGLINE=$VITE_APP_TAGLINE \
    VITE_APP_LOGO=$VITE_APP_LOGO VITE_APP_COLOR=$VITE_APP_COLOR VITE_APP_COLOR_DARK=$VITE_APP_COLOR_DARK \
    VITE_APP_COLOR_LIGHT=$VITE_APP_COLOR_LIGHT VITE_APP_INK=$VITE_APP_INK VITE_APP_INK_DARK=$VITE_APP_INK_DARK
WORKDIR /app
# shared/ é importado pelo client (../../shared/states.js) — copiar antes do build.
COPY shared ./shared
COPY client/package.json client/package-lock.json* ./client/
RUN cd client && npm ci
COPY client ./client
RUN cd client && npm run build

# ─── Stage 2: runtime do servidor ────────────────────────────────────────
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json* ./server/
RUN cd server && npm ci --omit=dev
# Código do servidor + estados partilhados + build do frontend.
COPY server ./server
COPY shared ./shared
COPY --from=client-build /app/client/dist ./client/dist
# Pasta de anexos (montar um volume/disco aqui em produção para persistir).
RUN mkdir -p /app/server/uploads

WORKDIR /app/server
EXPOSE 4000
# Healthcheck usa o endpoint /api/health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://localhost:${PORT:-4000}/api/health || exit 1
# Aplica migrações (idempotente) e arranca a API.
CMD ["sh", "-c", "node src/migrate.js && node src/index.js"]
