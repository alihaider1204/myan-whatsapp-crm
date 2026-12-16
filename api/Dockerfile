FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --legacy-peer-deps && npx prisma generate
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
COPY assets ./assets
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh && npm run build && mkdir -p uploads data/wa-qr-auth && chown -R node:node uploads data
ENV NODE_ENV=production PORT=4000 LOCAL_UPLOAD_PATH=/app/uploads WA_QR_AUTH_DIR=/app/data/wa-qr-auth
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]
