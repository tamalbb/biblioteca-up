# Contexto para continuar: prácticas de Cómputo en la Nube (equipo Up)

Resumen de la sesión del 26-27 nov 2026 en Claude (chat). Léelo antes de seguir.

## Decisión del 27 nov, 01:17
- **Se trabaja desde cero en el proyecto AWS de Orlando.** La cuenta donde se hicieron las prácticas P02–P09 (la de Román) queda descartada.
- **Todo es nuevo:** recursos, evidencias y reportes. Los reportes viejos de P02–P09 solo sirven como referencia de formato y contenido.
- **Reportes nuevos solo de la P10 en adelante.** P01–P09 no se rehacen; solo se crea en AWS lo mínimo que la P10–P16 necesitan.
- **Cero dinero real.** Nada de dominio, compras ni pasar al plan de pago. Solo se usan los créditos del plan gratuito, y lo que cobra por hora se destruye al terminar cada sesión.

## Actualización del 27 nov, 11:05: las 16 prácticas tienen reporte
- Orlando pidió después los reportes de **todas** las prácticas (P01–P16) con evidencia real del proyecto nuevo. P01–P09 se hicieron con los scripts de `deploy/practicas/` (usan `comun.sh`), `deploy/nosql/prestamos.mjs` y `deploy/serverless/index.mjs`. Evidencias en `evidencias/P01`–`P09`.
- Reportes: P01 https://claude.ai/artifact/TxgauL1nnw6tgv21zAf7KF · P02 https://claude.ai/artifact/W8YFEp1kd4QfLndoGR88MC · P03 https://claude.ai/artifact/YE5VEuXLiHTAcxJKnmXM1t · P04 https://claude.ai/artifact/24dudjPNWpA43kT2JUrJUp · P05 https://claude.ai/artifact/4vA47oS1vhMz8usTLaMUeK · P06 https://claude.ai/artifact/MF69Qq62mYiRG6GGw31gvb · P07 https://claude.ai/artifact/8LMhDXXWzZrDAZN2e2BsYh · P08 https://claude.ai/artifact/FP362xHvdHGQ2TuvwQcBZG · P09 https://claude.ai/artifact/Wq9RJRMFjA1aHfXh8rEC3V · P10 https://claude.ai/artifact/RHhH6NJFgzqA9xKeFiQRyQ · P11 https://claude.ai/artifact/UETeY7dJnFbghfsV6RvGit · P12 https://claude.ai/artifact/Vt1QtyQAiUbBye2rxs26af · P13 https://claude.ai/artifact/8YAZpLS7HPe2hbajSyZQKx · P14 https://claude.ai/artifact/4dE8uiVtz48Ap2YLuLbpGp · P15 https://claude.ai/artifact/9obfKZEyWqtAfwEJsHcDNy · P16 https://claude.ai/artifact/8KsHHggMWxDWiZyv8vNBvt
- Lo que sigue existiendo de P01–P09 (casi gratis): presupuesto `biblioteca-mensual`, rol `biblioteca-documentacion`, instancia P03 `i-04ffb8c51a83d8680` **detenida** (solo cobra disco), bucket `biblioteca-up-sitio-596639492392`, tabla DynamoDB `biblioteca-prestamos`, función `biblioteca-prestamos-activos` (256 MB) con su API HTTP. La P08 (ASG + balanceador) se borró completa a las 11:02.
- P11: prueba de 0 tareas hecha (17 s). P13: alarma disparada a las 10:35:19 (~9.5 min por datos faltantes) y OK al recuperar; faltan las capturas de los dos correos (`evidencias/P13/08-correo-alarma.png`, `09-correo-ok.png`), que toma Orlando.
- Pendiente: repositorio de GitHub para la P16 y los commits de P07/P09.

## Avance en AWS (27 nov, 02:05)
- **Pila `biblioteca-base` creada** (CloudFormation, 10 min 37 s) desde `infra/base.yaml`:
  - VPC `vpc-0446ddf65c119c72b` (10.0.0.0/16); públicas `subnet-03332c317c8458d3a`, `subnet-0c4a011a1e9e1716f`; privadas `subnet-05ceb87d5c169c870`, `subnet-06270843242fc76a9`; sin NAT; punto de enlace de S3.
  - Grupos: balanceador `sg-07ca2c087dadd98b2`, app `sg-080113aa07ae2f701`, administración `sg-01651c4d24de0dbbb`, RDS `sg-0868b1c32a96633cd`.
  - Clave KMS `alias/biblioteca` (`e2a5bb6a-f606-4661-8628-9a13a19aadcf`), rotación anual activa.
  - RDS `biblioteca-db` MySQL 8.4.11, db.t4g.micro, cifrada con la clave propia, `require_secure_transport=1`, privada, respaldos de 1 día. Endpoint `biblioteca-db.cpucq0wyw3al.us-east-2.rds.amazonaws.com`. Clave maestra administrada por RDS en Secrets Manager.
  - Secreto `biblioteca/db` (usuario `biblioteca_app`, clave generada, cifrado con la clave propia).
  - Bucket `biblioteca-up-596639492392` (KMS, privado, versionado).
- **Hallazgo para la P15:** el plan gratuito rechaza retención de respaldos mayor a 1 día ("exceeds the maximum available to free tier customers").
- **P14 ejecutada (27 nov, 02:05):** usuario `biblioteca_app` creado con `REQUIRE SSL`; política de la clave separa administración de uso; rol de la app `biblioteca-ecs-tarea` (en `base.yaml`) es el único que puede leer `biblioteca/db` (política de recurso con Deny); TLS 1.3 comprobado y conexión sin TLS rechazada; dos rotaciones (11 s y 5 s). Evidencias en `evidencias/P14/`. Reporte: https://claude.ai/artifact/4dE8uiVtz48Ap2YLuLbpGp
- Herramientas creadas: función Lambda `biblioteca-sql` (en la VPC) y scripts `deploy/sql/sql.sh` (`admin`/`app`) y `deploy/sql/rotar.sh`. Las personas ya no pueden leer `biblioteca/db`; para revisar la base usar `./sql.sh admin`.
- Archivos temporales con claves (`~/admin`, `s3://…/admin/`) ya borrados.
- Pendientes de la P14: anexar `gitleaks` del historial; HTTPS público llega con CloudFront en la P11; la app completa se despliega en la P11.
- **App en línea (27 nov, 02:35):** pila `biblioteca-app` (`infra/app.yaml`, con `desplegar-app.sh`): imagen `biblioteca-up:1.0.0` en ECR (45 s de construcción, 265 MB), ECS Fargate 1 tarea, balanceador que solo acepta CloudFront, HTTPS en https://d2ydbi8kebll2w.cloudfront.net. Correo por la API de SES con el rol (`SMTP_URL=ses`); remitente orlandoarroyogonzalez@gmail.com pendiente de verificar. El código de instalación (`SETUP_TOKEN`) está en el secreto de la salida `SecretoProduccionArn` de la pila. Apagar con `./apagar-app.sh` al terminar la sesión. Código del proyecto en CloudShell: `~/app`.
- **Siguiente: P15** (restauración a punto en el tiempo). Al restaurar, la clave de la app se rota con `HOST=<endpoint nuevo> ./rotar.sh`, porque nadie puede leer el secreto para solo cambiarle el host.
- Para trabajar: la ventana de la app de Claude debe quedar visible; si la pantalla se bloquea, el navegador deja de dibujar y no se puede escribir en CloudShell.

## Proyecto AWS (revisado el 27 nov, solo lectura)
| Dato | Valor |
| --- | --- |
| Proyecto | Greenfield Adventures, cuenta `596639492392` |
| Región | `us-east-2` (zonas a, b, c) |
| Plan | FREE, activo, 100 US$ de crédito, vence el 22 may 2027 |
| Recursos | Ninguno: sin RDS, EC2, S3, secretos, balanceador, DynamoDB ni Lambda. Solo la VPC por omisión `vpc-010f5a72df818272c` |
| Presupuestos | Ninguno creado |
| SES | En modo de pruebas (sandbox): solo envía a correos verificados |
| Acceso | Consola en el navegador integrado de la app de Claude + CloudShell |

Servicios del plan gratuito (documentación de AWS): EC2, VPC, RDS, S3, ELB, Auto Scaling, Lambda, API Gateway, DynamoDB, ECS, ECR, CloudFormation, CloudWatch, CloudTrail, SNS, SES, KMS, Secrets Manager, ACM, Route 53, CloudShell, Backup, Cost Explorer y Budgets. **Fargate y NAT Gateway no aparecen nombrados: probarlos antes de depender de ellos.**

## Cambios hechos en los archivos para el proyecto nuevo
- Bucket: `biblioteca-up-596639492392` (el nombre anterior ya existe en otra cuenta; los nombres de S3 son globales).
- Cuenta `596639492392` escrita en todas las políticas, la tarea de ECS y CloudFormation.
- Repositorio de GitHub para la P16: marcador `USUARIO_GITHUB/REPOSITORIO` en `deploy/cicd/confianza-github.json` hasta saber cuál se usará.
- Quedan marcadores que se llenan al crear cada recurso: `ID_CLAVE_KMS`, `SUFIJO`, `ENDPOINT_RDS`, `VPC_ID`, `SG_*`, `SUBRED_*`.

## Curso
- Optativa III Cómputo en la Nube, UAS FI Los Mochis, grupo 503, equipo Up (Román y Orlando).
- 18 prácticas. Guías en `C:\Users\orlando\Downloads\practicas` (P01–P15). Sin guía de P16 (deducida: CI/CD), P17 (deducida: costos) ni P18. P17 y P18 se hacen después.
- Plazos: P14 sobre 80 hasta el 27 nov; P15 sobre 80 hasta el 29 nov; P10–P13 vencidas (preguntar a la profesora).

## Programa (este repositorio)
- Node 22 + Fastify 5, React 18 + htm sin compilación, MySQL 8.4 en RDS (PGlite en desarrollo), S3, SES, Secrets Manager. 38/38 pruebas pasan.
- En producción exige `APP_URL` con https, `SMTP_URL`, `MAIL_FROM`, `SETUP_TOKEN` y `DB_SECRET_ID` o `DATABASE_URL`.

| Práctica | Archivos |
| --- | --- |
| 03–08 base | `deploy/aws/` (user-data, servicio systemd, política del rol, SQL del usuario, empaquetado) |
| 10 Contenedor | `Dockerfile`, `.dockerignore`, `docker-compose.yml` |
| 11 ECS Fargate | `deploy/ecs/` |
| 12 IaC | `infra/plataforma-contenedores.yaml` |
| 13 Monitoreo | `infra/monitoreo.yaml` |
| 14 Secretos | `server/db/secret.js`, `server/db/database.js`, `server/config.js`, `server/test/secreto.test.js`, `deploy/secretos/` |
| 15 Respaldo | `deploy/respaldo/` |
| 16 CI/CD | `deploy/cicd/`, `despliegue.yml` |

Pendientes en la computadora: `npm install` y copiar `despliegue.yml` a `.github/workflows/` (la herramienta no puede escribir ahí).

Documento de análisis: https://claude.ai/artifact/MSpt8HCC9ewrR2tJhCj3QD (escrito antes de la decisión de empezar de cero).

## Plan de trabajo (sin gastar dinero real)
1. **P10 en la computadora:** Docker Desktop, imagen y prueba local con MySQL en contenedor. Costo cero. ECR solo para subir la imagen.
2. **P14 y P15 primero (se califican):** RDS `db.t4g.micro` en una sola zona (capa gratuita), secreto y clave KMS. La restauración de P15 crea una segunda base: se borra en cuanto se mide.
3. **P11:** ECS con tareas en subredes públicas con IP pública y grupo de seguridad que solo acepta al balanceador (evita la NAT, que cobra por hora). Balanceador encendido solo durante la sesión.
4. **P12:** todo lo anterior en CloudFormation para crear y destruir con una orden.
5. **P13:** tablero y alarmas dentro de la capa gratuita de CloudWatch; aviso por SNS al correo.
6. **P16:** GitHub Actions (gratis en repositorio público; 2,000 minutos al mes en privado).
7. HTTPS sin dominio: CloudFront delante del balanceador (`*.cloudfront.net`).

## Riesgos y decisiones abiertas
- **HTTPS sin dominio:** la app exige `APP_URL` https. Opción sin comprar dominio: CloudFront delante del balanceador (certificado `*.cloudfront.net` incluido) con `TRUST_PROXY=2`. Otra: comprar un dominio en Route 53 (con costo anual).
- **Correo:** SES en sandbox; verificar los correos del equipo para las pruebas.
- **Costo en créditos:** balanceador, IP públicas, clave KMS y secretos cobran aunque sea poco; RDS y EC2 micro entran en la capa gratuita. Destruir con CloudFormation al terminar cada sesión.
- **Sin NAT:** las tareas de ECS van en subred pública con IP pública. Es una desviación de la guía P11 (pide subred privada); se documenta como decisión de costo.

## Preguntas abiertas
1. ¿Está bien usar los créditos del plan gratuito (no es dinero real)?
2. ¿Qué repositorio de GitHub se usará para la P16?
3. ¿RPO y RTO del Taller D?
4. ¿Hay guía de P16? ¿La profesora recibe P10–P13?
5. Nivel de guía deseado en AWS: bajo, medio o alto.

## Reglas acordadas
- Pedir confirmación antes de cualquier acción que cobre o cambie producción.
- Responder en español.
