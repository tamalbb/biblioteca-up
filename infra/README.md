# Infraestructura como código (prácticas 12 y 13)

Plantillas de CloudFormation para `us-east-2`. No guardan estado en el repositorio: el estado vive en la
pila de CloudFormation, así que no hay archivo que excluir (a diferencia de Terraform y su `terraform.tfstate`).
Ningún parámetro lleva claves: solo identificadores y ARN.

| Archivo | Práctica | Qué declara |
| --- | --- | --- |
| `base.yaml` | 12, 14, 15 | Red de dos capas sin NAT, punto de enlace de S3, grupos de seguridad, clave KMS `alias/biblioteca`, RDS MySQL privado y cifrado con TLS obligatorio, secreto `biblioteca/db` generado, bucket privado cifrado. Pila `biblioteca-base` |
| `plataforma-contenedores.yaml` | 12 | Agrupamiento ECS, bitácoras, roles de ejecución y tarea, grupo de seguridad de las tareas, regla 3306 en RDS y grupo destino |
| `monitoreo.yaml` | 13 | Tema SNS con correo, alarma sin servidores sanos, alarma 5xx, métrica de errores de la app y tablero |

## Práctica 12 · Ciclo completo

```powershell
$P = "--profile biblioteca --region us-east-2"

# Validar
aws cloudformation validate-template --template-body file://infra/plataforma-contenedores.yaml --profile biblioteca --region us-east-2

# Previsualizar: crea un conjunto de cambios sin ejecutarlo y lo muestra
aws cloudformation deploy --stack-name biblioteca-plataforma-iac --template-file infra/plataforma-contenedores.yaml `
  --capabilities CAPABILITY_NAMED_IAM --no-execute-changeset --parameter-overrides `
  Ambiente=iac VpcId=VPC_ID SgBalanceador=SG_BALANCEADOR SgBaseDatos=SG_RDS `
  SecretoProduccionArn=ARN_PRODUCCION SecretoBaseDatosArn=ARN_DB `
  --tags proyecto=biblioteca equipo=Up ambiente=iac --profile biblioteca --region us-east-2
# (el comando imprime el describe-change-set que hay que ejecutar para ver la lista)

# Aplicar: el mismo comando sin --no-execute-changeset
# Idempotencia: repetirlo sin cambios responde "No changes to deploy. Stack biblioteca-plataforma-iac is up to date"
# Modificar: cambiar RetencionBitacoras=14 y volver a aplicar; el grupo de bitácoras se modifica, no se recrea

# Destruir y recrear, con cronómetro
Measure-Command { aws cloudformation delete-stack --stack-name biblioteca-plataforma-iac --profile biblioteca --region us-east-2;
                  aws cloudformation wait stack-delete-complete --stack-name biblioteca-plataforma-iac --profile biblioteca --region us-east-2 }
Measure-Command { <# el comando de aplicar #> }
```

Con `Ambiente=iac` los nombres llevan el sufijo `-iac`, así que destruir la pila no toca el servicio de la
práctica 11 ni el balanceador. Para que la pila administre también producción, se importan los recursos
existentes en el tercer parcial.

## Práctica 13 · Monitoreo

```powershell
aws cloudformation deploy --stack-name biblioteca-monitoreo --template-file infra/monitoreo.yaml --parameter-overrides `
  CorreoEquipo=CORREO_DEL_EQUIPO Balanceador=app/balanceador-biblioteca/XXXX GrupoDestino=targetgroup/grupo-destino-contenedores/XXXX `
  --tags proyecto=biblioteca equipo=Up ambiente=produccion --profile biblioteca --region us-east-2
```

Confirmen la suscripción desde el correo. Para disparar la alarma principal: `aws ecs update-service ... --desired-count 0`
y esperar dos minutos; después regresen a 2.

Si siguen en EC2 en lugar de ECS: las bitácoras de la app van a journald. Instalen el agente de CloudWatch
para enviarlas a un grupo (por ejemplo `/ec2/biblioteca`), pasen ese nombre en `BitacorasApp`, y cambien la
gráfica 4 por `AWS/EC2 CPUUtilization` con la dimensión `AutoScalingGroupName=asg-biblioteca`.

Auditoría (quién creó un recurso y cuándo):

```powershell
aws cloudtrail lookup-events --lookup-attributes AttributeKey=ResourceName,AttributeValue=biblioteca-up --max-results 5 --profile biblioteca --region us-east-2
```

Gasto por etiqueta: activen `proyecto`, `equipo` y `ambiente` como etiquetas de asignación de costos en
Facturación; Cost Explorer las muestra hasta 24 horas después de activarlas.
