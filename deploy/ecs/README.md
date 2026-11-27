# Prácticas 10 y 11 · Imagen y servicio de contenedores

Todo en `us-east-2` con el perfil `biblioteca`. Sustituye `SUFIJO` (los 6 caracteres
finales del ARN de `biblioteca/produccion`) e `ID_CLAVE_KMS` antes de usar los JSON.

## Práctica 10 · Construir y publicar la imagen

```powershell
# 1. Construir y medir
docker build -t biblioteca-up:1.0.0 .
docker images biblioteca-up

# 2. Probar en local con un MySQL desechable (http://localhost:3000)
docker compose up --build

# 3. Registro privado con las etiquetas del esquema
aws ecr create-repository --repository-name biblioteca-up --image-scanning-configuration scanOnPush=true `
  --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=produccion --profile biblioteca --region us-east-2

# 4. Autenticarse y publicar
aws ecr get-login-password --profile biblioteca --region us-east-2 | docker login --username AWS --password-stdin 596639492392.dkr.ecr.us-east-2.amazonaws.com
docker tag biblioteca-up:1.0.0 596639492392.dkr.ecr.us-east-2.amazonaws.com/biblioteca-up:1.0.0
docker push 596639492392.dkr.ecr.us-east-2.amazonaws.com/biblioteca-up:1.0.0
```

Variables que la imagen requiere en producción: `APP_URL` (https), `SETUP_TOKEN`, `SMTP_URL`,
`MAIL_FROM` y `DB_SECRET_ID` (o `DATABASE_URL`). Opcionales: `APP_TIMEZONE`, `S3_BUCKET`, `AWS_REGION`,
`TRUST_PROXY`, `DATABASE_SSL`, `DATABASE_POOL_SIZE`, `DB_SECRET_REFRESH_MINUTES`, `LOG_LEVEL`. `PORT` y `HOST`
ya vienen en la imagen (3000 y 0.0.0.0).

## Práctica 11 · Servicio en Fargate detrás del balanceador

**Antes:** las tareas van en subredes privadas sin IP pública y necesitan salir a ECR, CloudWatch Logs,
Secrets Manager y S3. La red de la práctica 5 no tiene NAT Gateway. Opciones: crear la NAT Gateway solo
durante la sesión (cobra por hora y por GB) más un punto de enlace de puerta de enlace para S3 (gratuito),
o puntos de enlace de interfaz para ECR, Logs y Secrets Manager (cada uno cobra por hora y por zona).
Anoten la opción elegida y su costo para la práctica 17.

```powershell
# Bitácoras y agrupamiento
aws logs create-log-group --log-group-name /ecs/biblioteca-up --profile biblioteca --region us-east-2
aws logs put-retention-policy --log-group-name /ecs/biblioteca-up --retention-in-days 30 --profile biblioteca --region us-east-2
aws ecs create-cluster --cluster-name biblioteca-up --tags key=proyecto,value=biblioteca key=equipo,value=Up key=ambiente,value=produccion --profile biblioteca --region us-east-2

# Roles: ejecución (descargar imagen, escribir bitácoras, inyectar configuración) y tarea (lo que hace la app)
aws iam create-role --role-name biblioteca-ecs-ejecucion --assume-role-policy-document file://deploy/ecs/confianza-ecs.json --profile biblioteca
aws iam attach-role-policy --role-name biblioteca-ecs-ejecucion --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy --profile biblioteca
aws iam put-role-policy --role-name biblioteca-ecs-ejecucion --policy-name configuracion --policy-document file://deploy/ecs/politica-rol-ejecucion.json --profile biblioteca
aws iam create-role --role-name biblioteca-ecs-tarea --assume-role-policy-document file://deploy/ecs/confianza-ecs.json --profile biblioteca
aws iam put-role-policy --role-name biblioteca-ecs-tarea --policy-name app --policy-document file://deploy/ecs/politica-rol-tarea.json --profile biblioteca

# Definición de la tarea (0.25 vCPU, 512 MiB, puerto 3000)
aws ecs register-task-definition --cli-input-json file://deploy/ecs/task-definition.json --profile biblioteca --region us-east-2

# Grupo de seguridad de las tareas: solo acepta el puerto 3000 desde el balanceador
aws ec2 create-security-group --group-name biblioteca-tareas-sg --description "Tareas ECS de la biblioteca" --vpc-id VPC_ID --profile biblioteca --region us-east-2
aws ec2 authorize-security-group-ingress --group-id SG_TAREAS --protocol tcp --port 3000 --source-group SG_BALANCEADOR --profile biblioteca --region us-east-2
# La base acepta 3306 también desde las tareas
aws ec2 authorize-security-group-ingress --group-id SG_RDS --protocol tcp --port 3306 --source-group SG_TAREAS --profile biblioteca --region us-east-2

# Grupo destino de tipo IP (Fargate no usa instancias), revisión en /salud
aws elbv2 create-target-group --name grupo-destino-contenedores --protocol HTTP --port 3000 --target-type ip --vpc-id VPC_ID `
  --health-check-path /salud --health-check-interval-seconds 15 --matcher HttpCode=200 --profile biblioteca --region us-east-2
# Hacer que el oyente del balanceador reenvíe a ese grupo (consola: Balanceador > Oyentes > Editar regla)

# Servicio en las subredes privadas, sin IP pública
aws ecs create-service --cluster biblioteca-up --service-name biblioteca-web --task-definition biblioteca-up --desired-count 2 `
  --launch-type FARGATE --health-check-grace-period-seconds 60 `
  --network-configuration "awsvpcConfiguration={subnets=[SUBRED_PRIVADA_A,SUBRED_PRIVADA_B],securityGroups=[SG_TAREAS],assignPublicIp=DISABLED}" `
  --load-balancers "targetGroupArn=ARN_GRUPO_DESTINO,containerName=biblioteca,containerPort=3000" `
  --tags key=proyecto,value=biblioteca key=equipo,value=Up key=ambiente,value=produccion --profile biblioteca --region us-east-2

# Prueba de reposición: detener una tarea y cronometrar hasta que haya otra sana
aws ecs list-tasks --cluster biblioteca-up --service-name biblioteca-web --profile biblioteca --region us-east-2
aws ecs stop-task --cluster biblioteca-up --task ARN_TAREA --reason "Prueba P11" --profile biblioteca --region us-east-2

# Al terminar: reducir a cero
aws ecs update-service --cluster biblioteca-up --service biblioteca-web --desired-count 0 --profile biblioteca --region us-east-2
```

Si todavía no hacen la práctica 14 (no existe `biblioteca/db`), en `task-definition.json` quiten la
variable `DB_SECRET_ID` y agreguen a `secrets` la clave `DATABASE_URL` de `biblioteca/produccion`, igual que
las otras cuatro. En la práctica 14 regresan a `DB_SECRET_ID`.

Si todavía no crean la clave KMS de la práctica 14, quiten de las dos políticas el bloque `kms:Decrypt`:
los secretos cifrados con la clave administrada por AWS no lo necesitan.
