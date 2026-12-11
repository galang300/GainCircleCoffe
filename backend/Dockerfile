# Backend Express Gain Circle Coffee. Dipakai untuk Render (Runtime Docker) dan docker-compose lokal.
# slim (glibc), bukan alpine: bcrypt adalah modul native dan punya binary siap pakai untuk glibc.
FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY migrations ./migrations

USER node
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||5000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Migrasi idempoten (tercatat di schema_migrations), lalu jalankan server
CMD ["sh", "-c", "node src/db/migrate.js && exec node src/server.js"]
