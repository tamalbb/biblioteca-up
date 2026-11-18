# Biblioteca Up

Sistema de gestión de préstamos bibliotecarios con interfaz en React 18 y htm, servidor Node.js y PostgreSQL.

## Cómo ejecutarlo

```powershell
npm install
npm start
```

Después visita `http://localhost:3000`. La primera vez, el sistema pide crear la cuenta administradora.

Sin `DATABASE_URL`, en desarrollo los datos se guardan con PGlite en `.data/` y los correos aparecen en la consola. `.env.example` lista la configuración; en producción son obligatorias `DATABASE_URL`, `APP_URL` con https, `SETUP_TOKEN`, `SMTP_URL` y `MAIL_FROM`.

## Funcionamiento

- El servidor ejecuta las reglas de `assets/js/core` y toma el actor siempre de la sesión.
- Las escrituras se serializan con un bloqueo de PostgreSQL. Cada usuario recibe únicamente sus propios datos.
- La interfaz consulta cambios cada 20 segundos y al volver a la pestaña.
- La revisión de préstamos corre cada hora y los correos salen desde una bandeja con reintentos.

## Publicación

El `Dockerfile` sirve para cualquier servicio que ejecute contenedores. Necesitas:

1. Una base PostgreSQL administrada con respaldos automáticos activados.
2. Un proveedor de correo con acceso SMTP y un remitente verificado.
3. Un servicio de hosting con https y estas variables: `DATABASE_URL`, `DATABASE_SSL`, `APP_URL`, `APP_TIMEZONE`, `SETUP_TOKEN`, `SMTP_URL`, `MAIL_FROM` y `TRUST_PROXY=1`.

El servicio debe usar `/health` como comprobación de estado. Las migraciones se aplican al arrancar. Al abrir el sistema por primera vez, crea la cuenta administradora con el código de `SETUP_TOKEN`.

## Pruebas

```powershell
npm test
```

Ejecuta las pruebas de la lógica y las de la API. `pruebas/pruebas.html` corre las de la lógica en el navegador. El flujo de GitHub Actions ejecuta `npm test` en cada `push` y `pull request`.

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
