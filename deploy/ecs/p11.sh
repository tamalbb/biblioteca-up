#!/bin/bash
# P11 · Evidencias del servicio ECS Fargate de Biblio.  Uso: ./p11.sh tarea | reposicion | cero | uno
set -euo pipefail
export AWS_PAGER=''
C=biblioteca-up; S=biblioteca-web
t() { date -u +%T; }
TG=$(aws elbv2 describe-target-groups --names grupo-destino-contenedores --query 'TargetGroups[0].TargetGroupArn' --output text)
URL=$(aws cloudformation describe-stacks --stack-name biblioteca-app --query 'Stacks[0].Outputs[?OutputKey==`Url`].OutputValue' --output text)
sanos() { aws elbv2 describe-target-health --target-group-arn $TG --query 'length(TargetHealthDescriptions[?TargetHealth.State==`healthy`])'; }
case "${1:-}" in
tarea)
  TD=$(aws ecs describe-services --cluster $C --services $S --query 'services[0].taskDefinition' --output text)
  echo "== $(t) Definición de tarea: ${TD##*/}"
  aws ecs describe-task-definition --task-definition $TD --query 'taskDefinition.{cpu:cpu,memoria:memory,red:networkMode,compatibilidad:requiresCompatibilities[0],rolTarea:taskRoleArn,rolEjecucion:executionRoleArn,imagen:containerDefinitions[0].image,puerto:containerDefinitions[0].portMappings[0].containerPort,variables:containerDefinitions[0].environment[].name,secretos:containerDefinitions[0].secrets[].name,bitacoras:containerDefinitions[0].logConfiguration.options."awslogs-group"}' --output yaml
  echo "== Servicio"
  aws ecs describe-services --cluster $C --services $S --query 'services[0].{deseadas:desiredCount,ejecutando:runningCount,tipo:launchType,ipPublica:networkConfiguration.awsvpcConfiguration.assignPublicIp,subredes:networkConfiguration.awsvpcConfiguration.subnets,grupoSeguridad:networkConfiguration.awsvpcConfiguration.securityGroups}' --output yaml
  echo "== Destinos del balanceador: $(sanos) sano(s)"; echo "== $URL/salud -> $(curl -s $URL/salud)" ;;
reposicion)
  VIEJA=$(aws ecs list-tasks --cluster $C --service-name $S --desired-status RUNNING --query 'taskArns[0]' --output text)
  echo "== $(t) Tarea actual: ${VIEJA##*/}  destinos sanos: $(sanos)"
  i=$(date +%s); aws ecs stop-task --cluster $C --task $VIEJA --reason "P11 prueba de reposicion" >/dev/null
  echo "== $(t) (+0 s) Tarea detenida a propósito"
  nueva=""; corriendo=""; sana=""; caida=""
  while :; do
    s=$(( $(date +%s) - i ))
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 $URL/salud || echo 000)
    [ -z "$caida" ] && [ "$code" != 200 ] && { caida=$s; echo "$(t) (+$s s) La app deja de responder: HTTP $code"; }
    N=$(aws ecs list-tasks --cluster $C --service-name $S --query 'taskArns' --output text | tr '\t' '\n' | grep -v "${VIEJA##*/}" | head -1 || true)
    [ -z "$nueva" ] && [ -n "$N" ] && { nueva=$s; echo "$(t) (+$s s) ECS crea la tarea de reemplazo: ${N##*/}"; }
    if [ -n "$N" ] && [ -z "$corriendo" ]; then
      st=$(aws ecs describe-tasks --cluster $C --tasks $N --query 'tasks[0].lastStatus' --output text)
      [ "$st" = RUNNING ] && { corriendo=$s; echo "$(t) (+$s s) Tarea nueva en RUNNING"; }
    fi
    if [ -n "$corriendo" ] && [ "$(sanos)" -ge 1 ] && [ "$code" = 200 ]; then
      echo "$(t) (+$s s) Balanceador la marca sana y la app responde: $(curl -s $URL/salud)"; break; fi
    sleep 5
  done
  echo "== Reposición completa en $(( $(date +%s) - i )) s (sin servicio desde +${caida:-0} s)" ;;
cero)
  i=$(date +%s); echo "== $(t) Reducir a 0 tareas"
  aws ecs update-service --cluster $C --service $S --desired-count 0 >/dev/null
  aws ecs wait services-stable --cluster $C --services $S
  echo "== $(t) Listo en $(( $(date +%s) - i )) s"
  aws ecs describe-services --cluster $C --services $S --query 'services[0].[serviceName,desiredCount,runningCount,status]' --output text ;;
uno)
  i=$(date +%s); echo "== $(t) Volver a 1 tarea"
  aws ecs update-service --cluster $C --service $S --desired-count 1 >/dev/null
  aws ecs wait services-stable --cluster $C --services $S
  until curl -sf $URL/salud >/dev/null; do sleep 5; done
  echo "== $(t) App de nuevo en línea en $(( $(date +%s) - i )) s: $(curl -s $URL/salud)" ;;
*) echo "Uso: $0 tarea | reposicion | cero | uno"; exit 1 ;;
esac
