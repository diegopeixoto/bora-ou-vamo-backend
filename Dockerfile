# syntax=docker/dockerfile:1

FROM node:22-slim AS base
WORKDIR /app
# openssl é dependência dos engines do Prisma; curl é usado pelo healthcheck
# que o Coolify injeta, e a imagem slim não traz curl nem wget
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl curl \
  && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# dev: hot-reload + console interativo (docker-compose.yml, profiles app/tools)
# ---------------------------------------------------------------------------
FROM base AS dev
ENV NODE_ENV=development
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
EXPOSE 3000
CMD ["npm", "run", "start:dev"]

# ---------------------------------------------------------------------------
# build: compila o Nest e gera o Prisma Client
# ---------------------------------------------------------------------------
FROM base AS build
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npx prisma generate && npm run build

# ---------------------------------------------------------------------------
# production: usado no deploy via docker-compose.prod.yml
# node_modules completo é mantido porque o entrypoint roda `prisma migrate
# deploy`, que precisa do CLI do Prisma (devDependency)
# ---------------------------------------------------------------------------
FROM base AS production
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/src ./src
COPY --from=build /app/package*.json ./
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
