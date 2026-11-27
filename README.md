# Biblioteca Up

Sistema de gestión de préstamos bibliotecarios con interfaz en React 18 y htm, servidor Node.js y MySQL en AWS.

## Cómo ejecutarlo

```powershell
npm install
npm start
```

Después visita `http://localhost:3000`. La primera vez, el sistema pide crear la cuenta administradora.

Sin `DATABASE_URL`, en desarrollo los datos se guardan con PGlite en `.data/`, las imágenes en esa misma base y los correos aparecen en la consola. `.env.example` lista la configuración; en producción son obligatorias `DATABASE_URL`, `APP_URL` con https, `SETUP_TOKEN`, `SMTP_URL` y `MAIL_FROM`.

Para probarlo con datos de ejemplo, carga la base local vacía con el servidor apagado: `npm run demo`. Las cuentas y su contraseña están en `server/demo.js`. No funciona en producción.

## Funcionamiento

- El servidor ejecuta las reglas de `assets/js/core` y toma el actor siempre de la sesión.
- Las escrituras se serializan con un bloqueo en la base de datos, también entre varios servidores. Cada usuario recibe únicamente sus propios datos.
- La interfaz consulta cambios cada 20 segundos y al volver a la pestaña.
- La revisión de préstamos corre cada hora y los correos salen desde una bandeja con reintentos.

## Publicación

La guía para AWS, con EC2, balanceador, autoescalado, RDS MySQL y S3, está en [deploy/aws/README.md](deploy/aws/README.md). Las migraciones se aplican al arrancar.

### Prácticas 10 a 16

| Práctica | Archivos |
| --- | --- |
| 10 · Contenedor | `Dockerfile`, `.dockerignore`, `docker-compose.yml` |
| 11 · ECS Fargate | `deploy/ecs/` |
| 12 · Infraestructura como código | `infra/plataforma-contenedores.yaml` |
| 13 · Monitoreo y alarmas | `infra/monitoreo.yaml` |
| 14 · Cifrado y secretos | `server/db/secret.js`, `deploy/secretos/` (variable `DB_SECRET_ID`) |
| 15 · Respaldo y restauración | `deploy/respaldo/` |
| 16 · Integración y despliegue continuos | `.github/workflows/despliegue.yml`, `deploy/cicd/` |

Cada carpeta trae su README con los comandos.

## Pruebas

```powershell
npm test
```

Ejecuta las pruebas de la lógica y las de la API. Para correr las de la API contra un servidor MySQL de pruebas, define `TEST_MYSQL_URL` con un usuario que pueda crear y borrar bases. `pruebas/pruebas.html` corre las de la lógica en el navegador. El flujo de GitHub Actions ejecuta `npm test` en cada `push` y `pull request`.

## Estructura

```text
index.html                 Entrada de la aplicación y CSP
assets/css/app.css         Estilos
assets/js/config.js        Configuración visual
assets/js/core/
  helpers.js               Fechas, validaciones, imágenes y CSV
  data.js                  Valores iniciales y catálogos del dominio
  remote.js                Conexión de la interfaz con la API
  store.js, images.js      Almacén local usado solo por las pruebas de lógica
  services/
    shared.js              Constantes, consultas y sanciones compartidas
    auth.js                Acceso, registro y cuentas administrativas
    accounts.js            Perfil, validación de matrículas y sanciones
    books.js               Alta, edición y disponibilidad del catálogo
    loans.js               Solicitudes, entregas, devoluciones y barrido
    catalog.js             Búsqueda, facetas y recomendaciones
    reports.js             Notificaciones, auditoría y reportes
    settings.js            Configuración de la biblioteca
assets/js/ui/
  primitives.js            Componentes base, tablas y modales
  shell.js                 Navegación y diseño general
  auth.js                  Acceso, registro y configuración inicial
  catalog.js               Catálogo y solicitudes
  loans.js                 Préstamos, avisos y perfil
  admin/
    shared.js              Helpers, acciones y exportación del panel
    dashboard.js           Resumen administrativo
    requests.js            Solicitudes, entregas, devoluciones y extravíos
    books.js               Alta y edición de libros
    users.js               Gestión de usuarios y sanciones
    history.js             Historial y retrasos
    settings.js            Configuración y personal administrativo
    reports.js             Reportes y gráficas
  app.js                   Arranque, rutas y avisos globales
server/
  app.js                   Rutas HTTP, seguridad y archivos públicos
  domain/                  Reglas en el servidor, datos y permisos de lectura
  auth/sessions.js         Sesiones
  db/                      Conexión y migraciones de PostgreSQL
  mail.js, jobs.js         Correos y tareas programadas
  test/                    Pruebas de la API
pruebas/                   Suite de pruebas de la lógica
```

## Reglas de préstamo

- Para solicitar libros hay que confirmar el correo con el enlace enviado al registrarse. Cambiar el correo exige confirmarlo de nuevo.
- Una solicitud sin autorizar se cancela automáticamente al pasar su fecha de recogida, y libera el cupo del usuario.
- Al registrar el pago de la multa de un ejemplar no devuelto, ese ejemplar se descuenta del inventario. Si aparece después, al registrar su devolución vuelve al catálogo.

## Documentación

`INFORME_AUDITORIA_VERSION_2.0.md` describe la revisión funcional y las correcciones aplicadas en la versión 2.0/2.1.
