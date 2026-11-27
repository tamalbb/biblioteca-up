#!/bin/bash
# Práctica 14 · Prepara la creación del usuario biblioteca_app sin escribir ninguna clave a mano.
# Se ejecuta en CloudShell normal (con internet). Deja en el bucket, bajo admin/, los archivos
# que la terminal dentro de la VPC necesita; esa terminal no tiene internet, solo llega a S3
# por el punto de enlace gratuito. Los objetos usan cifrado SSE-S3 porque desde la VPC no
# hay acceso a KMS, y se borran en cuanto se usan.
set -euo pipefail

PILA="biblioteca-base"
salida() { aws cloudformation describe-stacks --stack-name "$PILA" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }

BUCKET="$(salida Bucket)"
HOST="$(salida BaseDatosEndpoint)"
MAESTRO="$(salida SecretoMaestroArn)"
CA="us-east-2-bundle.pem"

trabajo="$(mktemp -d)"
trap 'rm -rf "$trabajo"' EXIT
cd "$trabajo"

# Certificados de RDS para verificar el servidor por TLS.
curl -fsS -o "$CA" "https://truststore.pki.rds.amazonaws.com/us-east-2/$CA"

# Opciones del cliente para la cuenta administradora (leídas del secreto que administra RDS).
aws secretsmanager get-secret-value --secret-id "$MAESTRO" --query SecretString --output text \
  | jq -r --arg h "$HOST" '"[client]\nhost=\($h)\nuser=\(.username)\npassword=\(.password)"' > admin.cnf

# Lo mismo para el usuario de la app, desde biblioteca/db.
app="$(aws secretsmanager get-secret-value --secret-id biblioteca/db --query SecretString --output text)"
jq -r '"[client]\nhost=\(.host)\nuser=\(.username)\npassword=\(.password)\ndatabase=\(.dbname)"' <<<"$app" > app.cnf

# Sentencias: usuario con TLS obligatorio y permisos solo sobre la base biblioteca.
jq -r '"CREATE USER IF NOT EXISTS '"'"'\(.username)'"'"'@'"'"'%'"'"' IDENTIFIED BY '"'"'\(.password)'"'"' REQUIRE SSL;\nALTER USER '"'"'\(.username)'"'"'@'"'"'%'"'"' IDENTIFIED BY '"'"'\(.password)'"'"' REQUIRE SSL;\nGRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON biblioteca.* TO '"'"'\(.username)'"'"'@'"'"'%'"'"';"' <<<"$app" > usuario.sql

for f in "$CA" admin.cnf app.cnf usuario.sql; do
  aws s3 cp "$f" "s3://$BUCKET/admin/$f" --sse AES256 --only-show-errors
done
echo "Listo: archivos en s3://$BUCKET/admin/ (se borran al terminar la configuración)."
