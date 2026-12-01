#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS_ON_BOOT:-false}" = "true" ]; then
  echo "[boot] Running Prisma migrations..."
  MIGRATE_URL="${DATABASE_URL_UNPOOLED:-$(printf '%s' "$DATABASE_URL" | sed 's/-pooler\././')}"
  for attempt in 1 2 3; do
    if DATABASE_URL="$MIGRATE_URL" npx prisma migrate deploy; then
      break
    fi
    if [ "$attempt" -eq 3 ]; then
      echo "[boot] Prisma migrations failed after 3 attempts"
      exit 1
    fi
    echo "[boot] Migration attempt $attempt failed, retrying in 3s..."
    sleep 3
  done
fi

if [ "${SEED_MYAN_ON_BOOT:-false}" = "true" ]; then
  echo "[boot] Checking if MYAN seed is needed..."
  node -e "
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    p.user.findUnique({ where: { email: 'ceo@myangroup.com' }, select: { id: true } })
      .then(u => { p.\$disconnect(); process.exit(u ? 10 : 0); })
      .catch(e => { console.error(e); p.\$disconnect(); process.exit(1); });
  " && npx ts-node prisma/seed-myan.ts || [ "$?" -eq 10 ]
fi

exec "$@"
