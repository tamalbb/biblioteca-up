/* Conexión con el servidor. Mantiene en memoria los datos que la sesión puede
   ver y reemplaza las operaciones de escritura por llamadas a la API. Las
   consultas de los servicios siguen funcionando sobre esos datos. */
(function (global) {
  'use strict';

  const B = global.Biblio;
  const H = B.helpers;
  const S = B.services;

  const SYNC_EVERY_MS = 20000;
  const COMMANDS = ['requestLoan', 'cancelLoan', 'updateProfile', 'setProfilePhoto', 'removeProfilePhoto',
    'changePassword', 'markAllNotificationsRead', 'approveLoan', 'rejectLoan', 'deliverLoan', 'returnLoan',
    'markLoanLost', 'createBook', 'updateBook', 'setBookActive', 'updateSettings', 'createAdmin', 'resetPassword',
    'adminUpdateUser', 'issueWarning', 'suspendUser', 'reactivateUser', 'approveMatricula', 'rejectMatricula'];

  const listeners = new Set();
  const sessionLostListeners = new Set();
  let publicInfo = { needsSetup: false, setupTokenRequired: false };
  let state = { db: anonymousDb(), sessionUserId: null };
  let revision = null;
  let connectionError = '';
  let resetToken = '';
  let startupNotice = null;
  let syncTimer = null;

  function anonymousDb() {
    const settings = B.data.defaultSettings();
    if (publicInfo && publicInfo.libraryName) settings.libraryName = publicInfo.libraryName;
    if (publicInfo && publicInfo.institutionName) settings.institutionName = publicInfo.institutionName;
    return { version: 3, meta: {}, settings: settings, users: [], books: [], loans: [], notifications: [], audit: [], counters: {} };
  }

  function emit() {
    listeners.forEach(function (listener) {
      try { listener(); } catch (err) { console.error('Error en suscriptor de datos', err); }
    });
  }

  function setConnectionError(message) {
    if (connectionError === message) return;
    connectionError = message;
    emit();
  }

  async function request(method, path, body) {
    let response;
    try {
      response = await global.fetch(path, {
        method: method,
        credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (err) {
      throw H.AppError('No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.', 'NETWORK');
    }
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
    if (!response.ok) {
      const info = (data && data.error) || {};
      throw H.AppError(info.message || 'El servidor no pudo completar la operación.', info.code || 'SERVER');
    }
    setConnectionError('');
    return data;
  }

  function clearSession() {
    revision = null;
    state = { db: anonymousDb(), sessionUserId: null };
    emit();
  }

  function sessionLost() {
    if (!state.sessionUserId) return;
    clearSession();
    sessionLostListeners.forEach(function (listener) { listener(); });
  }

  async function refresh() {
    let data;
    try {
      data = await request('GET', '/api/state');
    } catch (err) {
      if (err.code === 'AUTH_REQUIRED') sessionLost();
      throw err;
    }
    if (revision !== null && data.currentUserId === state.sessionUserId && Number(data.revision) < Number(revision)) return;
    revision = data.revision;
    state = { db: data, sessionUserId: data.currentUserId };
    emit();
  }

  async function refreshPublicInfo() {
    publicInfo = await request('GET', '/api/public');
  }

  async function command(name, args) {
    const clean = args.slice();
    while (clean.length && clean[clean.length - 1] === undefined) clean.pop();
    try {
      const data = await request('POST', '/api/commands/' + name, { args: clean });
      await refresh();
      return data.result;
    } catch (err) {
      if (err.code === 'AUTH_REQUIRED') sessionLost();
      else if (err.code !== 'NETWORK') refresh().catch(function () {});
      throw err;
    }
  }

  async function enter(path, body) {
    const data = await request('POST', path, body);
    publicInfo.needsSetup = false;
    revision = null;
    await refresh();
    return data.user.id;
  }

  COMMANDS.forEach(function (name) {
    S[name] = function (_actorId) {
      return command(name, Array.prototype.slice.call(arguments, 1));
    };
  });

  // Marcar un aviso nunca debe interrumpir la navegación.
  S.markNotificationRead = function (_actorId, notificationId) {
    return command('markNotificationRead', [notificationId]).catch(function () {});
  };
  S.login = function (email, password) {
    return enter('/api/auth/login', { email: email, password: password });
  };
  S.registerUser = function (payload) {
    return enter('/api/auth/register', payload);
  };
  S.createFirstAdmin = function (payload) {
    return enter('/api/auth/setup', payload);
  };
  S.needsSetup = function () { return !!publicInfo.needsSetup; };
  S.sweep = function () { return 0; };

  function takeLinkToken() {
    const match = /^#\/?(restablecer|verificar)\?token=([\w-]+)$/.exec(global.location.hash || '');
    if (!match) return null;
    // El enlace sale del historial en cuanto se abre.
    global.history.replaceState(null, '', global.location.pathname);
    return { kind: match[1], token: match[2] };
  }

  async function confirmEmail(token) {
    try {
      await request('POST', '/api/email/verify', { token: token });
      startupNotice = { message: 'Tu correo quedó confirmado.', tone: 'success' };
    } catch (err) {
      startupNotice = { message: err.message, tone: 'error' };
    }
  }

  async function init() {
    const link = takeLinkToken();
    resetToken = link && link.kind === 'restablecer' ? link.token : '';
    await refreshPublicInfo();
    state = { db: anonymousDb(), sessionUserId: null };
    if (link && link.kind === 'verificar') await confirmEmail(link.token);
    if (!resetToken) {
      try {
        await refresh();
      } catch (err) {
        if (err.code !== 'AUTH_REQUIRED') throw err;
      }
    }
    emit();
  }

  async function syncNow() {
    if (!state.sessionUserId || global.document.hidden) return;
    try {
      const data = await request('GET', '/api/revision');
      if (data.revision !== revision) await refresh();
    } catch (err) {
      if (err.code === 'AUTH_REQUIRED') sessionLost();
      else if (err.code === 'NETWORK') setConnectionError('Sin conexión con el servidor. Los datos en pantalla pueden no estar actualizados.');
    }
  }

  function startSync() {
    if (syncTimer) return;
    syncTimer = global.setInterval(syncNow, SYNC_EVERY_MS);
    global.document.addEventListener('visibilitychange', syncNow);
    global.addEventListener('focus', syncNow);
  }

  B.store = {
    init: init,
    startSync: startSync,
    subscribe: function (listener) {
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    },
    onSessionLost: function (listener) {
      sessionLostListeners.add(listener);
      return function () { sessionLostListeners.delete(listener); };
    },
    getState: function () { return state; },
    getDb: function () { return state.db; },
    getSessionUserId: function () { return state.sessionUserId; },
    currentUser: function () {
      return state.db.users.find(function (u) { return u.id === state.sessionUserId; }) || null;
    },
    logout: function () {
      clearSession();
      return request('POST', '/api/auth/logout', {}).catch(function () {});
    },
    publicInfo: function () { return publicInfo; },
    resetToken: function () { return resetToken; },
    clearResetToken: function () { resetToken = ''; emit(); },
    takeStartupNotice: function () {
      const notice = startupNotice;
      startupNotice = null;
      return notice;
    },
    loadAudit: function () {
      return request('GET', '/api/audit').then(function (data) { return data.audit; });
    },
    resendVerification: function () {
      return request('POST', '/api/email/resend', {});
    },
    requestPasswordReset: function (email) {
      return request('POST', '/api/password/forgot', { email: email });
    },
    completePasswordReset: function (token, password) {
      return request('POST', '/api/password/reset', { token: token, password: password });
    },
    lastError: function () { return connectionError; }
  };
})(window);
