#!/bin/bash
# Uso: ./sql.sh admin|app "SENTENCIA 1" ["SENTENCIA 2" ...]
#      ./sql.sh crear-usuario      (crea biblioteca_app con la clave de biblioteca/db)
#      TLS=false ./sql.sh app "SELECT 1"   (prueba de conexión sin cifrar)
set -euo pipefail
PILA="biblioteca-base"
salida() { aws cloudformation describe-stacks --stack-name "$PILA" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }

quien="$1"; shift
# Desde la práctica 14 solo el rol de la app puede leer biblioteca/db: "app" y "crear-usuario"
# fallan para las personas, y eso es lo esperado.
if [ "$quien" = "app" ] || [ "$quien" = "crear-usuario" ]; then
  app="$(aws secretsmanager get-secret-value --secret-id biblioteca/db --query SecretString --output text)"
fi
if [ "$quien" = "app" ]; then
  cred="$(jq '{host, user: .username, password, database: .dbname}' <<<"$app")"
else
  maestro="$(aws secretsmanager get-secret-value --secret-id "$(salida SecretoMaestroArn)" --query SecretString --output text)"
  cred="$(jq --arg h "${HOST:-$(salida BaseDatosEndpoint)}" '{host: $h, user: .username, password, database: "biblioteca"}' <<<"$maestro")"
fi
if [ "$quien" = "crear-usuario" ]; then
  sqls="$(jq '[
    "CREATE USER IF NOT EXISTS '"'"'\(.username)'"'"'@'"'"'%'"'"' IDENTIFIED BY '"'"'\(.password)'"'"' REQUIRE SSL",
    "ALTER USER '"'"'\(.username)'"'"'@'"'"'%'"'"' IDENTIFIED BY '"'"'\(.password)'"'"' REQUIRE SSL",
    "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON biblioteca.* TO '"'"'\(.username)'"'"'@'"'"'%'"'"'",
    "SHOW GRANTS FOR '"'"'\(.username)'"'"'@'"'"'%'"'"'"
  ]' <<<"$app")"
else
  sqls="$(printf '%s\n' "$@" | jq -R . | jq -s .)"
fi
payload="$(jq -n --argjson c "$cred" --argjson s "$sqls" --argjson t "${TLS:-true}" '$c + {sql: $s, tls: $t}')"
aws lambda invoke --function-name biblioteca-sql --cli-binary-format raw-in-base64-out \
  --payload "$payload" /tmp/sql-salida.json >/dev/null
jq . /tmp/sql-salida.json
rm -f /tmp/sql-salida.json
