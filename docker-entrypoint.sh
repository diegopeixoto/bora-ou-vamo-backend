#!/bin/sh
set -e

echo "Aplicando migrations (prisma migrate deploy)..."
npx prisma migrate deploy

# Liga no Coolify com RUN_SEED=true (ou omitido). Depois do 1º deploy ok, pode setar RUN_SEED=false.
if [ "${RUN_SEED:-true}" = "true" ]; then
  echo "Rodando seed (prisma db seed)..."
  npx prisma db seed
else
  echo "Seed ignorado (RUN_SEED=${RUN_SEED})."
fi

exec node dist/main
