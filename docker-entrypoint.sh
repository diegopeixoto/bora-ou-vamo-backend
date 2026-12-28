#!/bin/sh
set -e

echo "Aplicando migrations (prisma migrate deploy)..."
npx prisma migrate deploy

# Em produção (NODE_ENV=production) o seed grava só o catálogo (treinos e
# conquistas) e, se ainda não houver admin, cria o primeiro a partir de
# ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD. As contas de demonstração
# (admin@admin.com etc.) só são criadas com SEED_DEMO_DATA=true, que é para
# homologação e nunca para o ambiente real. RUN_SEED=false pula o seed inteiro.
if [ "${RUN_SEED:-true}" = "true" ]; then
  echo "Rodando seed (prisma db seed)..."
  npx prisma db seed
else
  echo "Seed ignorado (RUN_SEED=${RUN_SEED})."
fi

exec node dist/main
