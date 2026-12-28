#!/bin/sh
# Configuração compartilhada por backup, restore e pelo agendador.
# Docs: docs/backup.md

log() {
  echo "[backup] $(date '+%Y-%m-%d %H:%M:%S') $*"
}

die() {
  log "ERRO: $*"
  exit 1
}

# Variáveis que precisam existir para o backup funcionar. Devolve a lista das
# que faltam (vazia = configurado).
missing_config() {
  missing=""
  [ -n "${BACKUP_PASSWORD:-}" ] || missing="$missing BACKUP_PASSWORD"
  if [ -z "${BACKUP_REPOSITORY:-}" ]; then
    [ -n "${BACKUP_S3_ENDPOINT:-}" ] || missing="$missing BACKUP_S3_ENDPOINT"
    [ -n "${BACKUP_S3_BUCKET:-}" ] || missing="$missing BACKUP_S3_BUCKET"
    [ -n "${BACKUP_S3_ACCESS_KEY:-}" ] || missing="$missing BACKUP_S3_ACCESS_KEY"
    [ -n "${BACKUP_S3_SECRET_KEY:-}" ] || missing="$missing BACKUP_S3_SECRET_KEY"
  fi
  echo "$missing"
}

load_config() {
  missing="$(missing_config)"
  [ -z "$missing" ] || die "variáveis não definidas:$missing (ver docs/backup.md)"

  # Destino (restic). BACKUP_REPOSITORY permite usar outro backend do restic
  # (sftp:, b2:, rest: ...) no lugar de um bucket S3.
  if [ -n "${BACKUP_REPOSITORY:-}" ]; then
    export RESTIC_REPOSITORY="$BACKUP_REPOSITORY"
  else
    endpoint="${BACKUP_S3_ENDPOINT#https://}"
    endpoint="${endpoint#http://}"
    endpoint="${endpoint%/}"
    scheme="https"
    case "${BACKUP_S3_ENDPOINT}" in http://*) scheme="http" ;; esac
    export RESTIC_REPOSITORY="s3:${scheme}://${endpoint}/${BACKUP_S3_BUCKET}/${BACKUP_PREFIX:-bora-ou-vamo}"
  fi
  export RESTIC_PASSWORD="$BACKUP_PASSWORD"
  export AWS_ACCESS_KEY_ID="${BACKUP_S3_ACCESS_KEY:-}"
  export AWS_SECRET_ACCESS_KEY="${BACKUP_S3_SECRET_KEY:-}"
  [ -z "${BACKUP_S3_REGION:-}" ] || export AWS_DEFAULT_REGION="$BACKUP_S3_REGION"
  export RESTIC_CACHE_DIR="${STAGING_DIR:-/staging}/.restic-cache"

  # Host fixo: o hostname do container muda a cada deploy e a retenção do
  # restic agrupa snapshots por host.
  RESTIC_HOST="${BACKUP_HOST:-bora-ou-vamo}"

  # Origem 1: Postgres (libpq lê PG* do ambiente)
  export PGHOST="${POSTGRES_HOST:-postgres}"
  export PGPORT="${POSTGRES_PORT:-5432}"
  export PGUSER="${POSTGRES_USER:-postgres}"
  export PGPASSWORD="${POSTGRES_PASSWORD:-}"
  export PGDATABASE="${POSTGRES_DB:-bora_vamo}"
  DB_DUMP_NAME="${PGDATABASE}.dump"

  # Origem 2: bucket de documentos (MinIO), lido pela API S3 com rclone
  export RCLONE_CONFIG=/dev/null
  export RCLONE_CONFIG_SRC_TYPE=s3
  export RCLONE_CONFIG_SRC_PROVIDER=Minio
  export RCLONE_CONFIG_SRC_ENDPOINT="${S3_ENDPOINT:-http://minio:9000}"
  export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="${S3_ACCESS_KEY:-}"
  export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="${S3_SECRET_KEY:-}"
  export RCLONE_CONFIG_SRC_REGION="${S3_REGION:-us-east-1}"
  SRC_BUCKET="${S3_BUCKET:-bora-vamo}"

  STAGING_DIR="${STAGING_DIR:-/staging}"
  FILES_DIR="$STAGING_DIR/files"
}

# Avisa um monitor externo (healthchecks.io ou compatível). Sufixos: /start, /fail, "" (sucesso).
ping_monitor() {
  [ -n "${BACKUP_HEALTHCHECK_URL:-}" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "${BACKUP_HEALTHCHECK_URL%/}$1" \
    || log "aviso: não consegui avisar o monitor ($1)"
}
