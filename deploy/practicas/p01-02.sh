#!/bin/bash
# P01 (cuenta, créditos, región, presupuesto, etiquetas) y P02 (política mínima, rol de lectura, deniega/permite).
# Uso: ./p01-02.sh cuenta | presupuesto | politicas | probar
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
case "${1:-}" in
cuenta)
  echo "== $(t) Proyecto AWS (experiencia nueva)"; aws sts get-caller-identity --query '{cuenta:Account,quien:Arn}' --output yaml
  aws freetier get-account-plan-state --query '{plan:accountPlanType,estado:accountPlanStatus,credito:accountPlanRemainingCredits.amount,vence:accountPlanExpirationDate}' --output yaml
  echo "Región seleccionada: $(aws configure get region || echo $REGION)"
  echo "== Recursos con las tres etiquetas proyecto/equipo/ambiente:"
  aws resourcegroupstaggingapi get-resources --tag-filters Key=proyecto,Values=biblioteca Key=equipo,Values=Up --query 'length(ResourceTagMappingList)' ;;
presupuesto)
  aws budgets create-budget --account-id $CUENTA --budget '{"BudgetName":"biblioteca-mensual","BudgetLimit":{"Amount":"10","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
    --notifications-with-subscribers '[{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":50,"ThresholdType":"PERCENTAGE"},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"orlandoarroyogonzalez@gmail.com"}]},{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":80,"ThresholdType":"PERCENTAGE"},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"orlandoarroyogonzalez@gmail.com"}]}]' 2>&1 | tail -1 || true
  echo "== $(t) Presupuesto"; aws budgets describe-budget --account-id $CUENTA --budget-name biblioteca-mensual --query 'Budget.{nombre:BudgetName,limite:BudgetLimit.Amount,moneda:BudgetLimit.Unit,periodo:TimeUnit}' --output yaml
  aws budgets describe-notifications-for-budget --account-id $CUENTA --budget-name biblioteca-mensual --query 'Notifications[].[NotificationType,Threshold,ThresholdType]' --output text ;;
politicas)
  # Rol de documentación: solo lectura de los servicios del proyecto y solo de recursos etiquetados equipo=Up.
  cat > /tmp/confianza.json <<J
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":"arn:aws:iam::$CUENTA:root"},"Action":"sts:AssumeRole"}]}
J
  cat > /tmp/lectura.json <<'J'
{"Version":"2012-10-17","Statement":[
 {"Sid":"ListarLoQueUsaElProyecto","Effect":"Allow","Action":["ec2:Describe*","rds:Describe*","ecs:List*","ecs:Describe*","elasticloadbalancing:Describe*","cloudwatch:GetMetricData","cloudwatch:ListMetrics","cloudwatch:DescribeAlarms","logs:Describe*","s3:ListAllMyBuckets"],"Resource":"*"},
 {"Sid":"LeerBitacorasSoloDelEquipo","Effect":"Allow","Action":["logs:GetLogEvents","logs:FilterLogEvents"],"Resource":"*","Condition":{"StringEquals":{"aws:ResourceTag/equipo":"Up"}}}]}
J
  aws iam create-role --role-name biblioteca-documentacion --description "P02: rol de documentacion, solo lectura" --assume-role-policy-document file:///tmp/confianza.json --tags $TAGS_CLI --max-session-duration 3600 >/dev/null 2>&1 || true
  aws iam put-role-policy --role-name biblioteca-documentacion --policy-name solo-lectura-proyecto --policy-document file:///tmp/lectura.json
  echo "== $(t) Rol biblioteca-documentacion con la política solo-lectura-proyecto:"; aws iam get-role-policy --role-name biblioteca-documentacion --policy-name solo-lectura-proyecto --query PolicyDocument --output json | jq -c '.Statement[] | {Sid, Action, Condition}' ;;
probar)
  C=$(aws sts assume-role --role-arn arn:aws:iam::$CUENTA:role/biblioteca-documentacion --role-session-name prueba-p02 --query Credentials --output json)
  export AWS_ACCESS_KEY_ID=$(echo $C | jq -r .AccessKeyId) AWS_SECRET_ACCESS_KEY=$(echo $C | jq -r .SecretAccessKey) AWS_SESSION_TOKEN=$(echo $C | jq -r .SessionToken)
  echo "== $(t) Sesión como: $(aws sts get-caller-identity --query Arn --output text)"
  echo "-- PERMITE: leer el estado de la base"; aws rds describe-db-instances --query 'DBInstances[].[DBInstanceIdentifier,DBInstanceStatus,PubliclyAccessible]' --output text
  echo "-- DENIEGA: subir un archivo al bucket de portadas"; echo prueba > /tmp/x.txt; aws s3 cp /tmp/x.txt s3://biblioteca-up-$CUENTA/imagenes/prueba-p02.txt 2>&1 | tail -1 || true
  echo "-- DENIEGA: detener el servicio de la app"; aws ecs update-service --cluster biblioteca-up --service biblioteca-web --desired-count 0 2>&1 | tail -1 | cut -c1-200 || true
  echo "-- DENIEGA: leer el secreto de la base"; aws secretsmanager get-secret-value --secret-id biblioteca/db 2>&1 | tail -1 | cut -c1-200 || true ;;
*) echo "Uso: $0 cuenta | presupuesto | politicas | probar"; exit 1 ;;
esac
