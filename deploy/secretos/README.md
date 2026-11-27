# Práctica 14 · Cifrado y secretos

Región `us-east-2`, perfil `biblioteca`. Sustituye `ID_CLAVE_KMS`, `ENDPOINT_RDS` y
`ARN_DEL_RESPONSABLE_DE_SEGURIDAD`.

## 1. Auditar el repositorio (todo el historial)

```powershell
# Opción sin instalar nada: busca patrones en todo el historial
git log -p --all | Select-String -Pattern "password|clave|secret|AKIA|smtps://|mysql://[^:]+:[^@]+@" | Select-Object -First 50
# Opción recomendada: gitleaks (https://github.com/gitleaks/gitleaks)
gitleaks git --report-path auditoria-secretos.json
```

`.gitignore` ya excluye `.env`, `*.pem`, `*.key` y respaldos. Si aparece una credencial real en el historial,
se registra como incidente y se rota aunque ya se haya borrado.

## 2. Clave KMS (administra seguridad, usa solo la app)

```powershell
aws kms create-key --description "Biblioteca Up: secretos" --policy file://deploy/secretos/politica-clave-kms.json `
  --tags TagKey=proyecto,TagValue=biblioteca TagKey=equipo,TagValue=Up TagKey=ambiente,TagValue=produccion --profile biblioteca --region us-east-2
aws kms create-alias --alias-name alias/biblioteca --target-key-id ID_CLAVE_KMS --profile biblioteca --region us-east-2
aws kms enable-key-rotation --key-id ID_CLAVE_KMS --profile biblioteca --region us-east-2
```

Los roles de la política deben existir antes de crear la clave; quiten los de ECS si todavía no hacen la práctica 11.

## 3. Secreto de la base, cifrado con esa clave

Generen la clave con `aws secretsmanager get-random-password --password-length 32 --exclude-punctuation`,
aplíquenla al usuario (`ALTER USER 'biblioteca_app'@'%' IDENTIFIED BY '...' REQUIRE SSL;`) y guárdenla:

```powershell
aws secretsmanager create-secret --name biblioteca/db --kms-key-id alias/biblioteca `
  --secret-string file://secreto-db.json --tags Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=produccion `
  --profile biblioteca --region us-east-2
Remove-Item secreto-db.json   # el archivo con la clave no se queda en el disco ni en git
```

`secreto-db.example.json` muestra el formato (es el mismo que usa RDS).

## 4. Acceso solo para el componente

- EC2: agreguen `politica-acceso-db-ec2.json` a `SistemaPrestamosBiblioteca-EC2-S3-Role`.
- ECS: `deploy/ecs/politica-rol-tarea.json` ya lo incluye.

## 5. La aplicación lee el secreto en tiempo de ejecución

El código ya lo soporta (`server/db/secret.js`): basta con `DB_SECRET_ID=biblioteca/db`.

- ECS: ya viene en `deploy/ecs/task-definition.json`.
- EC2: en el secreto `biblioteca/produccion` agreguen `"DB_SECRET_ID": "biblioteca/db"`, **quiten `DATABASE_URL`**,
  suban la versión nueva (`npm run empaquetar`) y lancen una actualización de instancias.

El servidor vuelve a leer el secreto cada 5 minutos (`DB_SECRET_REFRESH_MINUTES`) y en cuanto MySQL rechaza la
clave, así que una rotación no requiere reiniciar ni cambiar código.

## 6. Cifrado en tránsito

- Público: `curl -I https://TU_DOMINIO/salud` debe responder 200 con `strict-transport-security`. Necesita el
  oyente 443 con certificado de ACM (paso 7 de `deploy/aws/README.md`).
- App → RDS: la conexión usa TLS verificado con la CA de RDS (`DATABASE_SSL=rds`) y el usuario tiene
  `REQUIRE SSL`, así que MySQL rechaza conexiones sin cifrar. Evidencia desde el servidor:
  `mysql ... --ssl-mode=DISABLED` debe fallar; con `--ssl-mode=VERIFY_IDENTITY`, `\s` muestra el cifrado.

## 7. Cifrado en reposo

```powershell
aws rds describe-db-instances --db-instance-identifier biblioteca-db --query "DBInstances[0].[StorageEncrypted,KmsKeyId]" --profile biblioteca --region us-east-2
aws s3api get-bucket-encryption --bucket biblioteca-up-596639492392 --profile biblioteca --region us-east-2
aws ec2 describe-volumes --filters Name=tag:proyecto,Values=biblioteca --query "Volumes[].[VolumeId,Encrypted]" --profile biblioteca --region us-east-2
```

RDS solo se cifra al crearse: si salió `false`, corregirlo exige restaurar una instantánea cifrada (hallazgo con costo).

## 8. Rotación

- **Manual (recomendada para la práctica):** `rotar-manual.sh` desde el servidor autorizado. Cronometren y
  comprueben que la app sigue respondiendo.
- **Automática con Secrets Manager:** necesita una función Lambda de rotación dentro de la VPC que alcance
  RDS y la API de Secrets Manager. Sin NAT Gateway, eso exige un punto de enlace de interfaz para Secrets
  Manager, que cobra por hora. Si no la configuran, anótenlo en la matriz de riesgos como riesgo residual.
