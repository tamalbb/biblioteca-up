#!/bin/bash
# P12 · Infraestructura como código con CloudFormation sobre la pila biblioteca-app
# (ECS, balanceador, CloudFront, bitácoras). La base y el bucket están en otra pila y no se tocan.
# Uso: ./p12.sh previsualizar | crear | idempotencia | modificar
set -euo pipefail
cd ~/app
PILA=biblioteca-app
R=596639492392.dkr.ecr.us-east-2.amazonaws.com/biblioteca-up:1.0.0
CORREO=orlandoarroyogonzalez@gmail.com
L=$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing --query 'PrefixLists[0].PrefixListId' --output text)
P="ParameterKey=Imagen,ParameterValue=$R ParameterKey=CorreoRemitente,ParameterValue=$CORREO ParameterKey=ListaPrefijosCloudFront,ParameterValue=$L"
TAGS="Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=produccion"
t() { date -u +%T; }
cambios() { aws cloudformation describe-change-set --stack-name $PILA --change-set-name "$1" \
  --query 'Changes[].ResourceChange.[Action,LogicalResourceId,ResourceType,Replacement]' --output table; }
case "${1:-}" in
previsualizar)
  echo "== $(t) Previsualización: conjunto de cambios p12-crear (aún no crea nada)"
  aws cloudformation create-change-set --stack-name $PILA --change-set-name p12-crear --change-set-type CREATE \
    --template-body file://infra/app.yaml --parameters $P --capabilities CAPABILITY_NAMED_IAM --tags $TAGS >/dev/null
  aws cloudformation wait change-set-create-complete --stack-name $PILA --change-set-name p12-crear
  cambios p12-crear ;;
crear)
  echo "== $(t) INICIO de la creación (aplicar p12-crear)"; i=$(date +%s)
  aws cloudformation execute-change-set --stack-name $PILA --change-set-name p12-crear
  aws cloudformation wait stack-create-complete --stack-name $PILA
  echo "== $(t) Pila creada en $(( $(date +%s) - i )) s"
  aws cloudformation describe-stacks --stack-name $PILA --query 'Stacks[0].[StackStatus,Outputs[?OutputKey==`Url`].OutputValue|[0]]' --output text
  U=$(aws cloudformation describe-stacks --stack-name $PILA --query 'Stacks[0].Outputs[?OutputKey==`Url`].OutputValue' --output text)
  until curl -sf "$U/salud" >/dev/null; do sleep 10; done
  echo "== $(t) App respondiendo en $U ($(( $(date +%s) - i )) s desde el inicio): $(curl -s $U/salud)" ;;
idempotencia)
  echo "== $(t) Segunda ejecución sin cambios"
  aws cloudformation deploy --stack-name $PILA --template-file infra/app.yaml --capabilities CAPABILITY_NAMED_IAM \
    --parameter-overrides Imagen=$R CorreoRemitente=$CORREO ListaPrefijosCloudFront=$L \
    --tags proyecto=biblioteca equipo=Up ambiente=produccion ;;
modificar)
  echo "== $(t) Cambio de una etiqueta: revision=p12"
  aws cloudformation create-change-set --stack-name $PILA --change-set-name p12-etiqueta --change-set-type UPDATE \
    --template-body file://infra/app.yaml --parameters $P --capabilities CAPABILITY_NAMED_IAM \
    --tags $TAGS Key=revision,Value=p12 >/dev/null
  aws cloudformation wait change-set-create-complete --stack-name $PILA --change-set-name p12-etiqueta
  cambios p12-etiqueta
  i=$(date +%s); aws cloudformation execute-change-set --stack-name $PILA --change-set-name p12-etiqueta
  aws cloudformation wait stack-update-complete --stack-name $PILA
  echo "== $(t) Actualizada en $(( $(date +%s) - i )) s: $(aws cloudformation describe-stacks --stack-name $PILA --query 'Stacks[0].StackStatus' --output text)" ;;
*) echo "Uso: $0 previsualizar | crear | idempotencia | modificar"; exit 1 ;;
esac
