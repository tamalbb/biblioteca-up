#!/bin/bash
# Prácticas 10, 11 y 14 · Construye la imagen, la publica en ECR y levanta la app en ECS
# detrás del balanceador y de CloudFront. Uso (en CloudShell, dentro de esta carpeta):
#   ./desplegar-app.sh correo@verificado.com            (VERSION=1.0.1 ./desplegar-app.sh ... para otra versión)
set -euo pipefail
CORREO="${1:?Indica el correo remitente verificado en SES}"
VERSION="${VERSION:-1.0.0}"
REGION="us-east-2"
ETIQUETAS="proyecto=biblioteca equipo=Up ambiente=produccion"
cd "$(dirname "$0")"
CUENTA="$(aws sts get-caller-identity --query Account --output text)"
REGISTRO="$CUENTA.dkr.ecr.$REGION.amazonaws.com"
t() { date -u +%T; }

echo "== $(t) 1. Pila base (exportaciones y rol de la app)"
aws cloudformation deploy --stack-name biblioteca-base --template-file infra/base.yaml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset --tags $ETIQUETAS

echo "== $(t) 2. Registro privado (ECR)"
aws ecr describe-repositories --repository-names biblioteca-up >/dev/null 2>&1 || \
  aws ecr create-repository --repository-name biblioteca-up --image-scanning-configuration scanOnPush=true \
    --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=produccion >/dev/null
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRO" >/dev/null

echo "== $(t) 3. Imagen $VERSION"
inicio=$(date +%s)
docker build -t "biblioteca-up:$VERSION" .
echo "Construcción: $(( $(date +%s) - inicio )) s; tamaño: $(docker images "biblioteca-up:$VERSION" --format '{{.Size}}')"
docker tag "biblioteca-up:$VERSION" "$REGISTRO/biblioteca-up:$VERSION"
docker push --quiet "$REGISTRO/biblioteca-up:$VERSION"

echo "== $(t) 4. Remitente en SES"
if ! aws sesv2 get-email-identity --email-identity "$CORREO" >/dev/null 2>&1; then
  aws sesv2 create-email-identity --email-identity "$CORREO" >/dev/null
  echo "AWS envió un correo de verificación a $CORREO: hay que abrir el enlace."
fi
echo "Verificado: $(aws sesv2 get-email-identity --email-identity "$CORREO" --query VerifiedForSendingStatus --output text)"

echo "== $(t) 5. App (ECS + balanceador + CloudFront)"
LISTA="$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)"
inicio=$(date +%s)
aws cloudformation deploy --stack-name biblioteca-app --template-file infra/app.yaml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides "Imagen=$REGISTRO/biblioteca-up:$VERSION" "CorreoRemitente=$CORREO" "ListaPrefijosCloudFront=$LISTA" \
  --tags $ETIQUETAS
echo "Despliegue: $(( $(date +%s) - inicio )) s"
aws cloudformation describe-stacks --stack-name biblioteca-app --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
echo "== $(t) Listo"
