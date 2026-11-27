'use strict';

/* Carga datos de ejemplo en la base local de desarrollo.
   Uso, con el servidor apagado: npm run demo */

const { loadConfig } = require('./config');

// Contraseña de todas las cuentas de ejemplo. Solo existe en desarrollo.
const DEMO_PASSWORD = 'Demo2026';
const DEMO_ACCOUNTS = [
  { label: 'Administración', email: 'admin@biblioup.mx' },
  { label: 'Alumno institucional', email: 'estudiante@uas.edu.mx' },
  { label: 'Alumno externo', email: 'mariana@correo.mx' },
  { label: 'Visitante', email: 'tomas@correo.mx' },
  { label: 'Cuenta suspendida', email: 'diego@correo.mx' }
];

async function loadDemo(config) {
  if (config.production || config.databaseUrl || config.dbSecretId) {
    throw new Error('Los datos de ejemplo solo se cargan en la base local de desarrollo.');
  }
  const { openDatabase } = require('./db/database');
  const { createContext } = require('./app');
  const database = await openDatabase(config);
  try {
    const ctx = await createContext({ config: config, database: database, mailer: { send: async function () {} } });
    const done = await ctx.engine.write(null, function (api) {
      api.H.assert(!api.S._shared.db().users.length, 'La base ya tiene cuentas. No se cargó nada.', 'DEMO_NOT_EMPTY');
      const seed = api.B.data.createInitialDb();
      api.B.store.transaction(function (draft) {
        seed.users.forEach(function (user) {
          draft.users.push(Object.assign(user, api.H.passwordRecord(DEMO_PASSWORD), { failedLogins: 0, lockedUntil: null }));
        });
        ['books', 'loans', 'notifications', 'audit'].forEach(function (name) {
          seed[name].forEach(function (item) { draft[name].push(item); });
        });
        draft.settings = seed.settings;
        draft.counters = seed.counters;
      });
      return { users: seed.users.length, books: seed.books.length, loans: seed.loans.length };
    }, {
      // Los avisos de ejemplo no deben convertirse en correos.
      after: function (q) { return q.query('DELETE FROM email_outbox'); }
    });
    return done.result;
  } finally {
    await database.close();
  }
}

if (require.main === module) {
  loadDemo(loadConfig()).then(function (result) {
    console.log('Datos de ejemplo cargados: ' + result.users + ' cuentas, ' + result.books + ' libros y ' + result.loans + ' préstamos.');
    DEMO_ACCOUNTS.forEach(function (account) { console.log('  ' + account.label + ': ' + account.email); });
    console.log('La contraseña está en server/demo.js.');
  }).catch(function (err) {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { DEMO_PASSWORD: DEMO_PASSWORD, DEMO_ACCOUNTS: DEMO_ACCOUNTS, loadDemo: loadDemo };
