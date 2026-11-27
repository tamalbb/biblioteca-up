#!/bin/bash
# P08 · Alta disponibilidad con EC2: plantilla de lanzamiento, balanceador, grupo de escalamiento (2-4) en dos zonas.
# Uso: ./p08.sh crear | balanceo | falla | escalado | cerrar | borrar
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
N=biblioteca-p08
tg() { aws elbv2 describe-target-groups --names $N-destino --query 'TargetGroups[0].TargetGroupArn' --output text; }
dns() { aws elbv2 describe-load-balancers --names $N-alb --query 'LoadBalancers[0].DNSName' --output text; }
sanos() { aws elbv2 describe-target-health --target-group-arn $(tg) --query 'length(TargetHealthDescriptions[?TargetHealth.State==`healthy`])'; }
case "${1:-}" in
crear)
  SGB=$(aws ec2 create-security-group --group-name $N-balanceador --description "P08 balanceador: HTTP desde internet" --vpc-id $VPC --tag-specifications "ResourceType=security-group,Tags=[$TAGS]" --query GroupId --output text)
  aws ec2 authorize-security-group-ingress --group-id $SGB --protocol tcp --port 80 --cidr 0.0.0.0/0 >/dev/null
  SGS=$(aws ec2 create-security-group --group-name $N-servidores --description "P08 servidores: HTTP solo desde el balanceador" --vpc-id $VPC --tag-specifications "ResourceType=security-group,Tags=[$TAGS]" --query GroupId --output text)
  aws ec2 authorize-security-group-ingress --group-id $SGS --protocol tcp --port 80 --source-group $SGB >/dev/null
  cat > /tmp/p08-arranque.sh <<'UD'
#!/bin/bash
dnf install -y nginx
T=$(curl -s -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
ID=$(curl -s -H "X-aws-ec2-metadata-token: $T" http://169.254.169.254/latest/meta-data/instance-id)
AZ=$(curl -s -H "X-aws-ec2-metadata-token: $T" http://169.254.169.254/latest/meta-data/placement/availability-zone)
echo "<!doctype html><meta charset=utf-8><title>Biblio P08</title><h1>Biblio · equipo Up</h1><p>Responde la instancia <b>$ID</b> en <b>$AZ</b></p>" > /usr/share/nginx/html/index.html
echo ok > /usr/share/nginx/html/salud
systemctl enable --now nginx
UD
  aws ec2 create-launch-template --launch-template-name $N-plantilla --tag-specifications "ResourceType=launch-template,Tags=[$TAGS]" --launch-template-data "{
    \"ImageId\":\"$AMI\",\"InstanceType\":\"t3.micro\",\"SecurityGroupIds\":[\"$SGS\"],\"IamInstanceProfile\":{\"Name\":\"biblioteca-ec2\"},
    \"MetadataOptions\":{\"HttpTokens\":\"required\"},\"UserData\":\"$(base64 -w0 /tmp/p08-arranque.sh)\",
    \"TagSpecifications\":[{\"ResourceType\":\"instance\",\"Tags\":[{\"Key\":\"Name\",\"Value\":\"$N-web\"},{\"Key\":\"proyecto\",\"Value\":\"biblioteca\"},{\"Key\":\"equipo\",\"Value\":\"Up\"},{\"Key\":\"ambiente\",\"Value\":\"produccion\"}]}]}" >/dev/null
  aws elbv2 create-target-group --name $N-destino --protocol HTTP --port 80 --vpc-id $VPC --target-type instance \
    --health-check-path /salud --health-check-interval-seconds 10 --healthy-threshold-count 2 --unhealthy-threshold-count 2 --tags $TAGS_CLI >/dev/null
  ALB=$(aws elbv2 create-load-balancer --name $N-alb --subnets $PUB_A $PUB_B --security-groups $SGB --tags $TAGS_CLI --query 'LoadBalancers[0].LoadBalancerArn' --output text)
  aws elbv2 create-listener --load-balancer-arn $ALB --protocol HTTP --port 80 --default-actions Type=forward,TargetGroupArn=$(tg) >/dev/null
  aws autoscaling create-auto-scaling-group --auto-scaling-group-name $N-grupo --launch-template LaunchTemplateName=$N-plantilla,Version='$Latest' \
    --min-size 2 --max-size 4 --desired-capacity 2 --vpc-zone-identifier "$PUB_A,$PUB_B" --target-group-arns $(tg) \
    --health-check-type ELB --health-check-grace-period 60 \
    --tags "ResourceId=$N-grupo,ResourceType=auto-scaling-group,Key=proyecto,Value=biblioteca,PropagateAtLaunch=false" "ResourceId=$N-grupo,ResourceType=auto-scaling-group,Key=equipo,Value=Up,PropagateAtLaunch=false"
  i=$(date +%s); until [ "$(sanos)" -ge 2 ]; do sleep 10; done
  echo "== $(t) 2 servidores sanos en $(( $(date +%s) - i )) s. Balanceador: http://$(dns)/"
  aws elbv2 describe-target-groups --target-group-arns $(tg) --query 'TargetGroups[0].{ruta:HealthCheckPath,cadaSegundos:HealthCheckIntervalSeconds,sanoTras:HealthyThresholdCount,retiradoTras:UnhealthyThresholdCount}' --output text ;;
balanceo)
  for k in 1 2 3 4 5 6; do curl -s http://$(dns)/ | sed -n 's/.*instancia <b>\([^<]*\)<\/b> en <b>\([^<]*\)<\/b>.*/\1  \2/p'; done
  IP=$(aws ec2 describe-instances --filters Name=tag:Name,Values=$N-web Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  echo "-- Acceso directo a un servidor ($IP) saltándose el balanceador: $(curl -s -m 5 -o /dev/null -w 'HTTP %{http_code}' http://$IP/ || echo 'sin respuesta (bloqueado)')" ;;
falla)
  V=$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names $N-grupo --query 'AutoScalingGroups[0].Instances[0].InstanceId' --output text)
  i=$(date +%s); aws ec2 terminate-instances --instance-ids $V >/dev/null; echo "== $(t) (+0 s) Terminada a propósito: $V"
  r=""; n=""
  while :; do s=$(( $(date +%s) - i ))
    st=$(aws elbv2 describe-target-health --target-group-arn $(tg) --targets Id=$V --query 'TargetHealthDescriptions[0].TargetHealth.State' --output text 2>/dev/null || echo retirada)
    [ -z "$r" ] && [ "$st" != healthy ] && { r=1; echo "$(t) (+$s s) El balanceador la retira: $st"; }
    NV=$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names $N-grupo --query "AutoScalingGroups[0].Instances[?InstanceId!='$V'].InstanceId" --output text | wc -w)
    [ -z "$n" ] && [ "$NV" -ge 2 ] && { n=1; echo "$(t) (+$s s) El grupo lanzó la instancia de reemplazo"; }
    [ "$(sanos)" -ge 2 ] && [ -n "$n" ] && { echo "$(t) (+$s s) Otra vez 2 instancias sanas"; break; }
    sleep 5; done
  echo "== Recuperación en $(( $(date +%s) - i )) s" ;;
escalado)
  aws autoscaling put-scaling-policy --auto-scaling-group-name $N-grupo --policy-name cpu-50 --policy-type TargetTrackingScaling \
    --target-tracking-configuration '{"PredefinedMetricSpecification":{"PredefinedMetricType":"ASGAverageCPUUtilization"},"TargetValue":50.0}' --query PolicyName --output text ;;
cerrar)
  aws autoscaling update-auto-scaling-group --auto-scaling-group-name $N-grupo --min-size 1 --desired-capacity 1
  sleep 60; aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names $N-grupo --query 'AutoScalingGroups[0].{min:MinSize,max:MaxSize,deseado:DesiredCapacity,instancias:Instances[].[InstanceId,LifecycleState,AvailabilityZone]}' --output yaml ;;
borrar)
  aws autoscaling delete-auto-scaling-group --auto-scaling-group-name $N-grupo --force-delete
  ALB=$(aws elbv2 describe-load-balancers --names $N-alb --query 'LoadBalancers[0].LoadBalancerArn' --output text); aws elbv2 delete-load-balancer --load-balancer-arn $ALB
  sleep 90; aws elbv2 delete-target-group --target-group-arn $(tg); aws ec2 delete-launch-template --launch-template-name $N-plantilla >/dev/null
  for g in servidores balanceador; do aws ec2 delete-security-group --group-id $(aws ec2 describe-security-groups --filters Name=group-name,Values=$N-$g --query 'SecurityGroups[0].GroupId' --output text) || true; done
  echo "== $(t) Recursos de la P08 borrados" ;;
*) echo "Uso: $0 crear | balanceo | falla | escalado | cerrar | borrar"; exit 1 ;;
esac
