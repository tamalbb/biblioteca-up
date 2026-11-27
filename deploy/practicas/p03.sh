#!/bin/bash
# P03 · Servidor EC2 con rol de servicio (P02), etiquetas y página de prueba de vida.
# Uso: ./p03.sh crear | probar | detener | borrar
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
ROL=biblioteca-ec2; LLAVE=~/.ssh/biblioteca-p03.pem
case "${1:-}" in
crear)
  MIIP=$(curl -s https://checkip.amazonaws.com)
  echo "== $(t) Imagen: $AMI (Amazon Linux 2023)  IP del equipo (CloudShell): $MIIP"
  mkdir -p ~/.ssh
  aws ec2 create-key-pair --key-name biblioteca-p03 --key-type ed25519 --tag-specifications "ResourceType=key-pair,Tags=[$TAGS]" --query KeyMaterial --output text > $LLAVE; chmod 600 $LLAVE
  SG=$(aws ec2 create-security-group --group-name biblioteca-p03-web --description "P03 servidor web: SSH solo desde la IP del equipo, HTTP publico" \
    --vpc-id $VPC --tag-specifications "ResourceType=security-group,Tags=[$TAGS]" --query GroupId --output text)
  aws ec2 authorize-security-group-ingress --group-id $SG --ip-permissions \
    "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$MIIP/32,Description=Administracion solo desde el equipo}]" \
    "IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0,Description=Web publica}]" >/dev/null
  if ! aws iam get-role --role-name $ROL >/dev/null 2>&1; then
    aws iam create-role --role-name $ROL --description "P02/P03: el servidor lee las portadas sin llaves" --tags $TAGS_CLI \
      --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
    aws iam put-role-policy --role-name $ROL --policy-name leer-portadas --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[
      {\"Sid\":\"ListarSoloPortadas\",\"Effect\":\"Allow\",\"Action\":\"s3:ListBucket\",\"Resource\":\"arn:aws:s3:::biblioteca-up-$CUENTA\",\"Condition\":{\"StringLike\":{\"s3:prefix\":\"imagenes/*\"}}},
      {\"Sid\":\"LeerSoloPortadas\",\"Effect\":\"Allow\",\"Action\":\"s3:GetObject\",\"Resource\":\"arn:aws:s3:::biblioteca-up-$CUENTA/imagenes/*\"}]}"
    aws iam create-instance-profile --instance-profile-name $ROL --tags $TAGS_CLI >/dev/null
    aws iam add-role-to-instance-profile --instance-profile-name $ROL --role-name $ROL; sleep 15
  fi
  cat > /tmp/p03-arranque.sh <<'UD'
#!/bin/bash
dnf install -y nginx
cat > /usr/share/nginx/html/index.html <<HTML
<!doctype html><html lang="es"><meta charset="utf-8"><title>Biblio · equipo Up</title>
<body style="font-family:sans-serif;max-width:40em;margin:3em auto">
<h1>Sistema de Préstamos de Biblioteca (Biblio)</h1>
<p>Equipo <b>Up</b>: Román Antonio Rodríguez Cota y Orlando Arroyo González · Grupo 503 · UAS FI Los Mochis</p>
<p>Servidor EC2 de la práctica 3 · encendido el $(date -u '+%d/%m/%Y %H:%M') UTC</p></body></html>
HTML
systemctl enable --now nginx
UD
  i=$(date +%s)
  ID=$(aws ec2 run-instances --image-id $AMI --instance-type t3.micro --key-name biblioteca-p03 --subnet-id $PUB_A \
    --security-group-ids $SG --associate-public-ip-address --iam-instance-profile Name=$ROL \
    --metadata-options HttpTokens=required --user-data file:///tmp/p03-arranque.sh \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=biblioteca-p03-web},$TAGS]" "ResourceType=volume,Tags=[$TAGS]" \
    --query 'Instances[0].InstanceId' --output text)
  echo "== $(t) Lanzada $ID"; aws ec2 wait instance-running --instance-ids $ID
  IP=$(aws ec2 describe-instances --instance-ids $ID --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  until curl -sf -m 3 http://$IP/ >/dev/null; do sleep 5; done
  echo "== $(t) Página respondiendo en http://$IP/ ($(( $(date +%s) - i )) s desde el lanzamiento)" ;;
probar)
  ID=$(aws ec2 describe-instances --filters Name=tag:Name,Values=biblioteca-p03-web Name=instance-state-name,Values=running,stopped --query 'Reservations[0].Instances[0].InstanceId' --output text)
  aws ec2 describe-instances --instance-ids $ID --query 'Reservations[0].Instances[0].{id:InstanceId,tipo:InstanceType,estado:State.Name,ip:PublicIpAddress,zona:Placement.AvailabilityZone,rol:IamInstanceProfile.Arn,etiquetas:Tags}' --output yaml
  aws ec2 describe-instance-types --instance-types t3.micro --query 'InstanceTypes[0].{vCPU:VCpuInfo.DefaultVCpus,memoriaMiB:MemoryInfo.SizeInMiB,capaGratuita:FreeTierEligible}' --output text
  IP=$(aws ec2 describe-instances --instance-ids $ID --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  echo "== $(t) Conexión por SSH a ec2-user@$IP"
  ssh -o StrictHostKeyChecking=accept-new -i $LLAVE ec2-user@$IP 'grep PRETTY /etc/os-release; uname -srm; echo "Rol del servidor:"; TOKEN=$(curl -s -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60"); curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/iam/info | grep Arn; echo "Portadas en S3 leídas con el rol (sin llaves):"; aws s3 ls s3://biblioteca-up-596639492392/imagenes/ | head -3'
  echo "== Página: $(curl -s http://$IP/ | sed -n 's/.*<h1>\(.*\)<\/h1>.*/\1/p')" ;;
detener)
  ID=$(aws ec2 describe-instances --filters Name=tag:Name,Values=biblioteca-p03-web Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)
  aws ec2 stop-instances --instance-ids $ID >/dev/null; aws ec2 wait instance-stopped --instance-ids $ID
  echo "== $(t) $ID detenida: $(aws ec2 describe-instances --instance-ids $ID --query 'Reservations[0].Instances[0].State.Name' --output text)" ;;
*) echo "Uso: $0 crear | probar | detener"; exit 1 ;;
esac
