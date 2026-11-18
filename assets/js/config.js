/* Configuración general de la aplicación.
   demoMode solo se activa al abrir la app en el mismo equipo (file://,
   localhost o 127.0.0.1). En un dominio público la base inicia vacía y la
   primera persona que abre el sistema crea la cuenta administradora, de modo
   que las cuentas de prueba nunca quedan expuestas. Solo afecta a un navegador
   que aún no tenga datos guardados. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const host = (global.location && global.location.hostname) || '';
  const isLocal = host === '' || host === '0.0.0.0' || host === '127.0.0.1' ||
    host === '::1' || host === '[::1]' || host === 'localhost' || /\.localhost$/.test(host);

  B.config = {
    demoMode: isLocal,
    appName: 'Biblioteca Up',
    version: '2.1',
    photoSize: 500,
    maxPhotoMB: 5,
    demoAccounts: [
      { label: 'Administración', email: 'admin@biblioup.mx', password: '123456' },
      { label: 'Alumno institucional', email: 'estudiante@uas.edu.mx', password: '123456' },
      { label: 'Alumno externo', email: 'mariana@correo.mx', password: '123456' },
      { label: 'Visitante', email: 'tomas@correo.mx', password: '123456' },
      { label: 'Cuenta suspendida', email: 'diego@correo.mx', password: '123456' }
    ]
  };
})(window);
