#!/bin/sh
# Restauração a partir do backup externo. Passo a passo: docs/backup.md
set -eu
. /usr/local/lib/backup-lib.sh

usage() {
  cat <<USAGE
Uso: restore <comando> [snapshot]

  snapshots        lista os backups disponíveis (tag db = banco, files = documentos)
  verify [snap]    testa o backup do banco: restaura em um banco temporário,
                   mostra contagens e apaga. Não toca nos dados reais.
  db [snap]        restaura o banco. O banco atual NÃO é apagado: é renomeado
                   para <nome>_antes_<data>. Exige CONFIRM=<nome do banco>.
  files [snap]     devolve os documentos ao bucket do MinIO (não apaga os
                   que já existem lá). Exige CONFIRM=yes.

[snap] é o ID mostrado em 'restore snapshots'. Sem ele, usa o mais recente.
USAGE
}

cmd="${1:-}"
snap="${2:-latest}"
case "$cmd" in
  snapshots | verify | db | files) ;;
  *)
    usage
    exit 1
    ;;
esac

load_config

admin_sql() {
  psql --dbname=postgres --no-psqlrc --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -c "$1"
}

# Restaura o dump do snapshot em um banco novo (vazio) chamado $1.
restore_into() {
  target_db="$1"
  admin_sql "DROP DATABASE IF EXISTS \"$target_db\""
  admin_sql "CREATE DATABASE \"$target_db\""
  restic dump --host "$RESTIC_HOST" --tag db "$snap" "/$DB_DUMP_NAME" > "$STAGING_DIR/.restore.dump"
  pg_restore --dbname="$target_db" --no-owner --no-privileges --exit-on-error "$STAGING_DIR/.restore.dump"
  rm -f "$STAGING_DIR/.restore.dump"
}

summary() {
  psql --dbname="$1" --no-psqlrc --quiet -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) AS tabelas FROM information_schema.tables WHERE table_schema = 'public';
SELECT relname AS tabela, n_live_tup AS linhas_aprox
  FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 10;
SQL
}

case "$cmd" in
  snapshots)
    restic snapshots --host "$RESTIC_HOST"
    ;;

  verify)
    check_db="${PGDATABASE}_restore_check"
    log "restaurando o backup do banco ($snap) em $check_db"
    restore_into "$check_db"
    psql --dbname="$check_db" --no-psqlrc --quiet -c "ANALYZE" >/dev/null
    summary "$check_db"
    admin_sql "DROP DATABASE \"$check_db\""
    log "OK: o backup do banco restaura sem erros. Banco temporário removido."
    ;;

  db)
    if [ "${CONFIRM:-}" != "$PGDATABASE" ]; then
      die "isto troca o banco '$PGDATABASE' pelo conteúdo do backup. Pare a API antes e rode de novo com CONFIRM=$PGDATABASE"
    fi
    stamp="$(date +%Y%m%d_%H%M%S)"
    new_db="${PGDATABASE}_restore_${stamp}"
    old_db="${PGDATABASE}_antes_${stamp}"
    log "restaurando o backup ($snap) em $new_db"
    restore_into "$new_db"
    log "trocando: $PGDATABASE -> $old_db, $new_db -> $PGDATABASE"
    admin_sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$PGDATABASE', '$new_db') AND pid <> pg_backend_pid()" >/dev/null
    psql --dbname=postgres --no-psqlrc --quiet -v ON_ERROR_STOP=1 --single-transaction \
      -c "ALTER DATABASE \"$PGDATABASE\" RENAME TO \"$old_db\"" \
      -c "ALTER DATABASE \"$new_db\" RENAME TO \"$PGDATABASE\""
    psql --no-psqlrc --quiet -c "ANALYZE" >/dev/null
    summary "$PGDATABASE"
    log "banco restaurado. O anterior ficou guardado como '$old_db'."
    log "Suba a API de novo. Quando conferir que está tudo certo, apague o antigo:"
    log "  psql -d postgres -c 'DROP DATABASE \"$old_db\"'"
    ;;

  files)
    if [ "${CONFIRM:-}" != "yes" ]; then
      die "isto copia os documentos do backup para o bucket '$SRC_BUCKET'. Rode de novo com CONFIRM=yes"
    fi
    out="$STAGING_DIR/.restore-files"
    rm -rf "$out"
    log "baixando os documentos do backup ($snap)"
    restic restore --host "$RESTIC_HOST" --tag files "$snap" --target "$out"
    rclone mkdir "src:$SRC_BUCKET"
    log "enviando para o bucket $SRC_BUCKET"
    rclone copy "$out$FILES_DIR" "src:$SRC_BUCKET" --stats-one-line --stats 0
    log "documentos no bucket: $(rclone size "src:$SRC_BUCKET" | tr '\n' ' ')"
    rm -rf "$out"
    log "documentos restaurados."
    ;;
esac
