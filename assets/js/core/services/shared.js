/* Reglas de negocio. Ninguna pantalla modifica los datos directamente:
   todas las operaciones pasan por estas funciones y se validan aquí. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const H = B.helpers;
  const S = B.services = B.services || {};

  const OPEN_STATUSES = ['pendiente', 'aprobado', 'listo', 'entregado', 'vencido'];
  const RESERVED_STATUSES = ['aprobado', 'listo'];
  const OUT_STATUSES = ['entregado', 'vencido', 'extraviado'];
  const CLOSED_STATUSES = ['devuelto', 'rechazado', 'cancelado'];
  const SYSTEM = { id: 'system', name: 'Sistema' };
  const ID_TYPES = B.data.ID_TYPES;
  const MAX_LOGIN_ATTEMPTS = 5;
  const LOCK_MINUTES = 5;
  const REMINDER_EVERY_DAYS = 3;

  const SUSPENSION_CAUSES = {
    libro: 'No devolver un libro',
    normas: 'Incumplir las normas de entrega',
    retrasos: 'Acumular retrasos',
    otras: 'Incumplir otras reglas de la biblioteca'
  };

  function db() {
    const current = B.store.getDb();
    H.assert(current, 'La aplicación aún no está lista.', 'STORE_NOT_READY');
    return current;
  }

  function findUser(database, userId) {
    return database.users.find(function (u) { return u.id === userId; }) || null;
  }

  function findBook(database, bookId) {
    return database.books.find(function (b) { return b.id === bookId; }) || null;
  }

  function findLoan(database, loanId) {
    return database.loans.find(function (l) { return l.id === loanId; }) || null;
  }

  function requireUser(database, userId) {
    const user = findUser(database, userId);
    H.assert(user, 'No se encontró la cuenta indicada.', 'USER_NOT_FOUND');
    return user;
  }

  function assertActor(actorId) {
    const sessionId = B.store && typeof B.store.getSessionUserId === 'function' ? B.store.getSessionUserId() : null;
    if (!sessionId) return;
    H.assert(sessionId === actorId, 'La sesión activa no corresponde a la cuenta indicada.', 'SESSION_MISMATCH');
  }

  function requireAdmin(database, actorId) {
    assertActor(actorId);
    const user = findUser(database, actorId);
    H.assert(user && user.role === 'admin', 'Esta acción requiere permisos de administrador.', 'FORBIDDEN');
    return user;
  }

  function actorOf(database, actorId) {
    const user = findUser(database, actorId);
    return user ? { id: user.id, name: user.name } : SYSTEM;
  }

  function nowISO() {
    return H.nowISO();
  }

  function cleanText(value, max) {
    return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, max || 200);
  }

  function notify(database, userId, payload) {
    const user = findUser(database, userId);
    if (!user) return null;
    const item = {
      id: H.uid('notif'),
      userId: userId,
      kind: payload.kind || 'sistema',
      title: payload.title || 'Notificación',
      message: payload.message || '',
      createdAt: nowISO(),
      read: false,
      loanId: payload.loanId || null
    };
    database.notifications.push(item);
    return item;
  }

  function notifyAdmins(database, payload) {
    database.users.filter(function (u) { return u.role === 'admin' && u.status === 'activo'; })
      .forEach(function (admin) { notify(database, admin.id, payload); });
  }

  function addAudit(database, actor, action, entity, entityId, detail) {
    database.audit.push({
      id: H.uid('aud'),
      at: nowISO(),
      actorId: actor.id,
      actorName: actor.name,
      action: action,
      entity: entity,
      entityId: entityId,
      detail: detail || ''
    });
  }

  // Un extravío saldado ya se descontó de copiesTotal: no debe contarse otra vez.
  function holdsCopy(loan) {
    return OUT_STATUSES.indexOf(loan.status) >= 0 && !loan.copyWrittenOff;
  }

  function availableCopies(database, bookId) {
    const book = findBook(database, bookId);
    if (!book) return 0;
    const out = database.loans.filter(function (l) {
      return l.bookId === bookId && holdsCopy(l);
    }).length;
    const reserved = database.loans.filter(function (l) {
      return l.bookId === bookId && RESERVED_STATUSES.indexOf(l.status) >= 0;
    }).length;
    return Math.max(0, (Number(book.copiesTotal) || 0) - out - reserved);
  }

  function committedCopies(database, bookId) {
    return database.loans.filter(function (l) {
      return l.bookId === bookId && (holdsCopy(l) || RESERVED_STATUSES.indexOf(l.status) >= 0);
    }).length;
  }

  function bookState(database, book) {
    if (!book.active) return 'Archivado';
    return availableCopies(database, book.id) > 0 ? 'Disponible' : 'Agotado';
  }

  function activeWarnings(database, user) {
    const limit = Number(database.settings.warningExpiryDays) || 180;
    const cutoff = H.now().getTime() - limit * H.DAY_MS;
    return (user.warnings || []).filter(function (w) {
      if (w.revokedAt) return false;
      const created = new Date(w.createdAt).getTime();
      return !isNaN(created) && created >= cutoff;
    });
  }

  function completedOnTime(database, userId) {
    return database.loans.filter(function (l) {
      return l.userId === userId && l.status === 'devuelto' && !l.wasLate;
    }).length;
  }

  function openLoans(database, userId) {
    return database.loans.filter(function (l) {
      return l.userId === userId && OPEN_STATUSES.indexOf(l.status) >= 0;
    });
  }

  function hasOutstandingIssue(database, userId) {
    const today = H.todayISO();
    return database.loans.some(function (l) {
      if (l.userId !== userId) return false;
      if (l.status === 'vencido') return true;
      // Un ejemplar no devuelto deja de contar cuando se cubrió la multa.
      if (l.status === 'extraviado') return !l.settledAt;
      return l.status === 'entregado' && l.dueDate < today;
    });
  }

  function lateReturnsLast90Days(database, userId) {
    const cutoff = H.now().getTime() - 90 * H.DAY_MS;
    return database.loans.filter(function (l) {
      if (l.userId !== userId || l.status !== 'devuelto' || !l.wasLate) return false;
      const returned = new Date(l.returnedAt || 0).getTime();
      return !isNaN(returned) && returned >= cutoff;
    }).length;
  }

  function limitInfo(database, user) {
    const settings = database.settings;
    const max = Number(settings.maxBooksPerUser) || 5;
    const steps = (settings.limitSteps || []).slice()
      .sort(function (a, b) { return a.returns - b.returns; });

    const onTime = completedOnTime(database, user.id);
    let base = 1;
    steps.forEach(function (step) {
      if (onTime >= step.returns) base = Number(step.limit) || 1;
    });
    base = H.clamp(base, 1, max);

    const warnings = activeWarnings(database, user).length;
    let penalty = 0;
    if (hasOutstandingIssue(database, user.id)) penalty += 2;
    if (lateReturnsLast90Days(database, user.id) >= 2) penalty += 1;
    if (warnings >= 2) penalty += 1;

    const effective = H.clamp(base - penalty, 1, max);
    const used = openLoans(database, user.id).length;
    return {
      limit: effective,
      baseLimit: base,
      penalty: penalty,
      used: used,
      availableSlots: Math.max(0, effective - used),
      onTimeReturns: onTime,
      warnings: warnings,
      canRequest: user.status === 'activo' && used < effective
    };
  }

  function identificationFor(user) {
    if (user.type === 'institucional') return 'tu credencial de estudiante y una identificación oficial';
    if (user.type === 'externa') return 'tu credencial escolar vigente y una identificación oficial';
    return 'una identificación oficial vigente con fotografía';
  }

  function issueWarningInternal(database, user, options) {
    const opts = options || {};
    const warning = {
      id: H.uid('warn'),
      reason: opts.reason || 'Incumplimiento de las normas',
      message: opts.message || '',
      createdAt: nowISO(),
      by: opts.by || 'Sistema',
      loanId: opts.loanId || null,
      revokedAt: null,
      revokedReason: null
    };
    user.warnings = user.warnings || [];
    user.warnings.push(warning);

    notify(database, user.id, {
      kind: 'advertencia',
      title: 'Advertencia registrada',
      message: (warning.message || warning.reason + '.') + ' Tienes ' + activeWarnings(database, user).length + ' de ' +
        database.settings.warningLimit + ' advertencias; al llegar al límite la cuenta se suspende.',
      loanId: warning.loanId
    });
    addAudit(database, opts.by === 'Sistema' ? SYSTEM : { id: opts.actorId || 'system', name: opts.by || 'Sistema' },
      'advertencia registrada', 'user', user.id,
      warning.reason + (warning.message ? '. ' + warning.message : ''));

    if (user.status !== 'suspendido' && activeWarnings(database, user).length >= Number(database.settings.warningLimit)) {
      const cause = hasOutstandingIssue(database, user.id) ? 'libro' : 'retrasos';
      suspendInternal(database, user, {
        cause: cause,
        reason: SUSPENSION_CAUSES[cause],
        note: 'Suspensión automática al acumular ' + activeWarnings(database, user).length + ' advertencias.',
        by: 'Sistema'
      });
    }
    return warning;
  }

  function suspendInternal(database, user, options) {
    const opts = options || {};
    const suspension = {
      id: H.uid('susp'),
      cause: opts.cause || 'otras',
      reason: opts.reason || SUSPENSION_CAUSES[opts.cause] || SUSPENSION_CAUSES.otras,
      note: opts.note || '',
      at: nowISO(),
      by: opts.by || 'Sistema',
      actorId: opts.actorId || null,
      resolved: false,
      resolvedAt: null,
      resolvedBy: null,
      resolution: null
    };
    user.status = 'suspendido';
    user.suspension = suspension;
    user.sanctions = user.sanctions || [];
    user.sanctions.push(Object.assign({}, suspension));

    const reactivation = suspension.cause === 'libro'
      ? ' Para reactivar la cuenta deberás devolver el ejemplar pendiente o cubrir la multa correspondiente, cuando la institución lo autorice.'
      : ' La biblioteca revisará tu caso antes de reactivar la cuenta.';
    notify(database, user.id, {
      kind: 'suspension',
      title: 'Cuenta suspendida',
      message: 'Tu cuenta fue suspendida. Motivo: ' + suspension.reason + '.' + (suspension.note ? ' ' + suspension.note : '') + reactivation
    });
    addAudit(database, opts.by === 'Sistema' ? SYSTEM : { id: opts.actorId, name: opts.by },
      'cuenta suspendida', 'user', user.id,
      suspension.reason + (suspension.note ? '. ' + suspension.note : ''));
    return suspension;
  }

  function reactivateInternal(database, user, options) {
    const opts = options || {};
    const suspension = user.suspension || {};
    const resolvedAt = nowISO();
    if (user.suspension) {
      user.suspension.resolved = true;
      user.suspension.resolvedAt = resolvedAt;
      user.suspension.resolvedBy = opts.actorName || 'Sistema';
      user.suspension.resolution = opts.resolution || 'devolucion';
      user.suspension.resolutionNote = opts.note || '';
    }
    (user.sanctions || []).forEach(function (sanction) {
      if (sanction.id === suspension.id && !sanction.resolvedAt) {
        sanction.resolvedAt = resolvedAt;
        sanction.resolvedBy = opts.actorName || 'Sistema';
        sanction.resolution = opts.resolution || 'devolucion';
      }
    });
    (user.warnings || []).forEach(function (warning) {
      if (!warning.revokedAt) {
        warning.revokedAt = resolvedAt;
        warning.revokedReason = 'Reactivación de la cuenta';
      }
    });
    user.status = 'activo';
    user.suspension = null;

    // El pago de la multa salda los ejemplares reportados como no devueltos.
    if (opts.resolution === 'multa_pagada') {
      database.loans.forEach(function (loan) {
        if (loan.userId === user.id && loan.status === 'extraviado' && !loan.settledAt) {
          loan.settledAt = resolvedAt;
          loan.settledBy = opts.actorName || 'Sistema';
          loan.settledResolution = 'multa_pagada';
          loan.copyWrittenOff = true;
          const book = findBook(database, loan.bookId);
          if (book) {
            book.copiesTotal = Math.max(0, (Number(book.copiesTotal) || 0) - 1);
            addAudit(database, opts.actor || SYSTEM, 'ejemplar dado de baja', 'book', book.id,
              '«' + book.title + '»: ejemplar no devuelto y multa cubierta (' + loan.code + ').');
          }
        }
      });
    }

    notify(database, user.id, {
      kind: 'reactivacion',
      title: 'Cuenta reactivada',
      message: 'Tu cuenta está activa nuevamente.' +
        (hasOutstandingIssue(database, user.id)
          ? ' Aún tienes un préstamo vencido: devuélvelo para poder solicitar otros libros.'
          : ' Ya puedes solicitar préstamos.') +
        ' Las advertencias anteriores quedaron archivadas en tu historial.'
    });
    addAudit(database, opts.actor || SYSTEM, 'cuenta reactivada', 'user', user.id,
      (opts.note || 'Reactivación autorizada.') + ' Resolución: ' + resolutionLabel(opts.resolution) + '.');
  }

  function resolutionLabel(resolution) {
    if (resolution === 'multa_pagada') return 'multa pagada';
    if (resolution === 'devolucion') return 'devolución del ejemplar';
    if (resolution === 'decision') return 'decisión administrativa';
    return 'autorización administrativa';
  }

  function maybeAutoReactivate(database, userId) {
    const user = findUser(database, userId);
    if (!user || user.status !== 'suspendido') return false;
    if (!user.suspension || user.suspension.cause !== 'libro') return false;
    if (hasOutstandingIssue(database, userId)) return false;
    reactivateInternal(database, user, {
      resolution: 'devolucion',
      note: 'Reactivación automática al registrarse la devolución del último ejemplar pendiente.',
      actor: SYSTEM,
      actorName: 'Sistema'
    });
    return true;
  }

  Object.defineProperty(S, '_shared', { enumerable: false, value: {
    db: db,
    findUser: findUser,
    findBook: findBook,
    findLoan: findLoan,
    requireUser: requireUser,
    assertActor: assertActor,
    requireAdmin: requireAdmin,
    actorOf: actorOf,
    nowISO: nowISO,
    cleanText: cleanText,
    notify: notify,
    notifyAdmins: notifyAdmins,
    addAudit: addAudit,
    availableCopies: availableCopies,
    committedCopies: committedCopies,
    holdsCopy: holdsCopy,
    bookState: bookState,
    activeWarnings: activeWarnings,
    completedOnTime: completedOnTime,
    openLoans: openLoans,
    hasOutstandingIssue: hasOutstandingIssue,
    lateReturnsLast90Days: lateReturnsLast90Days,
    limitInfo: limitInfo,
    identificationFor: identificationFor,
    issueWarningInternal: issueWarningInternal,
    suspendInternal: suspendInternal,
    reactivateInternal: reactivateInternal,
    resolutionLabel: resolutionLabel,
    maybeAutoReactivate: maybeAutoReactivate,
    OPEN_STATUSES: OPEN_STATUSES,
    RESERVED_STATUSES: RESERVED_STATUSES,
    OUT_STATUSES: OUT_STATUSES,
    CLOSED_STATUSES: CLOSED_STATUSES,
    SYSTEM: SYSTEM,
    ID_TYPES: ID_TYPES,
    MAX_LOGIN_ATTEMPTS: MAX_LOGIN_ATTEMPTS,
    LOCK_MINUTES: LOCK_MINUTES,
    REMINDER_EVERY_DAYS: REMINDER_EVERY_DAYS,
    SUSPENSION_CAUSES: SUSPENSION_CAUSES
  } });
  S.STATUS = {
    pendiente: 'Pendiente de autorización',
    aprobado: 'Aprobado',
    listo: 'Listo para recoger',
    entregado: 'Entregado',
    devuelto: 'Devuelto',
    vencido: 'Vencido',
    rechazado: 'Rechazado',
    cancelado: 'Cancelado',
    extraviado: 'No devuelto'
  };
  S.SUSPENSION_CAUSES = SUSPENSION_CAUSES;
  S.OPEN_STATUSES = OPEN_STATUSES;
  Object.assign(S, {
    availableCopies: availableCopies,
    committedCopies: committedCopies,
    bookState: bookState,
    activeWarnings: activeWarnings,
    limitInfo: limitInfo,
    hasOutstandingIssue: hasOutstandingIssue
  });
})(window);
