'use strict';

/* Ejecuta en el servidor las mismas reglas de negocio que usa la aplicación.
   Los scripts se cargan aislados y operan sobre una copia de los datos. Son
   síncronos: mientras corre `run` ninguna otra petición puede intercalarse. */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CORE_DIR = path.join(__dirname, '..', '..', 'assets', 'js', 'core');
const SCRIPTS = ['helpers.js', 'data.js', '@store'].concat(
  ['shared', 'auth', 'accounts', 'books', 'loans', 'catalog', 'reports', 'settings']
    .map(function (name) { return path.join('services', name + '.js'); })
);

const CLOSED_LOANS = new Set(['devuelto', 'rechazado', 'cancelado']);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/* El historial crece sin parar y no se modifica: avisos, auditoría y préstamos
   cerrados se comparten entre versiones en lugar de copiarse en cada escritura.
   Quedan congelados para que un cambio accidental falle en vez de pasar inadvertido. */
function freezeHistory(db) {
  [db.notifications, db.audit].forEach(function (items) {
    items.forEach(function (item) { if (!Object.isFrozen(item)) Object.freeze(item); });
  });
  db.loans.forEach(function (loan) {
    if (CLOSED_LOANS.has(loan.status) && !Object.isFrozen(loan)) Object.freeze(loan);
  });
  return db;
}

function draftOf(db) {
  return Object.assign({}, db, {
    meta: clone(db.meta),
    settings: clone(db.settings),
    counters: clone(db.counters),
    users: clone(db.users),
    books: clone(db.books),
    loans: db.loans.map(function (loan) { return Object.isFrozen(loan) ? loan : clone(loan); }),
    notifications: db.notifications.slice(),
    audit: db.audit.slice()
  });
}

function createCore(options) {
  const opts = options || {};
  const scryptCost = opts.scryptCost || 32768;
  const scryptOptions = { N: scryptCost, r: 8, p: 1, maxmem: 256 * scryptCost * 8 };
  const sandbox = {
    console: console,
    crypto: crypto.webcrypto,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  let current = null;

  const store = {
    getDb: function () { return current ? current.db : null; },
    getSessionUserId: function () { return current ? current.actorId : null; },
    transaction: function (mutator) {
      if (!current) throw new Error('Transacción fuera de una operación del servidor.');
      const draft = draftOf(current.db);
      const result = mutator(draft);
      draft.meta = Object.assign({}, draft.meta, { updatedAt: sandbox.Biblio.helpers.nowISO() });
      current.db = freezeHistory(draft);
      current.dirty = true;
      return result;
    }
  };

  SCRIPTS.forEach(function (name) {
    if (name === '@store') {
      sandbox.Biblio.store = store;
      return;
    }
    const filename = path.join(CORE_DIR, name);
    new vm.Script(fs.readFileSync(filename, 'utf8'), { filename: filename }).runInContext(context);
  });

  const B = sandbox.Biblio;
  const H = B.helpers;
  const S = B.services;
  if (opts.now) H.clock.now = function () { return new Date(opts.now()); };

  function derive(password, salt) {
    return crypto.scryptSync(String(password || ''), salt, 32, scryptOptions).toString('hex');
  }

  H.passwordRecord = function (password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return { salt: salt, passwordHash: derive(password, salt), hashAlg: 'scrypt', hashIterations: scryptCost };
  };

  H.verifyPassword = function (user, password) {
    if (!user || !user.passwordHash || user.hashAlg !== 'scrypt') return { ok: false, legacy: false };
    const expected = Buffer.from(user.passwordHash, 'hex');
    const actual = Buffer.from(derive(password, user.salt), 'hex');
    return { ok: expected.length === actual.length && crypto.timingSafeEqual(expected, actual), legacy: false };
  };

  // Iguala el tiempo de respuesta cuando el correo no existe.
  function burnPasswordCheck(password) {
    derive(password, '00000000000000000000000000000000');
  }

  function run(db, actorId, fn) {
    if (current) throw new Error('Ya hay una operación en curso.');
    current = { db: db, actorId: actorId || null, dirty: false };
    let result;
    let error = null;
    try {
      result = fn({ S: S, H: H, B: B, C: S._shared });
    } catch (err) {
      error = err;
    }
    const outcome = { db: current.db, dirty: current.dirty, result: result, error: error };
    current = null;
    return outcome;
  }

  return { B: B, H: H, S: S, C: S._shared, run: run, burnPasswordCheck: burnPasswordCheck, freezeHistory: freezeHistory };
}

module.exports = { createCore: createCore, clone: clone };
