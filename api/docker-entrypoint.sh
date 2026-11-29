#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS_ON_BOOT:-false}" = "true" ]; then
  echo "[boot] Running Prisma migrations..."
  DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy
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
