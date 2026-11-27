#!/bin/bash
# P05 (red de dos capas) y P06 (base administrada): evidencias sobre la red y la base reales del proyecto.
# Uso: ./p05-06.sh red | aislamiento | base | esquema
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
EP=$(aws rds describe-db-instances --db-instance-identifier biblioteca-db --query 'DBInstances[0].Endpoint.Address' --output text)
case "${1:-}" in
red)
  echo "== $(t) VPC $VPC"; aws ec2 describe-vpcs --vpc-ids $VPC --query 'Vpcs[0].[CidrBlock,Tags[?Key==`Name`].Value|[0]]' --output text
  aws ec2 describe-subnets --filters Name=vpc-id,Values=$VPC --query 'Subnets[].[Tags[?Key==`Name`].Value|[0],SubnetId,CidrBlock,AvailabilityZone,MapPublicIpOnLaunch,AvailableIpAddressCount]' --output text | sort | column -t
  echo "== Tablas de ruteo"
  for r in $(aws ec2 describe-route-tables --filters Name=vpc-id,Values=$VPC --query 'RouteTables[].RouteTableId' --output text); do
    echo "-- $r ($(aws ec2 describe-route-tables --route-table-ids $r --query 'RouteTables[0].[Tags[?Key==`Name`].Value|[0]]' --output text)) subredes: $(aws ec2 describe-route-tables --route-table-ids $r --query 'RouteTables[0].Associations[].SubnetId' --output text)"
    aws ec2 describe-route-tables --route-table-ids $r --query 'RouteTables[0].Routes[].[DestinationCidrBlock||DestinationPrefixListId,GatewayId]' --output text | sed 's/^/     /'
  done ;;
aislamiento)
  echo "== $(t) Base $EP resuelve a: $(getent hosts $EP | awk '{print $1}') (dirección privada)"
  echo "-- Intento de conexión desde internet (CloudShell, fuera de la VPC) al puerto 3306:"
  timeout 10 bash -c "</dev/tcp/$EP/3306" 2>&1 && echo CONECTÓ || echo "   Sin respuesta en 10 s: la base no es alcanzable desde fuera de la red"
  echo "-- Desde dentro de la VPC (función biblioteca-sql en la subred privada):"
  (cd ../sql && ./sql.sh admin "SELECT @@hostname AS servidor, @@version AS version, (SELECT VARIABLE_VALUE FROM performance_schema.session_status WHERE VARIABLE_NAME='Ssl_version') AS tls" | jq -c '.resultados[0].resultado[0]') ;;
base)
  aws rds describe-db-instances --db-instance-identifier biblioteca-db --query 'DBInstances[0].{base:DBInstanceIdentifier,motor:Engine,version:EngineVersion,clase:DBInstanceClass,almacenamientoGB:AllocatedStorage,publica:PubliclyAccessible,cifrada:StorageEncrypted,multiAZ:MultiAZ,subredes:DBSubnetGroup.DBSubnetGroupName,grupoSeguridad:VpcSecurityGroups[0].VpcSecurityGroupId,retencionRespaldosDias:BackupRetentionPeriod,ventanaRespaldo:PreferredBackupWindow,etiquetas:TagList}' --output yaml
  SG=$(aws rds describe-db-instances --db-instance-identifier biblioteca-db --query 'DBInstances[0].VpcSecurityGroups[0].VpcSecurityGroupId' --output text)
  echo "== Reglas de entrada del grupo de la base ($SG): solo desde grupos, no desde rangos"
  aws ec2 describe-security-groups --group-ids $SG --query 'SecurityGroups[0].IpPermissions[].[FromPort,UserIdGroupPairs[].GroupId|join(`,`,@),IpRanges[].CidrIp|join(`,`,@)]' --output text ;;
esquema)
  cd ../sql
  ./sql.sh admin "SELECT TABLE_NAME AS tabla, TABLE_ROWS AS filas_aprox FROM information_schema.TABLES WHERE TABLE_SCHEMA='biblioteca' ORDER BY TABLE_NAME" | jq -c '.resultados[0].resultado[]'
  echo "== Consulta con resultados: 5 libros del catálogo"
  ./sql.sh admin "SELECT JSON_UNQUOTE(data->'$.title') AS titulo, JSON_UNQUOTE(data->'$.author') AS autor, copies_total AS ejemplares FROM books ORDER BY seq LIMIT 5" | jq -c '.resultados[0].resultado[] // .resultados[0].mensaje' ;;
*) echo "Uso: $0 red | aislamiento | base | esquema"; exit 1 ;;
esac
