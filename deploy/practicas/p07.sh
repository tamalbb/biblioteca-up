#!/bin/bash
# P07 · Tabla DynamoDB bajo demanda y CRUD desde código.  Uso: ./p07.sh crear | crud
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
case "${1:-}" in
crear)
  aws dynamodb create-table --table-name biblioteca-prestamos --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=alumno,AttributeType=S AttributeName=sk,AttributeType=S \
    --key-schema AttributeName=alumno,KeyType=HASH AttributeName=sk,KeyType=RANGE \
    --tags $TAGS_CLI >/dev/null
  aws dynamodb wait table-exists --table-name biblioteca-prestamos
  aws dynamodb describe-table --table-name biblioteca-prestamos --query 'Table.{tabla:TableName,estado:TableStatus,capacidad:BillingModeSummary.BillingMode,claves:KeySchema,cifrado:SSEDescription.Status}' --output yaml ;;
crud)
  cd ../nosql; [ -d node_modules ] || npm i --silent --no-audit --no-fund @aws-sdk/client-dynamodb@3 @aws-sdk/lib-dynamodb@3 >/dev/null
  for o in insertar consultar actualizar eliminar consultar escanear; do echo "-- $(t) node prestamos.mjs $o"; node prestamos.mjs $o; done ;;
*) echo "Uso: $0 crear | crud"; exit 1 ;;
esac
