FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY server/package.json server/package.json
RUN npm ci
COPY packages/shared packages/shared
COPY server server
RUN sed -i -e 's|http://deb.debian.org/debian-security|https://repo.huaweicloud.com/debian-security|g' -e 's|http://deb.debian.org/debian|https://repo.huaweicloud.com/debian|g' /etc/apt/sources.list.d/debian.sources && apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/* && npm run build:shared && npm run build:server

FROM node:22-bookworm-slim
WORKDIR /app
RUN sed -i -e 's|http://deb.debian.org/debian-security|https://repo.huaweicloud.com/debian-security|g' -e 's|http://deb.debian.org/debian|https://repo.huaweicloud.com/debian|g' /etc/apt/sources.list.d/debian.sources && apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/server ./server
COPY package.json package-lock.json ./
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy --schema server/prisma/schema.prisma && node server/dist/index.js"]
