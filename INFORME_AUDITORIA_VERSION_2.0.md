# Auditoría y mejoras del sistema de biblioteca – Versión 2.1

**Fecha:** QUE SE TRABAJO.
**Fecha:** 13 de noviembre de 2026.
**Fecha:** 14 de noviembre de 2026.
**Fecha:** 15 de noviembre de 2026.
**Fecha:** 16 de noviembre de 2026.

**Respaldo del proyecto original:** `Biblio_respaldo_original_2026-11-13 XD`.

## 1. ¿Qué encontré al revisar el programa?

Primero revisé cómo estaba construido el sistema para entender cómo funcionaba y dónde se guardaba toda la información.

Me di cuenta de que el programa está desarrollado con React 18 y htm, y que funciona directamente desde el navegador. Toda la información se guarda en el `localStorage`, es decir, en el almacenamiento del navegador.

También encontré que actualmente no cuenta con un backend, API ni una base de datos SQL. Por lo tanto, algunos aspectos de seguridad y administración de datos tienen limitaciones que no se pueden solucionar completamente sin cambiar la estructura del proyecto.

## 2. Errores que encontré y corregí

Durante la revisión encontré varios problemas que afectaban el funcionamiento del sistema. Fui corrigiéndolos para evitar que los usuarios tuvieran dificultades al utilizarlo.

Entre los principales errores que corregí están:

1. **Problemas al entregar libros:** cuando el último ejemplar estaba reservado, el sistema no permitía completar correctamente la entrega. Corregí la validación del inventario.

2. **Error al solicitar libros:** al intentar solicitar un libro desde las recomendaciones de la página principal, el programa mostraba un error. Corregí el problema de exportación del componente.

3. **Problemas al registrar libros:** algunos libros no se podían editar si no tenían año de publicación o número de páginas. También corregí el problema que guardaba el año como cero cuando el campo estaba vacío.

4. **Problemas con las cuentas de demostración:** algunas cuentas suspendidas no podían iniciar sesión porque no tenían contraseña correctamente configurada.

5. **Libros marcados como no devueltos:** el sistema no permitía registrar cuando un libro reportado como perdido era recuperado. Agregué una opción para registrar su recuperación.

6. **Problemas al pagar multas:** aunque el usuario pagaba su multa y se reactivaba su cuenta, todavía aparecía el préstamo como pendiente. Corregí esa inconsistencia.

7. **Reactivación de cuentas rechazadas:** la opción para reactivar registros rechazados no funcionaba. Ahora permite volver a procesarlos.

8. **Sistema de advertencias:** corregí el funcionamiento de los avisos por retraso. Ahora se generan de manera escalonada y, al llegar al tercer aviso, se suspende la cuenta.

9. **Notificaciones duplicadas:** eliminé los problemas que provocaban que el sistema enviara varias notificaciones por el mismo evento.

10. **Libros apartados:** agregué un tiempo límite para recoger los libros. Si el usuario no recoge el ejemplar después de tres días, vuelve a estar disponible.

11. **Estados incorrectos:** corregí las etiquetas que mostraban estados de cuentas en los préstamos.

12. **Problemas con las fechas:** corregí los errores que mostraban fechas adelantadas un día, principalmente al consultar entregas y registros.

13. **Búsqueda del catálogo:** mejoré el buscador para que también encuentre libros mediante ISBN y editorial.

14. **Datos de ejemplo:** corregí fechas y registros que no tenían coherencia entre sí.

15. **Restauración de respaldos:** agregué validaciones para evitar que un respaldo incorrecto dañe el sistema o provoque que se quede sin una cuenta administradora.

## 3. Mejoras de seguridad

También trabajé en mejorar la seguridad del programa.

- Mejoré el sistema de protección de contraseñas utilizando PBKDF2-SHA256 con una clave diferente para cada usuario.
- Agregué un bloqueo temporal de cinco minutos después de cinco intentos fallidos de inicio de sesión.
- La sesión se cierra después de doce horas sin actividad.
- Agregué la opción para cambiar la contraseña desde el perfil.
- Mejoré las validaciones de los campos para evitar información incorrecta.
- Agregué restricciones para las imágenes y protección al exportar archivos CSV.
- Las contraseñas anteriores se actualizan al iniciar sesión.

Hay que tener en cuenta que estas mejoras no solucionan todas las limitaciones de seguridad, porque los datos y permisos todavía dependen del navegador.

## 4. Funciones nuevas y mejoras realizadas

Además de corregir errores, aproveché para agregar y mejorar algunas funciones del sistema.

- Ahora la administración puede corregir matrículas y datos de los usuarios.
- Agregué la posibilidad de registrar más personal administrativo.
- Se puede quitar la fotografía de un perfil.
- Agregué una sección de reportes.
- Se pueden consultar estadísticas de préstamos y devoluciones.
- Se pueden consultar los libros más prestados.
- Se pueden identificar usuarios sancionados.
- Agregué exportación de información a archivos CSV.
- Mejoré los filtros para consultar usuarios con sanciones.
- Agregué nuevas opciones de configuración para los avisos, los libros apartados y la reactivación por multas.

## 5. Mejoras en el diseño del sistema

También realicé cambios importantes en la apariencia del programa, porque quería que tuviera una presentación más profesional y que fuera más fácil de utilizar.

Los principales cambios fueron:

- Actualicé los colores utilizando una combinación institucional de azul y dorado.
- Mejoré la tipografía y la organización de los textos.
- Organicé mejor las tablas y los apartados.
- Mejoré la presentación de las portadas de los libros.
- Organicé los indicadores del panel principal.
- Mejoré los botones, avisos y ventanas.
- Agregué estados vacíos cuando no hay información para mostrar.
- Mejoré la navegación entre las diferentes secciones.
- Hice que los filtros y pestañas conserven su selección al cambiar de apartado.
- Agregué accesos directos desde las notificaciones hacia los préstamos correspondientes.
- Mejoré la visualización de los avisos para que no tapen los botones.
- Agregué opciones para facilitar la navegación con teclado.

La intención fue que el sistema se viera más ordenado, moderno y sencillo, sin perder su función principal de administrar una biblioteca.

## 6. Pruebas que realicé

Después de hacer las modificaciones, realicé diferentes pruebas para comprobar que los cambios funcionaran correctamente.

Los resultados fueron los siguientes:

- Se ejecutaron 42 pruebas de lógica y todas fueron aprobadas.
- Realicé 26 recorridos completos en Chrome para comprobar las funciones principales.
- Probé el registro de usuarios.
- Probé la aprobación de cuentas.
- Probé las solicitudes, aprobaciones y entregas de libros.
- Probé el registro de extravíos y recuperaciones.
- Comprobé el funcionamiento de los tres avisos y la suspensión de cuentas.
- Probé la reactivación de usuarios.
- Revisé la administración de libros y configuraciones.
- Comprobé la creación y restauración de respaldos.
- Revisé los permisos de cada tipo de usuario.
- Probé 14 pantallas en dispositivos con resolución de 390 píxeles de ancho, sin encontrar desbordamientos horizontales.
- Comprobé que el programa iniciara correctamente tanto desde el disco como en modo de producción.

Durante las pruebas realizadas en Chrome no encontré errores en la consola.

Todavía queda pendiente probar el funcionamiento en Firefox, Safari y dispositivos físicos.

## 7. Problemas que todavía quedan pendientes

Aunque se corrigieron muchos errores, encontré algunas limitaciones que necesitan más trabajo.

**1. Seguridad de los usuarios**

Actualmente los permisos se controlan desde el navegador. Esto significa que una persona con conocimientos técnicos podría modificar la información desde las herramientas del navegador.

Para solucionar esto correctamente sería necesario implementar un backend con autenticación y permisos controlados desde un servidor.

**2. Almacenamiento de información**

Los datos se guardan en el navegador de cada computadora. Por lo tanto, no se comparten automáticamente entre diferentes equipos.

Por ahora, la única manera de trasladar la información es mediante respaldos JSON.

**3. Notificaciones**

Las notificaciones solamente aparecen dentro del sistema. Todavía no existe un servicio para enviar correos electrónicos o mensajes de texto.

Además, la revisión de los vencimientos depende de que el programa esté abierto.

**4. Archivo de configuración**

No se pudo modificar el archivo `.vscode/launch.json` debido a una limitación de la herramienta utilizada.

## 8. Cambios realizados en el almacenamiento

No realicé modificaciones destructivas en los datos existentes.

Agregué nuevos campos para mejorar el control de los usuarios, préstamos y configuraciones.

Entre ellos se encuentran:

- Días de espera entre advertencias.
- Días límite para recoger libros apartados.
- Cantidad de advertencias de cada préstamo.
- Fecha de la última advertencia.
- Método de protección de contraseña.
- Intentos fallidos de inicio de sesión.
- Tiempo de bloqueo de las cuentas.

La información anterior se conserva y se actualiza automáticamente cuando se abre la nueva versión.

## 9. Algunas decisiones que se pueden modificar

Durante las mejoras establecí algunos valores iniciales que considero adecuados para el funcionamiento del sistema:

- Siete días entre advertencias.
- Tres días de espera para recoger un libro apartado.
- Suspensión de la cuenta al recibir el tercer aviso.
- Reactivación por pago de multa cuando corresponde.

Estos valores se pueden modificar desde la sección de configuración.

## 10. Archivos que fueron modificados

Se realizaron cambios en los siguientes archivos y apartados:

- `index.html`
- `assets/css/app.css`
- `assets/js/config.js`
- `assets/js/core/helpers.js`
- `assets/js/core/data.js`
- `assets/js/core/store.js`
- `assets/js/core/services/` (reglas de negocio separadas por dominio)
- Los archivos de `assets/js/ui/` y de la carpeta `assets/js/ui/admin/`.
- `pruebas/pruebas.js`
- `pruebas/pruebas.html`

No se modificaron los archivos de `assets/js/vendor/` ni `pruebas/ejecutar.js`.

## 11. Correcciones posteriores (17 de noviembre de 2026)

- **Acceso sin poder guardar:** con el almacenamiento lleno o bloqueado ya se puede iniciar sesión, consultar y exportar un respaldo. Los demás cambios se rechazan y se muestra un aviso.
- **Solicitudes sin respuesta:** se cancelan al pasar su fecha de recogida y liberan el cupo del usuario.
- **Ejemplares no devueltos con multa pagada:** se descuentan del inventario, ya no impiden archivar el libro y vuelven al catálogo si se recuperan.
- **Pruebas:** la suite aumentó de 48 a 56 pruebas.

**El objetivo fue dejar un sistema de biblioteca mejor organizado, con menos errores y con una presentación más profesional, sin perder las funciones que ya tenía el proyecto original.**