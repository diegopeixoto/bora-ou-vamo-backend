#!/bin/sh
# Executa um backup completo agora: dump do Postgres + documentos do MinIO,
# enviados criptografados para o repositório externo. Uso: `backup`
set -eu
. /usr/local/lib/backup-lib.sh
load_config

# Um backup por vez (agendador x execução manual).
LOCK_DIR="$STAGING_DIR/.backup.lock"
mkdir -p "$STAGING_DIR"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  die "já existe um backup em andamento ($LOCK_DIR). Se não houver, apague essa pasta."
fi

finish() {
  code=$?
  rmdir "$LOCK_DIR" 2>/dev/null || true
  if [ "$code" -eq 0 ]; then
    date '+%Y-%m-%dT%H:%M:%S%z' > "$STAGING_DIR/.last-success"
    log "backup concluído"
    ping_monitor ""
  else
    log "BACKUP FALHOU (código $code)"
    ping_monitor "/fail"
  fi
}
trap finish EXIT

ping_monitor "/start"
log "destino: $RESTIC_REPOSITORY"

if ! restic cat config >/dev/null 2>&1; then
  log "repositório ainda não existe; criando (restic init)"
  restic init
fi
restic unlock >/dev/null 2>&1 || true

log "1/4 banco: pg_dump de $PGDATABASE"
restic backup --host "$RESTIC_HOST" --tag db \
  --stdin-filename "$DB_DUMP_NAME" \
  --stdin-from-command -- pg_dump --format=custom --no-owner --no-privileges

log "2/4 documentos: copiando o bucket $SRC_BUCKET"
mkdir -p "$FILES_DIR"
rclone sync "src:$SRC_BUCKET" "$FILES_DIR" --stats-one-line --stats 0
restic backup --host "$RESTIC_HOST" --tag files "$FILES_DIR"

log "3/4 retenção: ${BACKUP_KEEP_DAILY:-7} diários, ${BACKUP_KEEP_WEEKLY:-4} semanais, ${BACKUP_KEEP_MONTHLY:-6} mensais"
restic forget --host "$RESTIC_HOST" --prune \
  --keep-daily "${BACKUP_KEEP_DAILY:-7}" \
  --keep-weekly "${BACKUP_KEEP_WEEKLY:-4}" \
  --keep-monthly "${BACKUP_KEEP_MONTHLY:-6}"

# Domingo: confere a integridade do repositório lendo uma amostra dos dados.
if [ "$(date +%u)" = "7" ] || [ "${BACKUP_FORCE_CHECK:-false}" = "true" ]; then
  log "4/4 verificação de integridade (restic check)"
  restic check --read-data-subset=10%
else
  log "4/4 verificação de integridade: só aos domingos"
fi
