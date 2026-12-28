#!/bin/sh
# Agendador: roda `backup` todo dia em BACKUP_TIME (fuso de TZ).
# Sem configuração, não derruba o deploy: avisa no log e fica parado.
set -u
. /usr/local/lib/backup-lib.sh

trap 'log "encerrando"; exit 0' TERM INT

nap() {
  sleep "$1" &
  wait $!
}

BACKUP_TIME="${BACKUP_TIME:-03:00}"

missing="$(missing_config)"
while [ -n "$missing" ]; do
  log "=================================================================="
  log "BACKUP DESLIGADO: faltam as variáveis:$missing"
  log "Banco e documentos NÃO estão sendo copiados para fora do servidor."
  log "Configure no painel (docs/backup.md) e faça um novo deploy."
  log "=================================================================="
  nap 86400
done

log "agendado para ${BACKUP_TIME} (${TZ:-UTC}) todos os dias"
if [ -f /staging/.last-success ]; then
  log "último backup com sucesso: $(cat /staging/.last-success)"
else
  log "nenhum backup com sucesso registrado neste servidor ainda"
fi

if [ "${BACKUP_ON_START:-false}" = "true" ]; then
  log "BACKUP_ON_START=true: rodando agora"
  /usr/local/bin/backup || true
fi

while true; do
  now="$(date +%s)"
  target="$(date -d "$BACKUP_TIME" +%s 2>/dev/null)" || {
    log "BACKUP_TIME inválido ('$BACKUP_TIME'); use HH:MM. Usando 03:00."
    BACKUP_TIME="03:00"
    continue
  }
  [ "$target" -gt "$now" ] || target=$((target + 86400))
  nap $((target - now))
  /usr/local/bin/backup || true
  nap 61
done
