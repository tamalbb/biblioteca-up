#!/bin/bash
# Crea la función biblioteca-sql dentro de las subredes privadas (sin internet), con el grupo
# de seguridad de administración, que la base acepta en el puerto 3306.
set -euo pipefail
PILA="biblioteca-base"
salida() { aws cloudformation describe-stacks --stack-name "$PILA" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
cuenta="$(aws sts get-caller-identity --query Account --output text)"
cd "$(dirname "$0")"
rm -rf paquete && mkdir paquete && cp index.mjs paquete/ && cd paquete
npm init -y >/dev/null && npm install mysql2 --silent --no-audit --no-fund
curl -fsS -o us-east-2-bundle.pem https://truststore.pki.rds.amazonaws.com/us-east-2/us-east-2-bundle.pem
zip -qr ../sql.zip . && cd ..
aws iam create-role --role-name biblioteca-sql-lambda --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
aws iam attach-role-policy --role-name biblioteca-sql-lambda --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole
sleep 15
aws lambda create-function --function-name biblioteca-sql --runtime nodejs22.x --handler index.handler \
  --role "arn:aws:iam::${cuenta}:role/biblioteca-sql-lambda" --zip-file fileb://sql.zip --timeout 30 --memory-size 256 \
  --vpc-config "SubnetIds=$(salida SubredesPrivadas),SecurityGroupIds=$(salida SgAdministracion)" \
  --tags proyecto=biblioteca,equipo=Up,ambiente=produccion >/dev/null
aws lambda wait function-active-v2 --function-name biblioteca-sql
echo "Función biblioteca-sql lista."
