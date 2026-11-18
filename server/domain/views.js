'use strict';

const PRIVATE_USER_FIELDS = ['passwordHash', 'salt', 'hashAlg', 'hashIterations', 'failedLogins', 'lockedUntil'];
const HOLDING_STATUSES = ['aprobado', 'listo', 'entregado', 'vencido', 'extraviado'];

function publicUser(user) {
  const copy = Object.assign({}, user);
  PRIVATE_USER_FIELDS.forEach(function (field) { delete copy[field]; });
  return copy;
}

/* Lo que cada persona puede ver. A un usuario normal solo se le indica qué
   ejemplares están ocupados, sin revelar quién los tiene. */
function stateFor(db, user, revision) {
  const base = {
    version: db.version,
    revision: revision,
    currentUserId: user.id,
    meta: { updatedAt: db.meta.updatedAt },
    settings: db.settings,
    books: db.books,
    notifications: db.notifications.filter(function (n) { return n.userId === user.id; }),
    counters: {}
  };
  if (user.role === 'admin') {
    return Object.assign(base, { users: db.users.map(publicUser), loans: db.loans, audit: db.audit, counters: db.counters });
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
