# Imagen de producción para Coolify.
# En la app: Build pack Dockerfile, Base Directory /Codigo,
# Dockerfile Location /Dockerfile, Ports Exposes 3000.
# Los secretos van como variables de entorno de Coolify, no dentro de la imagen.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

# wget: el healthcheck HTTP del panel de Coolify corre dentro del contenedor.
RUN apk add --no-cache wget \
  && addgroup -S app && adduser -S app -G app

COPY --from=deps --chown=app:app /app/node_modules ./node_modules
COPY --chown=app:app package.json package-lock.json ./
COPY --chown=app:app api ./api
COPY --chown=app:app lib ./lib
COPY --chown=app:app public ./public
COPY --chown=app:app server.js ./

USER app
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/salud" || exit 1

CMD ["node", "server.js"]
