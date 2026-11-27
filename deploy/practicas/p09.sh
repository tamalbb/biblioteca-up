#!/bin/bash
# P09 · Función Lambda + API HTTP pública.  Uso: ./p09.sh crear | probar | frio | memoria <MB>
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
F=biblioteca-prestamos-activos; ROL=biblioteca-lambda-p09
api() { aws apigatewayv2 get-apis --query "Items[?Name=='$F'].ApiEndpoint|[0]" --output text; }
inv() { aws lambda invoke --function-name $F --payload '{"alumno":"A2023001"}' --cli-binary-format raw-in-base64-out --log-type Tail /tmp/out.json --query LogResult --output text | base64 -d | grep REPORT | sed 's/RequestId: [^ ]*//;s/\t/ /g'; }
case "${1:-}" in
crear)
  aws iam create-role --role-name $ROL --tags $TAGS_CLI --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  aws iam attach-role-policy --role-name $ROL --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
  aws iam put-role-policy --role-name $ROL --policy-name consultar-prestamos --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"dynamodb:Query\",\"Resource\":\"arn:aws:dynamodb:$REGION:$CUENTA:table/biblioteca-prestamos\"}]}"
  sleep 12; (cd ../serverless && rm -f f.zip && zip -q f.zip index.mjs)
  aws lambda create-function --function-name $F --runtime nodejs22.x --handler index.handler --zip-file fileb://../serverless/f.zip \
    --role arn:aws:iam::$CUENTA:role/$ROL --memory-size 512 --timeout 5 --architectures arm64 --tags proyecto=biblioteca,equipo=Up,ambiente=produccion >/dev/null
  aws lambda wait function-active-v2 --function-name $F
  aws apigatewayv2 create-api --name $F --protocol-type HTTP --target arn:aws:lambda:$REGION:$CUENTA:function:$F --route-key 'GET /prestamos/{alumno}' --tags proyecto=biblioteca,equipo=Up,ambiente=produccion >/dev/null
  aws lambda add-permission --function-name $F --statement-id api --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:$REGION:$CUENTA:$(aws apigatewayv2 get-apis --query "Items[?Name=='$F'].ApiId|[0]" --output text)/*" >/dev/null
  aws lambda get-function-configuration --function-name $F --query '{funcion:FunctionName,motor:Runtime,memoriaMB:MemorySize,tiempoMaximoS:Timeout,arquitectura:Architectures[0],rol:Role}' --output yaml
  echo "API: $(api)/prestamos/A2023001" ;;
probar)
  echo "== $(t) Invocación desde la CLI (evento de prueba)"; inv; cat /tmp/out.json | jq -c '.body|fromjson|{alumno,activos}'
  echo "== $(t) Invocación por la API pública: GET $(api)/prestamos/A2023001"; curl -s -w '\nHTTP %{http_code} en %{time_total} s\n' $(api)/prestamos/A2023001 ;;
frio)
  aws lambda update-function-configuration --function-name $F --description "frio $(date +%s)" >/dev/null; aws lambda wait function-updated-v2 --function-name $F
  echo "== $(t) Arranque en frío (contenedor nuevo):"; inv
  echo "== $(t) Inmediatamente después (contenedor caliente):"; inv; inv ;;
memoria)
  aws lambda update-function-configuration --function-name $F --memory-size ${2:-128} >/dev/null; aws lambda wait function-updated-v2 --function-name $F
  echo "== $(t) Memoria ${2:-128} MB  frío:"; inv; echo "   caliente:"; inv; inv ;;
*) echo "Uso: $0 crear | probar | frio | memoria <MB>"; exit 1 ;;
esac
