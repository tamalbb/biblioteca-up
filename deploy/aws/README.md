# Publicación en AWS

Usa la arquitectura de las prácticas del equipo Up en `us-east-2`.

| Componente | Recurso |
| --- | --- |
| Red | VPC `10.0.0.0/16`, subredes públicas `10.0.1.0/24` y `10.0.4.0/24`, privadas `10.0.2.0/24` y `10.0.3.0/24` |
| Aplicación | `asg-biblioteca` con `plantilla-servidor-biblioteca`, EC2 `t3.micro`, Ubuntu |
| Entrada | `balanceador-biblioteca` y `grupo-destino-biblioteca`, puerto 80, revisión `/salud` |
| Base de datos | RDS MySQL 8.4 `biblioteca-db`, base `biblioteca` |
| Archivos | Bucket privado `biblioteca-up-596639492392`, prefijos `releases/` e `imagenes/` |

Las migraciones agregan sus tablas a `biblioteca` sin modificar `usuario`, `rol`, `libro`, `autor`, `categoria`, `ejemplar`, `prestamo`, `adeudo` ni `auditoria`.

## Antes de empezar

- Una sesión de AWS con permisos para IAM, EC2, Auto Scaling, RDS, S3, Secrets Manager, ACM y SES.
- Un dominio y su certificado en ACM dentro de `us-east-2`.
- Una identidad verificada en SES y credenciales SMTP. Para escribir a cualquier destinatario, SES debe tener acceso de producción.

## Pasos

1. **Respaldo.** Crea una instantánea manual de `biblioteca-db` y sube la retención automática a 7 días o más.
2. **Usuario de base de datos.** Ejecuta `base-de-datos.sql` desde un servidor autorizado.
3. **Secreto.** Crea en Secrets Manager `biblioteca/produccion` con este JSON:

   ```json
   {
     "DATABASE_URL": "mysql://biblioteca_app:CLAVE_CODIFICADA@ENDPOINT_RDS:3306/biblioteca",
     "DATABASE_SSL": "rds",
     "APP_URL": "https://TU_DOMINIO",
     "APP_TIMEZONE": "America/Mazatlan",
     "SETUP_TOKEN": "CODIGO_LARGO_ALEATORIO",
     "SMTP_URL": "smtps://USUARIO_SMTP:CLAVE_CODIFICADA@email-smtp.REGION_SES.amazonaws.com:465",
     "MAIL_FROM": "Biblioteca <biblioteca@TU_DOMINIO>",
     "S3_BUCKET": "biblioteca-up-596639492392",
     "TRUST_PROXY": "1"
   }
   ```

4. **Permisos.** Agrega `politica-rol-ec2.json` a `SistemaPrestamosBiblioteca-EC2-S3-Role`, sustituyendo `596639492392`.
5. **Versión.** Genera y sube el paquete:

   ```powershell
   npm run empaquetar
   ```

   ```powershell
   aws s3 cp releases/biblioteca.tar.gz s3://biblioteca-up-596639492392/releases/actual.tar.gz --region us-east-2
   ```

6. **Plantilla.** Crea una versión de `plantilla-servidor-biblioteca` con `user-data.sh` y márcala como predeterminada.
7. **HTTPS.** Agrega al balanceador un oyente 443 con el certificado y redirige el puerto 80 a HTTPS. El grupo de seguridad del balanceador debe permitir 80 y 443.
8. **Revisión de salud.** Confirma `/salud`, código 200, cada 15 segundos.
9. **Autoescalado.** Configura mínimo 2, deseado 2, máximo 4 y seguimiento de CPU al 50%, e inicia una actualización de instancias.
10. **DNS.** Apunta el dominio al balanceador.
11. **Primera cuenta.** Abre el dominio y crea la cuenta administradora con `SETUP_TOKEN`.

## Publicar una versión nueva

Repite el paso 5 y lanza una actualización de instancias en `asg-biblioteca`.

## Comprobación final

- `https://TU_DOMINIO/salud` responde `{"status":"ok"}`.
- `grupo-destino-biblioteca` muestra todas las instancias sanas.
- Registro, confirmación por correo, préstamo, devolución, imagen y reinicio de una instancia funcionan.
- La base sigue sin acceso público y su grupo de seguridad solo acepta el puerto 3306 desde `servidor-biblioteca-sg`.
