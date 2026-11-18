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
  function validateLoanDates(pickupDate, dueDate, settings) {
    const today = H.todayISO();
    H.assert(H.isValidISODate(pickupDate), 'Selecciona una fecha válida para recoger el libro.', 'PICKUP_INVALID');
    H.assert(H.isValidISODate(dueDate), 'Selecciona una fecha válida de devolución.', 'DUE_INVALID');
    H.assert(pickupDate >= today, 'La fecha de recogida no puede ser anterior a hoy.', 'PICKUP_PAST');

    const pickupWindow = Number(settings.pickupWindowDays) || 7;
    const maxPickup = H.addDays(today, pickupWindow);
    H.assert(pickupDate <= maxPickup, 'Puedes elegir una fecha de recogida dentro de los próximos ' + pickupWindow + ' días.', 'PICKUP_RANGE');

    H.assert(dueDate > pickupDate, 'La fecha de devolución debe ser posterior a la fecha de recogida.', 'DUE_ORDER');
    const loanDays = Number(settings.loanDays) || 30;
    const span = H.daysBetween(pickupDate, dueDate);
    H.assert(span <= loanDays, 'El plazo máximo de préstamo es de ' + loanDays + ' días.', 'DUE_RANGE');
  }

  function canRequestInfo(database, user, bookId) {
    if (!user) return { ok: false, message: 'Inicia sesión para solicitar un libro.' };
    if (user.role === 'admin') return { ok: false, message: 'Las cuentas administrativas no solicitan préstamos.' };
    if (user.status === 'suspendido') {
      const suspension = user.suspension || {};
      return { ok: false, message: 'Tu cuenta está suspendida. Motivo: ' + (suspension.reason || 'no definido') + '.' };
    }
    if (user.status === 'pendiente') return { ok: false, message: 'Tu cuenta está pendiente de validación por la biblioteca.' };
    if (user.status === 'rechazado') return { ok: false, message: 'Tu registro fue rechazado. Acude a la biblioteca para revisar tu caso.' };
    if (user.status !== 'activo') return { ok: false, message: 'Tu cuenta no está habilitada para solicitar préstamos.' };
    if (user.emailVerified === false) return { ok: false, message: 'Confirma tu correo electrónico para solicitar préstamos.' };

    if (hasOutstandingIssue(database, user.id)) {
      return { ok: false, message: 'Tienes un préstamo vencido o un ejemplar sin devolver. Regulariza tu situación para solicitar otro libro.' };
    }

    const book = findBook(database, bookId);
    if (!book || !book.active) return { ok: false, message: 'Este libro no está disponible en el catálogo.' };
    if (availableCopies(database, bookId) <= 0) return { ok: false, message: 'No hay ejemplares disponibles de este título en este momento.' };

    const duplicate = database.loans.find(function (l) {
      return l.userId === user.id && l.bookId === bookId && OPEN_STATUSES.indexOf(l.status) >= 0;
    });
    if (duplicate) return { ok: false, message: 'Ya tienes una solicitud o un préstamo de este libro.' };

    const info = limitInfo(database, user);
    if (info.used >= info.limit) {
      return {
        ok: false,
        message: 'Alcanzaste tu límite de ' + info.limit + ' ' + H.plural(info.limit, 'libro', 'libros') +
          ' al mismo tiempo. Devuelve un libro para liberar un lugar.'
      };
    }
    return { ok: true, message: '' };
  }

  function requestLoan(userId, payload) {
    assertActor(userId);
    const database = db();
    const user = requireUser(database, userId);
    const bookId = String(payload && payload.bookId || '');
    const pickupDate = String(payload && payload.pickupDate || '');
    const dueDate = String(payload && payload.dueDate || '');
    const requestKey = String(payload && payload.requestKey || '');

    const duplicateKey = requestKey && database.loans.find(function (l) {
      return l.requestKey === requestKey && l.userId === userId;
    });
    if (duplicateKey) return duplicateKey;

    validateLoanDates(pickupDate, dueDate, database.settings);
    const eligibility = canRequestInfo(database, user, bookId);
    H.assert(eligibility.ok, eligibility.message, 'LOAN_NOT_ALLOWED');

    const loanId = H.uid('loan');
    B.store.transaction(function (draft) {
      const freshUser = requireUser(draft, userId);
      const freshEligibility = canRequestInfo(draft, freshUser, bookId);
      H.assert(freshEligibility.ok, freshEligibility.message, 'LOAN_NOT_ALLOWED');
      validateLoanDates(pickupDate, dueDate, draft.settings);

      const book = findBook(draft, bookId);
      H.assert(book && book.active, 'El libro ya no está disponible.', 'BOOK_UNAVAILABLE');
      H.assert(availableCopies(draft, bookId) > 0, 'Otro usuario acaba de reservar el último ejemplar.', 'BOOK_UNAVAILABLE');

      const code = H.codeNumber('SOL', draft.counters.loan || 0);
      draft.counters.loan = (draft.counters.loan || 0) + 1;
      const loan = {
        id: loanId,
        code: code,
        requestKey: requestKey || null,
        bookId: bookId,
        userId: userId,
        status: 'pendiente',
        requestedAt: nowISO(),
        pickupDate: pickupDate,
        dueDate: dueDate,
        approvedAt: null, approvedBy: null,
        rejectedAt: null, rejectedBy: null, rejectReason: null,
        cancelledAt: null, cancelledBy: null, cancelReason: null,
        deliveredAt: null, deliveredBy: null, identityConfirmed: false,
        dueSoonNotified: false, lastReminder: null, warningIssued: false,
        warningCount: 0, lastWarningDate: null,
        returnedAt: null, returnedBy: null, wasLate: false, lateDaysAtReturn: 0
      };
      draft.loans.push(loan);

      notify(draft, userId, {
        kind: 'solicitud',
        title: 'Solicitud recibida',
        message: 'Tu solicitud de «' + book.title + '» quedó registrada. Recogerías el ' + H.formatDate(pickupDate) +
          ' y la devolución está prevista para el ' + H.formatDate(dueDate) + '. Te avisaremos cuando sea autorizada.',
        loanId: loanId
      });
      notifyAdmins(draft, {
        kind: 'solicitud',
        title: 'Nueva solicitud de préstamo',
        message: user.name + ' solicitó «' + book.title + '». Recogida: ' + H.formatDate(pickupDate) + '.',
        loanId: loanId
      });
      addAudit(draft, { id: userId, name: user.name }, 'solicitud registrada', 'loan', loanId,
        '«' + book.title + '» · recogida ' + pickupDate + ' · devolución ' + dueDate + '.');
    });

    return B.store.getDb().loans.find(function (l) { return l.id === loanId; });
  }

  function approveLoan(actorId, loanId) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const loan = findLoan(database, loanId);
    H.assert(loan, 'No se encontró la solicitud.', 'LOAN_NOT_FOUND');
    H.assert(loan.status === 'pendiente', 'Solo se pueden aprobar solicitudes pendientes.', 'LOAN_STATUS');
    H.assert(!pendingExpired(loan, H.todayISO()), 'La fecha de recogida de esta solicitud ya pasó. El usuario debe solicitar el libro de nuevo.', 'PICKUP_PAST');
    const user = requireUser(database, loan.userId);
    H.assert(user.status === 'activo', 'La cuenta del usuario no está activa; no se puede aprobar la solicitud.', 'USER_INACTIVE');
    const book = findBook(database, loan.bookId);
    H.assert(book && book.active, 'El libro ya no está disponible.', 'BOOK_UNAVAILABLE');
    H.assert(availableCopies(database, loan.bookId) > 0, 'No hay ejemplares libres para aprobar esta solicitud.', 'BOOK_UNAVAILABLE');

    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'aprobado';
      target.approvedAt = nowISO();
      target.approvedBy = actor.id;
      notify(draft, target.userId, {
        kind: 'aprobacion',
        title: 'Solicitud aprobada',
        message: 'Tu solicitud de «' + book.title + '» fue aprobada. Preséntate a recogerla el ' + H.formatDate(target.pickupDate) +
          ' con ' + identificationFor(user) + '.',
        loanId: loanId
      });
      addAudit(draft, actor, 'solicitud aprobada', 'loan', loanId,
        '«' + book.title + '» para ' + user.name + '.');
    });
  }

  function rejectLoan(actorId, loanId, reason) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const loan = findLoan(database, loanId);
    H.assert(loan, 'No se encontró la solicitud.', 'LOAN_NOT_FOUND');
    H.assert(loan.status === 'pendiente', 'Solo se pueden rechazar solicitudes pendientes.', 'LOAN_STATUS');
    const cleanReason = String(reason || '').trim();
    H.assert(cleanReason.length >= 5, 'Escribe el motivo del rechazo (mínimo 5 caracteres).', 'REASON_REQUIRED');
    const book = findBook(database, loan.bookId);
    const user = requireUser(database, loan.userId);

    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'rechazado';
      target.rejectedAt = nowISO();
      target.rejectedBy = actor.id;
      target.rejectReason = cleanReason;
      notify(draft, target.userId, {
        kind: 'rechazo',
        title: 'Solicitud rechazada',
        message: 'Tu solicitud de «' + (book ? book.title : 'libro') + '» no fue autorizada. Motivo: ' + cleanReason,
        loanId: loanId
      });
      addAudit(draft, actor, 'solicitud rechazada', 'loan', loanId,
        '«' + (book ? book.title : '') + '» para ' + user.name + '. Motivo: ' + cleanReason);
    });
  }

  function cancelLoan(actorId, loanId, reason) {
    assertActor(actorId);
    const database = db();
    const actor = requireUser(database, actorId);
    const loan = findLoan(database, loanId);
    H.assert(loan, 'No se encontró la solicitud.', 'LOAN_NOT_FOUND');
    const isOwner = loan.userId === actor.id;
    H.assert(isOwner || actor.role === 'admin', 'No puedes cancelar esta solicitud.', 'FORBIDDEN');
    H.assert(['pendiente', 'aprobado', 'listo'].indexOf(loan.status) >= 0, 'Esta solicitud ya no se puede cancelar.', 'LOAN_STATUS');
    const cleanReason = String(reason || '').trim();
    H.assert(cleanReason.length >= 5, 'Escribe el motivo de la cancelación.', 'REASON_REQUIRED');
    const book = findBook(database, loan.bookId);
    const owner = requireUser(database, loan.userId);

    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'cancelado';
      target.cancelledAt = nowISO();
      target.cancelledBy = actor.id;
      target.cancelReason = cleanReason;
      notify(draft, target.userId, {
        kind: 'cancelacion',
        title: 'Solicitud cancelada',
        message: 'La solicitud de «' + (book ? book.title : 'libro') + '» fue cancelada. Motivo: ' + cleanReason +
          '. El ejemplar vuelve a estar disponible en el catálogo.',
        loanId: loanId
      });
      if (!isOwner) {
        addAudit(draft, actor, 'solicitud cancelada', 'loan', loanId,
          'Cancelada por la biblioteca. «' + (book ? book.title : '') + '» para ' + owner.name + '. Motivo: ' + cleanReason);
      } else {
        notifyAdmins(draft, {
          kind: 'cancelacion',
          title: 'Solicitud cancelada por el usuario',
          message: owner.name + ' canceló la solicitud de «' + (book ? book.title : 'libro') + '». Motivo: ' + cleanReason,
          loanId: loanId
        });
        addAudit(draft, actor, 'solicitud cancelada por el usuario', 'loan', loanId,
          '«' + (book ? book.title : '') + '». Motivo: ' + cleanReason);
      }
    });
  }

  function deliverLoan(actorId, loanId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const loan = findLoan(database, loanId);
    const opts = payload || {};
    H.assert(loan, 'No se encontró el préstamo.', 'LOAN_NOT_FOUND');
    H.assert(['aprobado', 'listo'].indexOf(loan.status) >= 0, 'Solo se pueden entregar préstamos aprobados.', 'LOAN_STATUS');
    H.assert(opts.identityConfirmed === true, 'Confirma que verificaste la identidad y la matrícula del usuario antes de entregar.', 'IDENTITY_REQUIRED');

    const user = requireUser(database, loan.userId);
    H.assert(user.status === 'activo', 'La cuenta del usuario no está activa.', 'USER_INACTIVE');
    const book = findBook(database, loan.bookId);
    H.assert(book && book.active, 'El libro ya no está disponible.', 'BOOK_UNAVAILABLE');
    // El préstamo ya tiene un ejemplar apartado desde la aprobación; solo se
    // comprueba que el inventario siga cubriendo lo comprometido.
    H.assert(committedCopies(database, loan.bookId) <= (Number(book.copiesTotal) || 0),
      'El inventario de este título es menor que los ejemplares comprometidos. Corrige el número de ejemplares antes de entregar.', 'BOOK_UNAVAILABLE');

    const today = H.todayISO();
    const dueDate = String(opts.dueDate || loan.dueDate);
    validateLoanDates(today <= loan.pickupDate ? loan.pickupDate : today, dueDate, database.settings);

    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'entregado';
      target.deliveredAt = nowISO();
      target.deliveredBy = actor.id;
      target.deliveredByName = actor.name;
      target.identityConfirmed = true;
      target.deliveryNotes = String(opts.notes || '').trim();
      target.dueDate = dueDate;
      target.dueSoonNotified = false;
      target.warningIssued = false;
      target.warningCount = 0;
      target.lastWarningDate = null;
      target.lastReminder = null;

      notify(draft, target.userId, {
        kind: 'entrega',
        title: 'Libro entregado',
        message: 'Registramos la entrega de «' + book.title + '». La fecha límite de devolución es el ' + H.formatDate(dueDate) + '.',
        loanId: loanId
      });
      addAudit(draft, actor, 'libro entregado', 'loan', loanId,
        '«' + book.title + '» entregado a ' + user.name + '. Identidad verificada. Devolución: ' + dueDate + '.');
    });
  }

  function returnLoan(actorId, loanId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const loan = findLoan(database, loanId);
    H.assert(loan, 'No se encontró el préstamo.', 'LOAN_NOT_FOUND');
    H.assert(['entregado', 'vencido', 'extraviado'].indexOf(loan.status) >= 0, 'Este préstamo no se puede registrar como devuelto.', 'LOAN_STATUS');
    const book = findBook(database, loan.bookId);
    const user = requireUser(database, loan.userId);
    const today = H.todayISO();
    const lateDays = Math.max(0, H.daysBetween(loan.dueDate, today));
    const recovered = loan.status === 'extraviado';
    const condition = cleanText(payload && payload.condition || 'Buen estado', 60);
    const notes = cleanText(payload && payload.notes, 500);

    let autoReactivated = false;
    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'devuelto';
      target.returnedAt = nowISO();
      target.returnedBy = actor.id;
      target.returnedByName = actor.name;
      target.wasLate = lateDays > 0;
      target.lateDaysAtReturn = lateDays;
      target.returnCondition = condition;
      target.returnNotes = notes;
      target.recovered = recovered;

      // Si el ejemplar ya se había dado de baja por multa, vuelve al inventario.
      if (target.copyWrittenOff) {
        target.copyWrittenOff = false;
        const targetBook = findBook(draft, target.bookId);
        if (targetBook) {
          targetBook.copiesTotal = (Number(targetBook.copiesTotal) || 0) + 1;
          addAudit(draft, actor, 'ejemplar reincorporado', 'book', targetBook.id,
            '«' + targetBook.title + '»: se recuperó el ejemplar dado de baja (' + target.code + ').');
        }
      }

      const targetUser = requireUser(draft, target.userId);
      if (lateDays > 0 && !target.warningIssued && lateDays >= Number(draft.settings.graceDays)) {
        target.warningIssued = true;
        target.warningCount = 1;
        target.lastWarningDate = today;
        issueWarningInternal(draft, targetUser, {
          reason: 'Devolución fuera de plazo',
          message: 'El libro «' + (book ? book.title : '') + '» se devolvió con ' + lateDays + ' ' +
            H.plural(lateDays, 'día', 'días') + ' de retraso.',
          by: 'Sistema',
          loanId: loanId
        });
      }

      notify(draft, target.userId, {
        kind: 'devolucion',
        title: 'Devolución registrada',
        message: 'Registramos la devolución de «' + (book ? book.title : 'libro') + '»' +
          (lateDays > 0 ? ' con ' + lateDays + ' ' + H.plural(lateDays, 'día', 'días') + ' de retraso.' : ' a tiempo. Gracias.') +
          (notes ? ' Nota: ' + notes : ''),
        loanId: loanId
      });
      addAudit(draft, actor, 'libro devuelto', 'loan', loanId,
        '«' + (book ? book.title : '') + '» recibido de ' + user.name +
        (recovered ? ' (estaba reportado como no devuelto)' : '') + '. Estado: ' + condition +
        (lateDays > 0 ? '. Retraso: ' + lateDays + ' días.' : '. Sin retraso.'));

      autoReactivated = maybeAutoReactivate(draft, target.userId);
    });

    return { lateDays: lateDays, autoReactivated: autoReactivated };
  }

  function markLoanLost(actorId, loanId, notes) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const loan = findLoan(database, loanId);
    H.assert(loan, 'No se encontró el préstamo.', 'LOAN_NOT_FOUND');
    H.assert(['entregado', 'vencido'].indexOf(loan.status) >= 0, 'Solo se pueden reportar préstamos activos o vencidos.', 'LOAN_STATUS');
    const book = findBook(database, loan.bookId);
    const user = requireUser(database, loan.userId);
    const detail = String(notes || '').trim();

    B.store.transaction(function (draft) {
      const target = findLoan(draft, loanId);
      target.status = 'extraviado';
      target.lostAt = nowISO();
      target.lostBy = actor.id;
      target.lostNotes = detail;
      target.warningIssued = true;
      target.warningCount = Math.max(1, Number(target.warningCount) || 0);
      const targetUser = requireUser(draft, target.userId);
      const wasSuspended = targetUser.status === 'suspendido';

      issueWarningInternal(draft, targetUser, {
        reason: 'No devolver un libro',
        message: 'El ejemplar «' + (book ? book.title : '') + '» se reportó como no devuelto.',
        by: actor.name,
        actorId: actor.id,
        loanId: loanId
      });

      if (targetUser.status !== 'suspendido') {
        suspendInternal(draft, targetUser, {
          cause: 'libro',
          reason: SUSPENSION_CAUSES.libro,
          note: detail || 'El ejemplar no fue devuelto en el plazo establecido.',
          by: actor.name,
          actorId: actor.id
        });
      }

      // Si la cuenta ya estaba suspendida no se generó un aviso de suspensión
      // nuevo; se informa del reporte para que el usuario conozca el motivo.
      if (wasSuspended) {
        notify(draft, target.userId, {
          kind: 'vencido',
          title: 'Préstamo reportado como no devuelto',
          message: 'El ejemplar «' + (book ? book.title : '') + '» fue reportado como no devuelto. Para reactivar tu cuenta deberás entregarlo o cubrir la multa correspondiente, cuando la institución lo autorice.',
          loanId: loanId
        });
      }
      addAudit(draft, actor, 'préstamo reportado como extraviado', 'loan', loanId,
        '«' + (book ? book.title : '') + '» de ' + user.name + '.' + (detail ? ' Nota: ' + detail : ''));
    });
  }

  /* Revisión periódica de préstamos. Cada condición vive en una función
     para que la comprobación previa (sweepNeeded) y la ejecución (sweep)
     apliquen exactamente las mismas reglas. */

  function lateDaysOf(loan, today) {
    return Math.max(0, H.daysBetween(loan.dueDate, today));
  }

  // Una solicitud sin respuesta caduca cuando pasa su fecha de recogida.
  function pendingExpired(loan, today) {
    return loan.status === 'pendiente' && loan.pickupDate < today;
  }

  // Un ejemplar apartado se libera si no se recoge dentro del plazo de espera,
  // contado desde la fecha de recogida o desde la aprobación, lo que ocurra después.
  function holdExpired(loan, settings, today) {
    const holdDays = Number(settings.holdDays) || 0;
    if (holdDays <= 0 || RESERVED_STATUSES.indexOf(loan.status) < 0) return false;
    const approved = H.localDateOf(loan.approvedAt) || loan.pickupDate;
    const reference = approved > loan.pickupDate ? approved : loan.pickupDate;
    return H.daysBetween(reference, today) > holdDays;
  }

  // Avisos escalonados por préstamo vencido: el primero al terminar la
  // tolerancia y los siguientes cada `warningIntervalDays`, hasta el límite.
  // Nunca se emite más de un aviso por préstamo en el mismo día.
  function warningDue(loan, user, settings, today) {
    if (loan.status !== 'vencido' || !user || user.status === 'suspendido') return false;
    const count = Number(loan.warningCount) || 0;
    if (count >= Number(settings.warningLimit)) return false;
    if (lateDaysOf(loan, today) < Number(settings.graceDays)) return false;
    if (count === 0 || !loan.lastWarningDate) return true;
    return H.daysBetween(loan.lastWarningDate, today) >= (Number(settings.warningIntervalDays) || 7);
  }

  function reminderDue(loan, today) {
    if (loan.status !== 'vencido') return false;
    return !loan.lastReminder || H.daysBetween(loan.lastReminder, today) >= REMINDER_EVERY_DAYS;
  }

  function dueSoonDue(loan, settings, today) {
    if (loan.status !== 'entregado' || loan.dueSoonNotified) return false;
    const daysToDue = H.daysBetween(today, loan.dueDate);
    return daysToDue >= 0 && daysToDue <= Number(settings.dueSoonDays);
  }

  function sweepNeeded(database) {
    const today = H.todayISO();
    const settings = database.settings;
    return database.loans.some(function (loan) {
      // sweep omite estos registros; contarlos provocaría escrituras sin cambios.
      if (!findUser(database, loan.userId) || !findBook(database, loan.bookId)) return false;
      if (pendingExpired(loan, today)) return true;
      if (loan.status === 'aprobado' && loan.pickupDate <= today) return true;
      if (loan.status === 'entregado' && loan.dueDate < today) return true;
      if (holdExpired(loan, settings, today) || dueSoonDue(loan, settings, today)) return true;
      if (loan.status !== 'vencido') return false;
      return reminderDue(loan, today) || warningDue(loan, findUser(database, loan.userId), settings, today);
    });
  }

  function sweep() {
    const current = B.store.getDb();
    if (!current || !sweepNeeded(current)) return 0;
    const today = H.todayISO();
    let changes = 0;

    B.store.transaction(function (draft) {
      const settings = draft.settings;
      draft.loans.forEach(function (loan) {
        const user = findUser(draft, loan.userId);
        const book = findBook(draft, loan.bookId);
        if (!user || !book) return;

        if (pendingExpired(loan, today)) {
          const reason = 'La solicitud no se autorizó antes de la fecha de recogida (' + H.formatDate(loan.pickupDate) + ').';
          loan.status = 'cancelado';
          loan.cancelledAt = nowISO();
          loan.cancelledBy = SYSTEM.id;
          loan.cancelReason = reason;
          notify(draft, user.id, {
            kind: 'cancelacion',
            title: 'Solicitud vencida',
            message: 'Tu solicitud de «' + book.title + '» se canceló. ' + reason + ' Puedes solicitarlo de nuevo desde el catálogo.',
            loanId: loan.id
          });
          notifyAdmins(draft, {
            kind: 'cancelacion',
            title: 'Solicitud vencida sin respuesta',
            message: 'La solicitud de ' + user.name + ' para «' + book.title + '» (' + loan.code + ') caducó sin autorizarse.',
            loanId: loan.id
          });
          addAudit(draft, SYSTEM, 'solicitud vencida sin respuesta', 'loan', loan.id,
            '«' + book.title + '» para ' + user.name + '. ' + reason);
          changes++;
          return;
        }

        if (loan.status === 'aprobado' && loan.pickupDate <= today) {
          loan.status = 'listo';
          if (!holdExpired(loan, settings, today)) {
            notify(draft, user.id, {
              kind: 'listo',
              title: 'Libro listo para recoger',
              message: '«' + book.title + '» te espera en la biblioteca. Preséntate con ' + identificationFor(user) +
                '. Si no puedes acudir, cancela la solicitud desde Mis préstamos.',
              loanId: loan.id
            });
          }
          changes++;
        }

        if (holdExpired(loan, settings, today)) {
          const reason = 'El ejemplar no se recogió dentro de los ' + settings.holdDays + ' ' +
            H.plural(Number(settings.holdDays), 'día', 'días') + ' de espera.';
          loan.status = 'cancelado';
          loan.cancelledAt = nowISO();
          loan.cancelledBy = SYSTEM.id;
          loan.cancelReason = reason;
          notify(draft, user.id, {
            kind: 'cancelacion',
            title: 'Solicitud cancelada por falta de recogida',
            message: 'Tu solicitud de «' + book.title + '» se canceló. ' + reason + ' Puedes solicitarlo de nuevo desde el catálogo.',
            loanId: loan.id
          });
          notifyAdmins(draft, {
            kind: 'cancelacion',
            title: 'Ejemplar liberado',
            message: user.name + ' no recogió «' + book.title + '» (' + loan.code + '). El ejemplar volvió al catálogo.',
            loanId: loan.id
          });
          addAudit(draft, SYSTEM, 'solicitud cancelada por falta de recogida', 'loan', loan.id,
            '«' + book.title + '» para ' + user.name + '. ' + reason);
          changes++;
          return;
        }

        if (loan.status === 'entregado' && loan.dueDate < today) {
          loan.status = 'vencido';
          loan.lastReminder = today;
          const lateDays = lateDaysOf(loan, today);
          notify(draft, user.id, {
            kind: 'vencido',
            title: 'Préstamo vencido',
            message: 'El préstamo de «' + book.title + '» está vencido desde el ' + H.formatDate(loan.dueDate) +
              ' (' + lateDays + ' ' + H.plural(lateDays, 'día', 'días') + ' de retraso). Devuélvelo a la brevedad para evitar una advertencia.',
            loanId: loan.id
          });
          changes++;
        }

        if (dueSoonDue(loan, settings, today)) {
          const daysToDue = H.daysBetween(today, loan.dueDate);
          loan.dueSoonNotified = true;
          notify(draft, user.id, {
            kind: 'recordatorio',
            title: 'Devolución próxima',
            message: '«' + book.title + '» debe devolverse el ' + H.formatDate(loan.dueDate) +
              (daysToDue === 0 ? ' (hoy).' : ' (en ' + daysToDue + ' ' + H.plural(daysToDue, 'día', 'días') + ').'),
            loanId: loan.id
          });
          changes++;
        }

        if (loan.status !== 'vencido') return;
        const lateDays = lateDaysOf(loan, today);

        if (warningDue(loan, user, settings, today)) {
          const number = (Number(loan.warningCount) || 0) + 1;
          const limit = Number(settings.warningLimit);
          loan.warningCount = number;
          loan.warningIssued = true;
          loan.lastWarningDate = today;
          loan.lastReminder = today;
          issueWarningInternal(draft, user, {
            reason: 'Devolución fuera de plazo',
            message: 'Aviso ' + number + ' de ' + limit + ' por el préstamo de «' + book.title + '», que sigue sin devolverse (' +
              lateDays + ' ' + H.plural(lateDays, 'día', 'días') + ' de retraso).',
            by: 'Sistema',
            loanId: loan.id
          });
          changes++;
        } else if (reminderDue(loan, today)) {
          const remaining = Math.max(0, Number(settings.graceDays) - lateDays);
          loan.lastReminder = today;
          notify(draft, user.id, {
            kind: 'vencido',
            title: 'Recordatorio de devolución',
            message: 'Sigue pendiente «' + book.title + '». Llevas ' + lateDays + ' ' + H.plural(lateDays, 'día', 'días') +
              ' de retraso' + (remaining > 0 ? '. Tienes ' + remaining + ' ' + H.plural(remaining, 'día', 'días') + ' de tolerancia antes de la advertencia.' : '. Devuélvelo cuanto antes.'),
            loanId: loan.id
          });
          changes++;
        }
      });
    });

    return changes;
  }

  Object.assign(S, {
    canRequestInfo: canRequestInfo,
    requestLoan: requestLoan,
    approveLoan: approveLoan,
    rejectLoan: rejectLoan,
    cancelLoan: cancelLoan,
    deliverLoan: deliverLoan,
    returnLoan: returnLoan,
    markLoanLost: markLoanLost,
    sweep: sweep
  });
})(window);
