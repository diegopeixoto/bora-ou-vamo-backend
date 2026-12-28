# Backup e restauração

Em produção, Postgres, Redis e MinIO guardam os dados em volumes Docker do mesmo servidor. Se o servidor ou o disco se perder, o banco e os documentos de KYC vão junto. O serviço `backup` do `docker-compose.prod.yml` copia os dois para fora do servidor todos os dias.

## O que é copiado

| Dado | Como | Vai para o backup? |
|------|------|--------------------|
| Banco Postgres | `pg_dump` em formato custom | Sim |
| Documentos e imagens (bucket do MinIO: KYC, avatares, capas) | cópia pela API S3 | Sim |
| Redis | só contadores de rate limit | Não, não há o que recuperar |
| Variáveis de ambiente do Coolify (senhas, segredos JWT, chaves) | | **Não.** Guarde uma cópia em um gerenciador de senhas |

O destino é um repositório [restic](https://restic.net) em um bucket S3 de outro provedor. Tudo sai do servidor já criptografado com `BACKUP_PASSWORD`, então o provedor do bucket não consegue ler os documentos.

- Horário: todo dia às 03:00 (horário de Brasília). No pior caso perde-se o que foi criado desde o último backup, até 24 horas.
- Retenção: 7 backups diários, 4 semanais e 6 mensais. Os mais antigos são apagados sozinhos.
- Domingo: além do backup, o restic confere a integridade de uma amostra do repositório.

## Como ligar (uma vez)

Enquanto as variáveis abaixo não existirem, o serviço sobe, escreve `BACKUP DESLIGADO` no log e não faz nada. O deploy não quebra, mas nada está sendo copiado.

1. **Crie um bucket privado em um provedor fora do servidor.** Qualquer serviço compatível com S3 serve: Backblaze B2, Cloudflare R2, AWS S3, Wasabi. Não use o MinIO do próprio servidor.
2. **Crie uma chave de acesso** com leitura, escrita e exclusão apenas nesse bucket.
3. **Gere a senha de criptografia**, por exemplo com `openssl rand -base64 32`, e guarde em um gerenciador de senhas. **Sem essa senha o backup não abre, e não existe forma de recuperá-la.**
4. **No Coolify**, nas variáveis de ambiente do backend, defina:

   | Variável | Exemplo | Obrigatória |
   |----------|---------|-------------|
   | `BACKUP_S3_ENDPOINT` | `s3.us-east-005.backblazeb2.com` (B2), `<conta>.r2.cloudflarestorage.com` (R2), `s3.sa-east-1.amazonaws.com` (AWS) | Sim |
   | `BACKUP_S3_BUCKET` | `bora-ou-vamo-backup` | Sim |
   | `BACKUP_S3_ACCESS_KEY` | id da chave | Sim |
   | `BACKUP_S3_SECRET_KEY` | segredo da chave | Sim |
   | `BACKUP_PASSWORD` | a senha do passo 3 | Sim |
   | `BACKUP_S3_REGION` | `sa-east-1` na AWS, `auto` no R2 | Depende do provedor |
   | `BACKUP_HEALTHCHECK_URL` | URL de ping do [healthchecks.io](https://healthchecks.io) ou similar | Recomendada |
   | `BACKUP_TIME` | `03:00` | Não |
   | `BACKUP_TZ` | `America/Sao_Paulo` | Não |
   | `BACKUP_KEEP_DAILY` / `_WEEKLY` / `_MONTHLY` | `7` / `4` / `6` | Não |
   | `BACKUP_PREFIX` | `bora-ou-vamo` (pasta dentro do bucket) | Não |

5. **Faça o deploy** e abra o log do serviço `backup`. Deve aparecer `agendado para 03:00 (America/Sao_Paulo) todos os dias`.
6. **Rode o primeiro backup na hora e teste a restauração**, pelo terminal do container `backup` no Coolify (ou `docker exec -it <container do backup> sh` no servidor):

   ```sh
   backup            # roda um backup completo agora
   restore verify    # restaura o banco em um banco temporário, mostra as contagens e apaga
   ```

   Se os dois terminarem sem erro, o backup está funcionando.

### Aviso quando o backup falha

Um backup que para de rodar em silêncio é o defeito mais comum. Com `BACKUP_HEALTHCHECK_URL` definida, o serviço avisa o monitor no início, no sucesso e na falha de cada execução. Configure o monitor para esperar um ping por dia e ele manda e-mail quando o backup falhar ou não rodar.

Sem monitor, a única forma de saber é abrir o log do serviço `backup` e procurar `backup concluído` ou `BACKUP FALHOU`.

### Espaço em disco

Para criptografar os documentos, o serviço mantém uma cópia local deles no volume `backup_staging`. Isso dobra o espaço que os documentos ocupam no servidor. O dump do banco não usa disco local.

## Restauração

Os comandos rodam dentro do container `backup`.

```sh
restore snapshots     # lista os backups (tag db = banco, files = documentos)
restore verify        # testa o backup do banco sem tocar nos dados reais
```

Em todos os comandos, o último argumento opcional é o ID de um snapshot da lista. Sem ele, vale o backup mais recente.

### Restaurar o banco

1. Pare a API (no Coolify, ou `docker stop <container da api>`), para ninguém gravar durante a troca.
2. No container `backup`:

   ```sh
   CONFIRM=bora_vamo restore db            # backup mais recente
   CONFIRM=bora_vamo restore db 16b0d364   # ou um backup específico
   ```

   `CONFIRM` precisa ser o nome do banco (`POSTGRES_DB`). O backup é restaurado em um banco novo e só depois os nomes são trocados. O banco que estava no ar **não é apagado**: fica como `bora_vamo_antes_<data>`.
3. Suba a API de novo e confira o sistema.
4. Quando estiver tudo certo, apague o banco antigo com o comando que o `restore` imprime no final.

Para desfazer uma restauração, renomeie os bancos de volta com `ALTER DATABASE ... RENAME TO ...`.

### Restaurar os documentos

```sh
CONFIRM=yes restore files
```

Copia os arquivos do backup de volta para o bucket do MinIO. Não apaga nada que já esteja lá.

### Servidor perdido

1. Suba o stack em um servidor novo com as **mesmas** variáveis do Coolify, incluindo as `BACKUP_*` e os segredos JWT.
2. Espere o deploy terminar (a API cria o banco vazio com as migrations).
3. Pare a API e rode `CONFIRM=bora_vamo restore db` e `CONFIRM=yes restore files`.
4. Suba a API.

Faça isso antes das 03:00, ou deixe `BACKUP_TIME` em outro horário durante a recuperação, para o backup agendado não rodar com o banco ainda vazio. Mesmo que rode, os backups anteriores continuam no repositório.

### Abrir o backup sem o servidor

Com o [restic](https://restic.net) instalado em qualquer máquina:

```sh
export RESTIC_REPOSITORY="s3:https://<BACKUP_S3_ENDPOINT>/<BACKUP_S3_BUCKET>/bora-ou-vamo"
export RESTIC_PASSWORD="<BACKUP_PASSWORD>"
export AWS_ACCESS_KEY_ID="<BACKUP_S3_ACCESS_KEY>"
export AWS_SECRET_ACCESS_KEY="<BACKUP_S3_SECRET_KEY>"

restic snapshots
restic dump --tag db latest /bora_vamo.dump > bora_vamo.dump     # abre com pg_restore
restic restore --tag files latest --target ./documentos
```

## Teste periódico

Backup que nunca foi restaurado não é garantia. Rode `restore verify` uma vez por mês e depois de qualquer mudança em Postgres, MinIO ou neste serviço.

## Imagem do MinIO

A MinIO removeu as imagens oficiais `minio/minio` e `minio/mc` do Docker Hub e parou de publicar versões da edição open source. `minio/minio:latest` não pode mais ser baixada: um servidor novo, ou um servidor que limpasse o cache de imagens, não conseguiria subir o MinIO.

Os dois compose usam agora `ghcr.io/coollabsio/minio:RELEASE.2025-10-15T17-29-55Z`: a última release oficial, compilada do código-fonte pela coollabs (o time do Coolify). A versão é fixa para o deploy não mudar de versão sozinho.

A edição open source não recebe mais correções, então isso é uma solução de continuidade. O caminho definitivo é mover os documentos para um bucket gerenciado (R2, B2 ou S3). A API já fala S3; a mudança seria nas variáveis `S3_*` e em uma cópia única dos arquivos.

## Arquivos

| Arquivo | Função |
|---------|--------|
| `backup/Dockerfile` | imagem do serviço (Postgres 16 client + restic + rclone) |
| `backup/entrypoint.sh` | agendador diário |
| `backup/backup.sh` | comando `backup` |
| `backup/restore.sh` | comando `restore` |
| `backup/lib.sh` | leitura das variáveis |

Ao subir a versão major do Postgres no compose, suba também a imagem base em `backup/Dockerfile`: o `pg_dump` precisa ser da mesma versão do servidor ou mais novo.
