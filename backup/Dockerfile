# Imagem do serviço `backup` do docker-compose.prod.yml.
# Parte da imagem do Postgres para que pg_dump/pg_restore tenham exatamente a
# mesma versão major do servidor. Ao subir a versão do Postgres no compose,
# suba aqui também.
FROM postgres:16-alpine

RUN apk add --no-cache restic rclone tzdata curl ca-certificates

COPY lib.sh /usr/local/lib/backup-lib.sh
COPY entrypoint.sh /usr/local/bin/backup-scheduler
COPY backup.sh /usr/local/bin/backup
COPY restore.sh /usr/local/bin/restore
RUN chmod +x /usr/local/bin/backup-scheduler /usr/local/bin/backup /usr/local/bin/restore

ENV TZ=America/Sao_Paulo
VOLUME /staging

ENTRYPOINT ["/usr/local/bin/backup-scheduler"]
