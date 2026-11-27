#!/bin/bash
# Práctica 14 · Rotación de la clave de biblioteca_app sin que ninguna persona la lea.
# 1) Secrets Manager genera la clave nueva, 2) la cuenta administradora la aplica en MySQL
# (vía la función biblioteca-sql dentro de la VPC), 3) se guarda como versión vigente del secreto.
# Las personas pueden escribir el secreto pero no leerlo (política de la clave KMS y del secreto).
# HOST opcional: endpoint distinto (práctica 15, base restaurada).
set -euo pipefail
cd "$(dirname "$0")"
PILA="biblioteca-base"
salida() { aws cloudformation describe-stacks --stack-name "$PILA" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
host="${HOST:-$(salida BaseDatosEndpoint)}"
echo "Inicio: $(date -u +%T)"
nueva="$(aws secretsmanager get-random-password --password-length 32 --exclude-punctuation --query RandomPassword --output text)"
HOST="$host" ./sql.sh admin "ALTER USER 'biblioteca_app'@'%' IDENTIFIED BY '$nueva' REQUIRE SSL" | jq -c '.resultados[] | [.sql, (.error // "ok")]'
aws secretsmanager put-secret-value --secret-id biblioteca/db --query VersionId --output text --secret-string \
  "$(jq -n --arg h "$host" --arg p "$nueva" '{engine: "mysql", host: $h, port: 3306, username: "biblioteca_app", password: $p, dbname: "biblioteca"}')"
unset nueva
echo "Fin: $(date -u +%T). La app toma la clave nueva al fallar la anterior o en su relectura de 5 minutos."
