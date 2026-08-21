#!/bin/sh
set -e

echo "Aplicando migrations (prisma migrate deploy)..."
npx prisma migrate deploy

exec node dist/main
