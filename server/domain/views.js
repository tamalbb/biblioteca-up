'use strict';

const PRIVATE_USER_FIELDS = ['passwordHash', 'salt', 'hashAlg', 'hashIterations', 'failedLogins', 'lockedUntil'];
const HOLDING_STATUSES = ['aprobado', 'listo', 'entregado', 'vencido', 'extraviado'];
const RECENT_NOTIFICATIONS = 200;
const RECENT_AUDIT = 100;

function publicUser(user) {
  const copy = Object.assign({}, user);
  PRIVATE_USER_FIELDS.forEach(function (field) { delete copy[field]; });
  return copy;
}

// Todos los avisos sin leer y los más recientes de los ya leídos.
function notificationsFor(db, userId) {
  const own = db.notifications.filter(function (n) { return n.userId === userId; });
  const firstRecent = own.length - RECENT_NOTIFICATIONS;
  return own.filter(function (n, index) { return !n.read || index >= firstRecent; });
}

/* Lo que cada persona puede ver. A un usuario normal solo se le indica qué
   ejemplares están ocupados, sin revelar quién los tiene. La auditoría completa
   se pide aparte, solo al abrir el historial. */
function stateFor(db, user, revision) {
  const base = {
    version: db.version,
    revision: revision,
    currentUserId: user.id,
    meta: { updatedAt: db.meta.updatedAt },
    settings: db.settings,
    books: db.books,
    notifications: notificationsFor(db, user.id),
    counters: {}
  };
  if (user.role === 'admin') {
    return Object.assign(base, {
      users: db.users.map(publicUser),
      loans: db.loans,
      audit: db.audit.slice(-RECENT_AUDIT),
      auditTotal: db.audit.length,
      counters: db.counters
    });
  }
  const own = db.loans.filter(function (l) { return l.userId === user.id; });
  const occupied = db.loans.filter(function (l) {
    return l.userId !== user.id && HOLDING_STATUSES.indexOf(l.status) >= 0 && !l.copyWrittenOff;
  }).map(function (l, index) {
    return { id: 'ocupado_' + index, bookId: l.bookId, status: l.status, userId: null };
  });
  return Object.assign(base, { users: [publicUser(user)], loans: own.concat(occupied), audit: [] });
}

module.exports = { publicUser: publicUser, stateFor: stateFor };
