# Biblioteca Up

Sistema de gestión de préstamos bibliotecarios hecho con JavaScript clásico, React 18 y htm, sin bundler ni backend. Los datos se guardan en el `localStorage` del navegador y las imágenes en IndexedDB.

## Cómo ejecutarlo

- Abre `index.html` directamente en el navegador, o
- Sirve la carpeta con un servidor estático:

```powershell
python -m http.server 8080
```

Después visita `http://localhost:8080`.

## Cuentas de demostración

El modo demostración solo se activa al abrir la aplicación en `file://`, `localhost`, `127.0.0.1` o `0.0.0.0`. En un dominio público la base inicia vacía y la primera persona crea la cuenta administradora, de modo que las cuentas de prueba no quedan expuestas.

En local, la pantalla de acceso muestra estas cuentas con la contraseña `123456`:

| Cuenta | Correo |
| --- | --- |
| Administración | `admin@biblioup.mx` |
| Alumno institucional | `estudiante@uas.edu.mx` |
| Alumno externo | `mariana@correo.mx` |
| Visitante | `tomas@correo.mx` |
| Cuenta suspendida | `diego@correo.mx` |

El modo demostración solo afecta a un navegador que todavía no tenga datos guardados.

## Pruebas

La lógica de negocio se valida sin abrir el navegador:

```powershell
node pruebas/ejecutar.js
```

La suite actual contiene 56 pruebas. También se puede abrir `pruebas/pruebas.html` para ejecutarlas en el navegador. El flujo de GitHub Actions ejecuta la misma suite en cada `push` y `pull request`.

## Servidor (en construcción)

La carpeta `server/` contiene la API para el uso real con PostgreSQL. **La interfaz todavía no está conectada a ella**: `index.html` sigue guardando en el navegador.

```powershell
npm install
npm start
```

Sin `DATABASE_URL`, en desarrollo los datos se guardan con PGlite en `.data/` y los correos aparecen en la consola. `.env.example` lista la configuración; en producción son obligatorias `DATABASE_URL`, `APP_URL` con https, `SETUP_TOKEN`, `SMTP_URL` y `MAIL_FROM`.

- El servidor ejecuta las reglas de `assets/js/core` y toma el actor siempre de la sesión.
- Las escrituras se serializan con un bloqueo de PostgreSQL. Cada usuario recibe únicamente sus propios datos.
- La revisión de préstamos corre cada hora y los correos salen desde una bandeja con reintentos.

`npm test` ejecuta las pruebas de la lógica y las de la API.

## Estructura

```text
index.html                 Entrada de la aplicación y CSP
assets/css/app.css         Estilos
assets/js/config.js        Modo demo, cuentas de prueba y configuración visual
assets/js/core/
  helpers.js               Fechas, validaciones, hash, imágenes y CSV
  data.js                  Datos iniciales y catálogos del dominio
  store.js                 Persistencia, sesión, transacciones y migraciones
  images.js                Fotografías y portadas en IndexedDB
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
pruebas/                   Suite de pruebas de la lógica
```

## Persistencia y alcance

- No hay servidor ni base de datos remota: cada navegador tiene sus propios datos.
- `localStorage` guarda solo el texto y las claves de las imágenes; las fotografías y portadas se almacenan en IndexedDB. Si IndexedDB no está disponible, se conservan como data URL en `localStorage`.
- Los respaldos JSON incluyen las imágenes cargadas en memoria y se pueden restaurar en otro navegador; al restaurarlos se vuelven a guardar en IndexedDB.
- La aplicación está pensada para demostración y uso individual. Para uso multiusuario real se necesita un backend con autenticación y autorización en el servidor.
- Si el almacenamiento está lleno o bloqueado, la aplicación muestra un aviso persistente. Se puede iniciar sesión, consultar la información y exportar un respaldo, pero los cambios se rechazan hasta que se pueda volver a guardar.
- Si la base guardada está dañada, se conserva una copia con el sufijo `.corrupt` cuando hay espacio, se muestra un aviso y se inicia una base nueva.

## Reglas de préstamo

- Una solicitud sin autorizar se cancela automáticamente al pasar su fecha de recogida, y libera el cupo del usuario.
- Al registrar el pago de la multa de un ejemplar no devuelto, ese ejemplar se descuenta del inventario. Si aparece después, al registrar su devolución vuelve al catálogo.

## Documentación

`INFORME_AUDITORIA_VERSION_2.0.md` describe la revisión funcional y las correcciones aplicadas en la versión 2.0/2.1.
