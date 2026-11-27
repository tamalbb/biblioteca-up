#!/bin/bash
# Destruye la pila de la app (balanceador, CloudFront, ECS) para no consumir créditos entre sesiones.
# Se conservan la base de datos, los secretos, el bucket y las imágenes de ECR.
set -euo pipefail
echo "Inicio: $(date -u +%T)"
aws cloudformation delete-stack --stack-name biblioteca-app
aws cloudformation wait stack-delete-complete --stack-name biblioteca-app
echo "Pila biblioteca-app eliminada: $(date -u +%T)"
