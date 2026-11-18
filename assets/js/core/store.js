/* Capa de persistencia. Toda escritura pasa por una transacción: se trabaja
   sobre una copia, se valida y solo entonces se guarda. Si algo falla, la
   base anterior permanece intacta. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const H = B.helpers;

  const DEFAULT_DB_KEY = 'biblioup.db.v2';
  const DEFAULT_SESSION_KEY = 'biblioup.session.v2';

  const listeners = new Set();
  let dbKey = DEFAULT_DB_KEY;
  let sessionKey = DEFAULT_SESSION_KEY;
  let state = { db: null, sessionUserId: null };
  let initialized = false;
  let lastError = '';
  let storageWarning = '';
  // Copia en memoria de la sesión: permite seguir trabajando aunque el
  // navegador no deje escribirla en localStorage.
  let memorySession = null;

  const STORAGE_WARNING = 'El navegador no puede guardar datos en este momento. Puedes consultar la información y exportar un respaldo, pero los cambios se rechazarán hasta liberar espacio o habilitar el almacenamiento.';

  function isQuotaError(err) {
    return !!err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 || err.code === 1014);
  }

  function clone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  // Las imagenes con clave viven en IndexedDB. Al guardar la base principal se
  // omite su data URL para no consumir la cuota de localStorage.
  function serializable(value) {
    const copy = clone(value);
    (copy.users || []).forEach(function (user) {
      if (user.photoKey && user.photoInStore) user.photo = null;
    });
    (copy.books || []).forEach(function (book) {
      if (book.coverKey && book.coverInStore) book.cover = null;
    });
    return copy;
  }

  function storage() {
    try {
      const test = '__biblioup_probe__';
      global.localStorage.setItem(test, '1');
      global.localStorage.removeItem(test);
      return global.localStorage;
    } catch (err) {
      // Lleno no es lo mismo que bloqueado: lo guardado se puede seguir leyendo.
      return isQuotaError(err) ? global.localStorage : null;
    }
  }

  function emit() {
    listeners.forEach(function (listener) {
      try { listener(); } catch (err) { console.error('Error en suscriptor de datos', err); }
    });
  }

  function subscribe(listener) {
    listeners.add(listener);
    return function () { listeners.delete(listener); };
  }

  function getState() {
    return state;
  }

  function getDb() {
    return state.db;
  }

  function getSessionUserId() {
    return state.sessionUserId;
  }

  function currentUser() {
    const db = state.db;
    if (!db || !state.sessionUserId) return null;
    return db.users.find(function (user) { return user.id === state.sessionUserId; }) || null;
  }

  // La sesión caduca tras SESSION_HOURS sin actividad. Cada operación que
  // guarda datos o navega renueva el plazo.
  const SESSION_HOURS = 12;

  function saveSession() {
    memorySession = state.sessionUserId ? {
      userId: state.sessionUserId,
      expiresAt: H.now().getTime() + SESSION_HOURS * 3600000
    } : null;
    const store = storage();
    if (!store) return;
    try {
      if (memorySession) {
        store.setItem(sessionKey, JSON.stringify(memorySession));
      } else {
        store.removeItem(sessionKey);
      }
    } catch (err) { /* la sesión es recuperable */ }
  }

  function readSession() {
    const store = storage();
    if (!store) return null;
    try {
      const raw = store.getItem(sessionKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.userId !== 'string' || !(Number(parsed.expiresAt) > H.now().getTime())) return null;
      return parsed.userId;
    } catch (err) {
      // Formato anterior (solo el identificador) o dato dañado: se pide iniciar sesión otra vez.
      return null;
    }
  }

  function sessionExpired() {
    const userId = state.sessionUserId;
    if (!userId) return false;
    if (memorySession && memorySession.userId === userId && memorySession.expiresAt > H.now().getTime()) return false;
    return readSession() !== userId;
  }

  function touchSession() {
    if (!state.sessionUserId || sessionExpired()) return;
    saveSession();
  }

  function setSession(userId) {
    state = { db: state.db, sessionUserId: userId || null };
    saveSession();
    emit();
  }

  function persist(db) {
    const store = storage();
    if (!store) throw H.AppError('El navegador no permite guardar datos. Revisa la configuración de almacenamiento.', 'STORAGE_UNAVAILABLE');
    try {
      store.setItem(dbKey, JSON.stringify(serializable(db)));
      storageWarning = '';
    } catch (err) {
      throw H.AppError(
        isQuotaError(err)
          ? 'El almacenamiento local del navegador está lleno. Exporta un respaldo y elimina datos que ya no necesites.'
          : 'No se pudieron guardar los cambios. Intenta de nuevo.',
        'STORAGE_WRITE'
      );
    }
  }

  const USER_STATUSES = ['activo', 'pendiente', 'suspendido', 'rechazado'];
  const LOAN_STATUSES = ['pendiente', 'aprobado', 'listo', 'entregado', 'devuelto', 'vencido', 'rechazado', 'cancelado', 'extraviado'];
  const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

  function text(value, fallback) {
    return typeof value === 'string' ? value : (value == null ? (fallback || '') : String(value));
  }

  function image(value) {
    return typeof value === 'string' && IMAGE_RE.test(value) ? value : null;
  }

  function list(value) {
    return Array.isArray(value) ? value.filter(function (item) { return item && typeof item === 'object'; }) : [];
  }

  function uniqueById(items) {
    const seen = new Set();
    return items.filter(function (item) {
      if (typeof item.id !== 'string' || !item.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  function intInRange(value, min, max, fallback) {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  }

  function normalizeSettings(raw) {
    const defaults = B.data.defaultSettings();
    const source = raw && typeof raw === 'object' ? raw : {};
    const settings = Object.assign({}, defaults, source);
    settings.loanDays = intInRange(source.loanDays, 7, 30, defaults.loanDays);
    settings.graceDays = intInRange(source.graceDays, 0, 15, defaults.graceDays);
    settings.warningLimit = intInRange(source.warningLimit, 1, 5, defaults.warningLimit);
    settings.warningExpiryDays = intInRange(source.warningExpiryDays, 30, 730, defaults.warningExpiryDays);
    settings.warningIntervalDays = intInRange(source.warningIntervalDays, 1, 30, defaults.warningIntervalDays);
    settings.pickupWindowDays = intInRange(source.pickupWindowDays, 1, 14, defaults.pickupWindowDays);
    settings.holdDays = intInRange(source.holdDays, 0, 14, defaults.holdDays);
    settings.dueSoonDays = intInRange(source.dueSoonDays, 1, 14, defaults.dueSoonDays);
    settings.maxBooksPerUser = intInRange(source.maxBooksPerUser, 1, 10, defaults.maxBooksPerUser);
    settings.institutionName = text(source.institutionName, defaults.institutionName).slice(0, 120);
    settings.libraryName = text(source.libraryName, defaults.libraryName).slice(0, 120);
    const steps = list(source.limitSteps).map(function (step) {
      return { returns: Number(step.returns), limit: Number(step.limit) };
    }).filter(function (step) {
      return Number.isInteger(step.returns) && step.returns >= 0 && Number.isInteger(step.limit) && step.limit >= 1;
    });
    settings.limitSteps = steps.length ? steps : defaults.limitSteps;
    return settings;
  }

  /* Deja la base en una forma que el resto del sistema puede usar sin
     comprobaciones adicionales. Se aplica a los datos guardados y, sobre todo,
     a los respaldos importados: un archivo dañado o manipulado no debe poder
     romper la interfaz ni introducir contenido activo. */
  function normalizeDb(db) {
    if (!db || typeof db !== 'object' || Array.isArray(db)) return null;
    const stamp = H.nowISO();
    const normalized = {};
    normalized.version = 3;
    normalized.meta = Object.assign({ createdAt: stamp, updatedAt: stamp }, db.meta && typeof db.meta === 'object' ? db.meta : {});
    normalized.settings = normalizeSettings(db.settings);

    normalized.users = uniqueById(list(db.users)).map(function (user) {
      const type = B.data.USER_TYPES[user.type] ? user.type : 'visitante';
      return Object.assign({
        matricula: null, institution: '', career: '', phone: '', idType: '', idNumber: '',
        address: '', suspension: null, rejectionReason: '', lastLoginAt: null,
        failedLogins: 0, lockedUntil: null
      }, user, {
        name: text(user.name, 'Sin nombre').trim() || 'Sin nombre',
        email: H.normalizeEmail(user.email),
        role: user.role === 'admin' ? 'admin' : 'user',
        type: type,
        status: USER_STATUSES.indexOf(user.status) >= 0 ? user.status : 'pendiente',
        photo: image(user.photo),
        photoKey: text(user.photoKey),
        photoPendingKey: '',
        photoInStore: false,
        warnings: list(user.warnings),
        sanctions: list(user.sanctions),
        suspension: user.suspension && typeof user.suspension === 'object' ? user.suspension : null,
        createdAt: text(user.createdAt, stamp),
        salt: text(user.salt),
        passwordHash: text(user.passwordHash)
      });
    });

    // Reparación de datos de la versión 2.0: la cuenta de demostración
    // suspendida se creó sin contraseña y no podía iniciar sesión.
    normalized.users.forEach(function (user) {
      if (user.id === 'usr_diego' && user.salt === 'demo-diego' && !user.hashAlg &&
          H.verifyPassword(user, '').ok) {
        Object.assign(user, H.passwordRecord('123456'));
      }
    });

    normalized.books = uniqueById(list(db.books)).map(function (book) {
      const copies = Number(book.copiesTotal);
      return Object.assign({
        isbn: '', publisher: '', shelf: '', year: null, pages: null, createdAt: stamp
      }, book, {
        title: text(book.title, 'Sin título').trim() || 'Sin título',
        author: text(book.author, 'Autor desconocido').trim() || 'Autor desconocido',
        category: text(book.category, 'General') || 'General',
        topic: text(book.topic, 'General') || 'General',
        genre: text(book.genre, 'Divulgación') || 'Divulgación',
        description: text(book.description),
        copiesTotal: Number.isInteger(copies) && copies >= 0 ? copies : 1,
        cover: image(book.cover),
        coverKey: text(book.coverKey),
        coverPendingKey: '',
        coverInStore: false,
        active: book.active !== false
      });
    });

    normalized.loans = uniqueById(list(db.loans)).filter(function (loan) {
      return LOAN_STATUSES.indexOf(loan.status) >= 0 &&
        typeof loan.userId === 'string' && typeof loan.bookId === 'string' &&
        H.isValidISODate(text(loan.pickupDate)) && H.isValidISODate(text(loan.dueDate));
    }).map(function (loan) {
      const count = Number(loan.warningCount);
      return Object.assign({ code: 'SOL-' + loan.id.slice(-4).toUpperCase(), requestedAt: stamp }, loan, {
        warningCount: Number.isInteger(count) && count >= 0 ? count : (loan.warningIssued ? 1 : 0),
        lastWarningDate: H.isValidISODate(text(loan.lastWarningDate)) ? loan.lastWarningDate : null
      });
    });

    // Datos anteriores: un extravío ya saldado da de baja su ejemplar una sola vez.
    normalized.loans.forEach(function (loan) {
      if (loan.status !== 'extraviado' || !loan.settledAt || loan.copyWrittenOff) return;
      loan.copyWrittenOff = true;
      const book = normalized.books.find(function (item) { return item.id === loan.bookId; });
      if (book) book.copiesTotal = Math.max(0, book.copiesTotal - 1);
    });

    normalized.notifications = uniqueById(list(db.notifications)).map(function (item) {
      return Object.assign({}, item, { title: text(item.title), message: text(item.message), read: !!item.read });
    });
    normalized.audit = uniqueById(list(db.audit));
    const counters = db.counters && typeof db.counters === 'object' ? db.counters : {};
    normalized.counters = { loan: Math.max(intInRange(counters.loan, 0, 1e9, 0), normalized.loans.length) };
    return normalized;
  }

  /* Importa los datos de la versión anterior (claves lib_books y lib_loans)
     sin borrar ni sobrescribir los originales. */
  function migrateLegacy(seedDb) {
    const store = storage();
    if (!store) return seedDb;
    let rawBooks = null;
    let rawLoans = null;
    try {
      rawBooks = store.getItem('lib_books');
      rawLoans = store.getItem('lib_loans');
    } catch (err) { return seedDb; }
    if (!rawBooks && !rawLoans) return seedDb;

    try {
      const legacyBooks = rawBooks ? JSON.parse(rawBooks) : [];
      const legacyLoans = rawLoans ? JSON.parse(rawLoans) : [];
      if (!Array.isArray(legacyBooks) || !legacyBooks.length) return seedDb;

      const today = H.todayISO();
      const outByBook = {};
      const mappedLoans = [];

      legacyLoans.forEach(function (loan, index) {
        const book = legacyBooks.find(function (b) { return String(b.id) === String(loan.bookId); });
        if (!book) return;
        let status = 'entregado';
        if (loan.returned) status = 'devuelto';
        else if (loan.lost) status = 'extraviado';
        else if (loan.due && loan.due < today) status = 'vencido';
        if (status === 'entregado' || status === 'vencido' || status === 'extraviado') {
          outByBook[book.id] = (outByBook[book.id] || 0) + 1;
        }
        const matcher = String(loan.user || '').toLowerCase();
        const owner = seedDb.users.find(function (u) {
          return u.name.toLowerCase() === matcher || u.email.toLowerCase().split('@')[0] === matcher.split(' ')[0];
        }) || seedDb.users.find(function (u) { return u.id === 'usr_jesus'; });

        mappedLoans.push({
          id: 'loan_legacy_' + index + '_' + Date.now(),
          code: 'LEG-' + String(index + 1).padStart(4, '0'),
          bookId: 'book_legacy_' + book.id,
          userId: owner.id,
          status: status,
          requestedAt: (loan.loan || today) + 'T10:00:00.000Z',
          pickupDate: loan.loan || today,
          dueDate: loan.due || H.addDays(today, 14),
          approvedAt: (loan.loan || today) + 'T10:00:00.000Z',
          approvedBy: 'usr_admin',
          deliveredAt: (loan.loan || today) + 'T11:00:00.000Z',
          deliveredBy: 'usr_admin',
          identityConfirmed: true,
          dueSoonNotified: false,
          lastReminder: null,
          warningIssued: !!loan.lost,
          returnedAt: loan.returned ? (loan.due || today) + 'T12:00:00.000Z' : null,
          returnedBy: loan.returned ? 'usr_admin' : null,
          wasLate: false,
          lateDaysAtReturn: 0,
          legacy: true
        });
      });

      const mappedBooks = legacyBooks.map(function (book) {
        return {
          id: 'book_legacy_' + book.id,
          title: book.title || 'Sin título',
          author: book.author || 'Autor desconocido',
          isbn: '', category: 'General', topic: 'General', genre: 'Divulgación',
          publisher: '', year: null, pages: null, shelf: '',
          copiesTotal: Math.max(0, Number(book.copies) || 0) + (outByBook[book.id] || 0),
          description: book.desc || 'Sin descripción registrada.',
          cover: book.coverImage || null,
          active: true,
          createdAt: H.nowISO(),
          legacy: true
        };
      });

      const legacyTitles = new Set(mappedBooks.map(function (b) { return H.normalize(b.title); }));
      const extraBooks = seedDb.books.filter(function (book) {
        return !legacyTitles.has(H.normalize(book.title));
      });

      return Object.assign({}, seedDb, {
        books: mappedBooks.concat(extraBooks),
        loans: mappedLoans,
        audit: seedDb.audit.concat([{
          id: H.uid('aud'),
          at: H.nowISO(),
          actorId: 'system', actorName: 'Sistema',
          action: 'migración de datos',
          entity: 'sistema', entityId: 'legacy',
          detail: 'Se importaron ' + mappedBooks.length + ' libros y ' + mappedLoans.length + ' préstamos de la versión anterior.'
        }])
      });
    } catch (err) {
      console.warn('No se pudieron migrar los datos anteriores:', err);
      return seedDb;
    }
  }

  function loadFromStorage() {
    const store = storage();
    if (!store) {
      storageWarning = STORAGE_WARNING;
      return null;
    }
    try {
      const raw = store.getItem(dbKey);
      if (!raw) return null;
      return normalizeDb(JSON.parse(raw));
    } catch (err) {
      lastError = 'La base de datos guardada está dañada. Se inició una copia nueva.';
      try {
        store.setItem(dbKey + '.corrupt.' + Date.now(), store.getItem(dbKey) || '');
      } catch (e) { /* sin respaldo disponible */ }
      return null;
    }
  }

  function init(options) {
    const opts = options || {};
    if (opts.storageKey) dbKey = opts.storageKey;
    if (opts.sessionKey) sessionKey = opts.sessionKey;
    storageWarning = '';

    let db;
    if (opts.data) {
      db = normalizeDb(clone(opts.data));
    } else {
      db = loadFromStorage();
      if (!db) {
        const demo = !(B.config && B.config.demoMode === false);
        db = normalizeDb(demo ? migrateLegacy(B.data.createInitialDb()) : B.data.createEmptyDb());
        try { persist(db); } catch (err) { storageWarning = STORAGE_WARNING; }
      }
    }

    let sessionUserId = opts.sessionUserId !== undefined ? opts.sessionUserId : readSession();
    if (sessionUserId && !db.users.some(function (u) { return u.id === sessionUserId; })) {
      sessionUserId = null;
    }

    state = { db: db, sessionUserId: sessionUserId };
    initialized = true;
    saveSession();
    emit();
  }

  function ensure() {
    if (!initialized || !state.db) throw H.AppError('La aplicación aún no está lista.', 'STORE_NOT_READY');
  }

  /* Con bestEffort el cambio se conserva en memoria aunque no pueda guardarse.
     Solo es para datos de control como los del inicio de sesión: sin esto, un
     almacenamiento lleno impediría entrar a exportar el respaldo. */
  function transaction(mutator, options) {
    ensure();
    const draft = clone(state.db);
    const result = mutator(draft);
    draft.meta = Object.assign({}, draft.meta, { updatedAt: H.nowISO() });
    try {
      persist(draft);
    } catch (err) {
      if (!options || !options.bestEffort) throw err;
      storageWarning = STORAGE_WARNING;
    }
    state = { db: draft, sessionUserId: state.sessionUserId };
    if (state.sessionUserId) saveSession();
    emit();
    return result;
  }

  function hydrateImages(images) {
    ensure();
    if (!images || typeof images !== 'object') return 0;
    let restored = 0;
    let changed = false;
    state.db.users.forEach(function (user) {
      if (user.photoKey && images[user.photoKey] && !user.photo) {
        user.photo = images[user.photoKey];
        user.photoInStore = true;
        changed = true;
        restored++;
      }
    });
    state.db.books.forEach(function (book) {
      if (book.coverKey && images[book.coverKey] && !book.cover) {
        book.cover = images[book.coverKey];
        book.coverInStore = true;
        changed = true;
        restored++;
      }
    });
    if (changed) emit();
    return restored;
  }

  function attachImageKey(kind, id, key, force) {
    ensure();
    const draft = clone(state.db);
    let target = null;
    let keyField = '';
    let pendingField = '';
    if (kind === 'user') {
      target = draft.users.find(function (user) { return user.id === id; }) || null;
      keyField = 'photoKey';
      pendingField = 'photoPendingKey';
    } else if (kind === 'book') {
      target = draft.books.find(function (book) { return book.id === id; }) || null;
      keyField = 'coverKey';
      pendingField = 'coverPendingKey';
    }
    if (!target || !key) return false;
    if (!force && target[pendingField] !== key) return false;
    target[keyField] = key;
    target[pendingField] = '';
    if (kind === 'user') target.photoInStore = true;
    else target.coverInStore = true;
    draft.meta = Object.assign({}, draft.meta, { updatedAt: H.nowISO() });
    persist(draft);
    state = { db: draft, sessionUserId: state.sessionUserId };
    if (state.sessionUserId) saveSession();
    emit();
    return true;
  }

  function replaceDb(nextDb) {
    const normalized = normalizeDb(nextDb);
    if (!normalized) throw H.AppError('El archivo no contiene una base de datos válida.', 'IMPORT_INVALID');
    const hasAdmin = normalized.users.some(function (u) {
      return u.role === 'admin' && u.status === 'activo' && u.passwordHash;
    });
    if (!hasAdmin) {
      throw H.AppError('El respaldo no incluye ninguna cuenta administradora activa. No se restauró para evitar que el sistema quede sin acceso.', 'IMPORT_NO_ADMIN');
    }
    normalized.meta = Object.assign({}, normalized.meta, { updatedAt: H.nowISO() });
    persist(normalized);
    state = { db: normalized, sessionUserId: state.sessionUserId && normalized.users.some(function (u) { return u.id === state.sessionUserId; }) ? state.sessionUserId : null };
    saveSession();
    emit();
  }

  function reset(data) {
    const db = normalizeDb(clone(data || B.data.createInitialDb()));
    persist(db);
    state = { db: db, sessionUserId: null };
    saveSession();
    emit();
  }

  function setClock(fn) {
    H.clock.now = fn;
  }

  function resetClock() {
    H.clock.now = function () { return new Date(); };
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('storage', function (event) {
      if (!initialized) return;
      if (event.key === dbKey) {
        const loaded = loadFromStorage();
        if (loaded) {
          const imageCache = {};
          (state.db.users || []).forEach(function (user) {
            if (user.photoKey && user.photo) imageCache[user.photoKey] = user.photo;
          });
          (state.db.books || []).forEach(function (book) {
            if (book.coverKey && book.cover) imageCache[book.coverKey] = book.cover;
          });
          loaded.users.forEach(function (user) {
            if (user.photoKey && imageCache[user.photoKey]) {
              user.photo = imageCache[user.photoKey];
              user.photoInStore = true;
            }
          });
          loaded.books.forEach(function (book) {
            if (book.coverKey && imageCache[book.coverKey]) {
              book.cover = imageCache[book.coverKey];
              book.coverInStore = true;
            }
          });
          state = { db: loaded, sessionUserId: state.sessionUserId };
          if (B.images && B.images.hydrate) B.images.hydrate();
          emit();
        }
      }
      if (event.key === sessionKey) {
        let sessionUserId = readSession();
        if (sessionUserId && !state.db.users.some(function (u) { return u.id === sessionUserId; })) sessionUserId = null;
        state = { db: state.db, sessionUserId: sessionUserId };
        emit();
      }
    });
  }

  B.store = {
    init: init,
    subscribe: subscribe,
    getState: getState,
    getDb: getDb,
    currentUser: currentUser,
    getSessionUserId: getSessionUserId,
    setSession: setSession,
    sessionExpired: sessionExpired,
    touchSession: touchSession,
    transaction: transaction,
    hydrateImages: hydrateImages,
    attachImageKey: attachImageKey,
    replaceDb: replaceDb,
    reset: reset,
    setClock: setClock,
    resetClock: resetClock,
    lastError: function () { return lastError || storageWarning; },
    keys: function () { return { db: dbKey, session: sessionKey }; }
  };
})(window);
