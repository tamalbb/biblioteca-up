#!/bin/bash
# Práctica 14 · Rotación de la clave de biblioteca_app sin tocar el código.
# Ejecutar en el servidor autorizado (el mismo desde el que se corrió base-de-datos.sql),
# con el cliente mysql instalado y la cuenta administradora de RDS.
set -euo pipefail

REGION="us-east-2"
SECRET_ID="biblioteca/db"

secreto="$(aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --region "$REGION" --query SecretString --output text)"
host="$(jq -r .host <<<"$secreto")"
usuario="$(jq -r .username <<<"$secreto")"

nueva="$(aws secretsmanager get-random-password --password-length 32 --exclude-punctuation --region "$REGION" --query RandomPassword --output text)"

echo "Inicio de la rotación: $(date -Is)"
read -r -p "Usuario administrador de RDS: " admin
# 1. Cambia la clave en MySQL. Las conexiones ya abiertas siguen funcionando; las nuevas
#    con la clave anterior serán rechazadas y la app volverá a leer el secreto.
#    La sentencia va por la entrada estándar para que la clave no aparezca en la lista de procesos.
#    rds-global-bundle.pem: https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
mysql --host="$host" --user="$admin" -p --ssl-mode=VERIFY_IDENTITY --ssl-ca="$HOME/rds-global-bundle.pem" \
  <<<"ALTER USER '${usuario}'@'%' IDENTIFIED BY '${nueva}' REQUIRE SSL;"
# 2. Guarda la clave nueva como versión vigente del secreto.
aws secretsmanager put-secret-value --secret-id "$SECRET_ID" --region "$REGION" \
  --secret-string "$(jq --arg p "$nueva" '.password = $p' <<<"$secreto")" >/dev/null
echo "Rotación terminada: $(date -Is). Verifiquen https://TU_DOMINIO/salud y un inicio de sesión."
