(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const S = B.services = B.services || {};
  const H = B.helpers;
  const C = S._shared;
  const {
    db,
    findUser,
    findBook,
    findLoan,
    requireUser,
    assertActor,
    requireAdmin,
    actorOf,
    nowISO,
    cleanText,
    notify,
    notifyAdmins,
    addAudit,
    availableCopies,
    committedCopies,
    bookState,
    activeWarnings,
    completedOnTime,
    openLoans,
    hasOutstandingIssue,
    lateReturnsLast90Days,
    limitInfo,
    identificationFor,
    issueWarningInternal,
    suspendInternal,
    reactivateInternal,
    resolutionLabel,
    maybeAutoReactivate,
    OPEN_STATUSES,
    RESERVED_STATUSES,
    OUT_STATUSES,
    CLOSED_STATUSES,
    SYSTEM,
    ID_TYPES,
    MAX_LOGIN_ATTEMPTS,
    LOCK_MINUTES,
    REMINDER_EVERY_DAYS,
    SUSPENSION_CAUSES
  } = C;
  function markNotificationRead(userId, notificationId) {
    assertActor(userId);
    const database = db();
    const item = database.notifications.find(function (n) { return n.id === notificationId && n.userId === userId; });
    if (!item || item.read) return;
    B.store.transaction(function (draft) {
      const index = draft.notifications.findIndex(function (n) { return n.id === notificationId; });
      if (index >= 0) draft.notifications[index] = Object.assign({}, draft.notifications[index], { read: true });
    }, { bestEffort: true }); // Abrir un aviso no debe fallar si no se puede guardar.
  }

  function markAllNotificationsRead(userId) {
    assertActor(userId);
    const database = db();
    const hasUnread = database.notifications.some(function (n) { return n.userId === userId && !n.read; });
    if (!hasUnread) return;
    B.store.transaction(function (draft) {
      draft.notifications.forEach(function (n, index) {
        if (n.userId === userId && !n.read) draft.notifications[index] = Object.assign({}, n, { read: true });
      });
    });
  }

  function notificationsFor(userId) {
    return db().notifications.filter(function (n) { return n.userId === userId; })
      .slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  }

  function unreadCount(userId) {
    return db().notifications.filter(function (n) { return n.userId === userId && !n.read; }).length;
  }

  function auditLog(query, source) {
    const q = query || '';
    return (source || db().audit).slice()
      .filter(function (item) { return H.matches(q, [item.action, item.actorName, item.detail, item.entity]); })
      .sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }

  function userSummary(userId) {
    const database = db();
    const user = requireUser(database, userId);
    const loans = database.loans.filter(function (l) { return l.userId === userId; })
      .sort(function (a, b) { return new Date(b.requestedAt) - new Date(a.requestedAt); });
    const current = loans.filter(function (l) { return OPEN_STATUSES.indexOf(l.status) >= 0; });
    const history = loans.filter(function (l) { return OPEN_STATUSES.indexOf(l.status) < 0; });
    const returned = loans.filter(function (l) { return l.status === 'devuelto'; });
    const onTime = returned.filter(function (l) { return !l.wasLate; }).length;
    const late = returned.filter(function (l) { return l.wasLate; }).length;
    const warnings = activeWarnings(database, user);
    const allWarnings = (user.warnings || []).slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    const sanctions = (user.sanctions || []).slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    return {
      user: user,
      current: current,
      history: history,
      loans: loans,
      returned: returned.length,
      onTime: onTime,
      late: late,
      warnings: warnings,
      allWarnings: allWarnings,
      sanctions: sanctions,
      limit: limitInfo(database, user),
      compliance: returned.length ? Math.round((onTime / returned.length) * 100) : null,
      outstanding: hasOutstandingIssue(database, userId)
    };
  }

  function globalStats() {
    const database = db();
    const today = H.todayISO();
    const activeUsers = database.users.filter(function (u) { return u.role !== 'admin' && u.status === 'activo'; }).length;
    const pendingUsers = database.users.filter(function (u) { return u.role !== 'admin' && u.status === 'pendiente'; }).length;
    const suspendedUsers = database.users.filter(function (u) { return u.role !== 'admin' && u.status === 'suspendido'; }).length;
    const available = database.books.reduce(function (acc, book) {
      return acc + (book.active === false ? 0 : availableCopies(database, book.id));
    }, 0);
    const copies = database.books.reduce(function (acc, book) {
      return acc + (book.active === false ? 0 : Number(book.copiesTotal) || 0);
    }, 0);
    return {
      users: database.users.filter(function (u) { return u.role !== 'admin'; }).length,
      activeUsers: activeUsers,
      pendingUsers: pendingUsers,
      suspendedUsers: suspendedUsers,
      books: database.books.filter(function (b) { return b.active !== false; }).length,
      copies: copies,
      available: available,
      activeLoans: database.loans.filter(function (l) { return ['entregado', 'vencido'].indexOf(l.status) >= 0; }).length,
      pendingLoans: database.loans.filter(function (l) { return l.status === 'pendiente'; }).length,
      readyLoans: database.loans.filter(function (l) { return ['aprobado', 'listo'].indexOf(l.status) >= 0; }).length,
      overdue: database.loans.filter(function (l) { return l.status === 'vencido'; }).length,
      dueSoon: database.loans.filter(function (l) {
        return l.status === 'entregado' && l.dueDate >= today &&
          H.daysBetween(today, l.dueDate) <= Number(database.settings.dueSoonDays);
      }).length,
      deliveredToday: database.loans.filter(function (l) {
        return l.deliveredAt && H.localDateOf(l.deliveredAt) === today;
      }).length,
      returnedToday: database.loans.filter(function (l) {
        return l.status === 'devuelto' && H.localDateOf(l.returnedAt) === today;
      }).length
    };
  }

  /* Cifras para el panel de reportes. `days` limita cada cifra por la fecha
     del evento que mide: solicitud, entrega, devolución, extravío, rechazo o
     cancelación. */
  function reports(days) {
    const database = db();
    const period = Number(days) || 0;
    const cutoff = period ? H.addDays(H.todayISO(), -period) : null;
    const inPeriod = function (value) {
      if (!period) return true;
      const date = H.localDateOf(value);
      return !!date && date >= cutoff;
    };
    const eventDate = function (loan, field) {
      return loan[field] || loan.requestedAt || loan.pickupDate;
    };
    const requested = database.loans.filter(function (l) {
      return inPeriod(l.requestedAt || l.pickupDate);
    });
    const delivered = database.loans.filter(function (l) { return l.deliveredAt && inPeriod(l.deliveredAt); });
    const returned = database.loans.filter(function (l) {
      return l.status === 'devuelto' && l.returnedAt && inPeriod(l.returnedAt);
    });
    const late = returned.filter(function (l) { return l.wasLate; });
    const lost = database.loans.filter(function (l) {
      return l.status === 'extraviado' && inPeriod(eventDate(l, 'lostAt'));
    });
    const rejected = database.loans.filter(function (l) {
      return l.status === 'rechazado' && inPeriod(eventDate(l, 'rejectedAt'));
    });
    const cancelled = database.loans.filter(function (l) {
      return l.status === 'cancelado' && inPeriod(eventDate(l, 'cancelledAt'));
    });
    const count = function (list, key) {
      const map = {};
      list.forEach(function (item) {
        const value = key(item);
        if (value != null) map[value] = (map[value] || 0) + 1;
      });
      return map;
    };
    const byBook = count(delivered, function (l) { return l.bookId; });
    const byUser = count(delivered, function (l) { return l.userId; });
    const top = function (map, find, label, n) {
      return Object.keys(map).map(function (id) {
        const item = find(database, id);
        return { id: id, label: item ? label(item) : 'Registro eliminado', count: map[id] };
      }).sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label, 'es'); }).slice(0, n);
    };
    const byCategory = count(delivered, function (l) {
      const book = findBook(database, l.bookId);
      return book ? book.category : null;
    });
    const sanctioned = database.users.filter(function (u) {
      return u.role !== 'admin' && (u.status === 'suspendido' || (u.sanctions || []).length > 0);
    });
    return {
      requested: requested.length,
      delivered: delivered.length,
      returned: returned.length,
      late: late.length,
      onTimeRate: returned.length ? Math.round(((returned.length - late.length) / returned.length) * 100) : null,
      lost: lost.length,
      rejected: rejected.length,
      cancelled: cancelled.length,
      byStatus: count(requested, function (l) { return l.status; }),
      topBooks: top(byBook, findBook, function (b) { return b.title; }, 5),
      topUsers: top(byUser, findUser, function (u) { return u.name; }, 5),
      byCategory: Object.keys(byCategory).map(function (key) { return { label: key, count: byCategory[key] }; })
        .sort(function (a, b) { return b.count - a.count; }),
      sanctionedUsers: sanctioned.length,
      suspendedUsers: sanctioned.filter(function (u) { return u.status === 'suspendido'; }).length
    };
  }

  Object.assign(S, {
    notificationsFor: notificationsFor,
    unreadCount: unreadCount,
    auditLog: auditLog,
    userSummary: userSummary,
    globalStats: globalStats,
    reports: reports,
    markNotificationRead: markNotificationRead,
    markAllNotificationsRead: markAllNotificationsRead
  });
})(window);
