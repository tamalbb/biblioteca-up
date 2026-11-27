#!/bin/bash
# Práctica 15 · Restauración a un punto en el tiempo, cronometrada.
# Uso: ./prueba-restauracion.sh "2026-11-28T18:05:00Z"   (un instante ANTES del DELETE, en UTC)
# Deja la bitácora con horas exactas en restauracion-<fecha>.log
set -euo pipefail

REGION="us-east-2"
ORIGEN="biblioteca-db"
DESTINO="biblioteca-db-restaurada"
SECRET_ID="biblioteca/db"
PUNTO="${1:?Indica el instante a restaurar en UTC, por ejemplo 2026-11-28T18:05:00Z}"
LOG="restauracion-$(date +%Y%m%d-%H%M%S).log"

marca() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*" | tee -a "$LOG"; }

# La instancia nueva hereda red, grupo de seguridad y clase de la original.
info="$(aws rds describe-db-instances --db-instance-identifier "$ORIGEN" --region "$REGION" --query 'DBInstances[0]')"
subredes="$(jq -r .DBSubnetGroup.DBSubnetGroupName <<<"$info")"
grupos="$(jq -r '[.VpcSecurityGroups[].VpcSecurityGroupId] | join(" ")' <<<"$info")"
clase="$(jq -r .DBInstanceClass <<<"$info")"
marca "Hora restaurable más reciente: $(jq -r .LatestRestorableTime <<<"$info")"

marca "INICIO (cronómetro) restauración de $ORIGEN a $PUNTO"
# shellcheck disable=SC2086
aws rds restore-db-instance-to-point-in-time --region "$REGION" \
  --source-db-instance-identifier "$ORIGEN" --target-db-instance-identifier "$DESTINO" \
  --restore-time "$PUNTO" --db-subnet-group-name "$subredes" --vpc-security-group-ids $grupos \
  --db-instance-class "$clase" --no-publicly-accessible --no-multi-az \
  --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=restauracion >/dev/null

aws rds wait db-instance-available --db-instance-identifier "$DESTINO" --region "$REGION"
endpoint="$(aws rds describe-db-instances --db-instance-identifier "$DESTINO" --region "$REGION" --query 'DBInstances[0].Endpoint.Address' --output text)"
marca "Instancia restaurada disponible: $endpoint"

# La app lee el host del secreto (práctica 14): cambiarlo basta para apuntarla a la instancia nueva.
secreto="$(aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --region "$REGION" --query SecretString --output text)"
aws secretsmanager put-secret-value --secret-id "$SECRET_ID" --region "$REGION" \
  --secret-string "$(jq --arg h "$endpoint" '.host = $h' <<<"$secreto")" >/dev/null
marca "Secreto actualizado. La app cambia de base en un máximo de 5 minutos (o forcen un despliegue nuevo)."
marca "Detengan el cronómetro cuando /salud responda y verifiquen el dato testigo con testigo.sql."
