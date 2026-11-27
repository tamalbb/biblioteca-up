#!/bin/bash
# Práctica 15 · Restauración a un punto en el tiempo y cambio de la app a la base restaurada.
# Uso (en CloudShell, carpeta deploy/sql del proyecto): ../respaldo/restaurar.sh 2026-11-27T08:55:00Z
# Cronometra cada etapa y deja la bitácora en ~/restauracion-<hora>.log
set -euo pipefail
PUNTO="${1:?Instante a restaurar en UTC, antes de la pérdida}"
ORIGEN="biblioteca-db"; DESTINO="biblioteca-db-restaurada"
LOG="$HOME/restauracion-$(date -u +%H%M%S).log"
inicio=$(date +%s)
marca() { echo "$(date -u +%T) (+$(( $(date +%s) - inicio )) s) $*" | tee -a "$LOG"; }
cd "$(dirname "$0")/../sql"

marca "INICIO del cronómetro (RTO). Punto a restaurar: $PUNTO"
until [ "$(aws rds describe-db-instances --db-instance-identifier "$ORIGEN" --query 'DBInstances[0].LatestRestorableTime' --output text | cut -c1-19)" \> "${PUNTO:0:19}" ]; do
  marca "Esperando a que el punto sea restaurable..."; sleep 20
done
info="$(aws rds describe-db-instances --db-instance-identifier "$ORIGEN" --query 'DBInstances[0]')"
# shellcheck disable=SC2046
aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier "$ORIGEN" \
  --target-db-instance-identifier "$DESTINO" --restore-time "$PUNTO" \
  --db-instance-class "$(jq -r .DBInstanceClass <<<"$info")" \
  --db-subnet-group-name "$(jq -r .DBSubnetGroup.DBSubnetGroupName <<<"$info")" \
  --vpc-security-group-ids $(jq -r '.VpcSecurityGroups[].VpcSecurityGroupId' <<<"$info") \
  --db-parameter-group-name "$(jq -r '.DBParameterGroups[0].DBParameterGroupName' <<<"$info")" \
  --no-publicly-accessible --no-multi-az --backup-retention-period 1 \
  --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=restauracion >/dev/null
marca "Restauración solicitada"
aws rds wait db-instance-available --db-instance-identifier "$DESTINO"
HOST="$(aws rds describe-db-instances --db-instance-identifier "$DESTINO" --query 'DBInstances[0].Endpoint.Address' --output text)"
marca "Base restaurada disponible: $HOST"
HOST="$HOST" ./rotar.sh >/dev/null
marca "Secreto biblioteca/db apuntando a la base restaurada (clave nueva aplicada)"
aws ecs update-service --cluster biblioteca-up --service biblioteca-web --force-new-deployment >/dev/null
aws ecs wait services-stable --cluster biblioteca-up --services biblioteca-web
marca "App desplegada de nuevo y estable"
url="$(aws cloudformation describe-stacks --stack-name biblioteca-app --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue" --output text)"
marca "Salud pública: $(curl -sS "$url/salud")"
marca "FIN del cronómetro. Bitácora: $LOG"
