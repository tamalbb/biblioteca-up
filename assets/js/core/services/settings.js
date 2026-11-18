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
  function updateSettings(actorId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const p = payload || {};
    const loanDays = Number(p.loanDays);
    const graceDays = Number(p.graceDays);
    const warningLimit = Number(p.warningLimit);
    const warningExpiryDays = Number(p.warningExpiryDays);
    const pickupWindowDays = Number(p.pickupWindowDays);
    const dueSoonDays = Number(p.dueSoonDays);
    const maxBooksPerUser = Number(p.maxBooksPerUser);
    const warningIntervalDays = p.warningIntervalDays === undefined ? Number(database.settings.warningIntervalDays) : Number(p.warningIntervalDays);
    const holdDays = p.holdDays === undefined ? Number(database.settings.holdDays) : Number(p.holdDays);
    const institutionName = cleanText(p.institutionName == null ? database.settings.institutionName : p.institutionName, 120);
    const libraryName = cleanText(p.libraryName == null ? database.settings.libraryName : p.libraryName, 120);

    H.assert(Number.isInteger(loanDays) && loanDays >= 7 && loanDays <= 30, 'El plazo de préstamo debe estar entre 7 y 30 días.', 'SETTINGS_LOAN_DAYS');
    H.assert(Number.isInteger(graceDays) && graceDays >= 0 && graceDays <= 15, 'Los días de tolerancia deben estar entre 0 y 15.', 'SETTINGS_GRACE');
    H.assert(Number.isInteger(warningLimit) && warningLimit >= 1 && warningLimit <= 5, 'El límite de advertencias debe estar entre 1 y 5.', 'SETTINGS_WARNINGS');
    H.assert(Number.isInteger(warningExpiryDays) && warningExpiryDays >= 30 && warningExpiryDays <= 730, 'La vigencia de advertencias debe estar entre 30 y 730 días.', 'SETTINGS_EXPIRY');
    H.assert(Number.isInteger(pickupWindowDays) && pickupWindowDays >= 1 && pickupWindowDays <= 14, 'La ventana de recogida debe estar entre 1 y 14 días.', 'SETTINGS_PICKUP');
    H.assert(Number.isInteger(dueSoonDays) && dueSoonDays >= 1 && dueSoonDays <= 14, 'El aviso previo debe estar entre 1 y 14 días.', 'SETTINGS_DUESOON');
    H.assert(Number.isInteger(maxBooksPerUser) && maxBooksPerUser >= 1 && maxBooksPerUser <= 10, 'El límite máximo debe estar entre 1 y 10 libros.', 'SETTINGS_MAX');
    H.assert(Number.isInteger(warningIntervalDays) && warningIntervalDays >= 1 && warningIntervalDays <= 30, 'El intervalo entre avisos debe estar entre 1 y 30 días.', 'SETTINGS_INTERVAL');
    H.assert(Number.isInteger(holdDays) && holdDays >= 0 && holdDays <= 14, 'Los días de espera para recoger deben estar entre 0 y 14.', 'SETTINGS_HOLD');
    H.assert(institutionName.length >= 2 && libraryName.length >= 2, 'Escribe el nombre de la institución y de la biblioteca.', 'SETTINGS_NAMES');

    let steps = p.limitSteps;
    if (steps !== undefined) {
      H.assert(Array.isArray(steps) && steps.length >= 2 && steps.length <= 8, 'La tabla de límites no es válida.', 'SETTINGS_STEPS');
      H.assert(steps[0] && Number(steps[0].returns) === 0 && Number(steps[0].limit) === 1, 'El primer nivel debe iniciar en cero devoluciones y un libro.', 'SETTINGS_STEPS');
      let previousReturns = -1;
      let previousLimit = 0;
      steps.forEach(function (step) {
        H.assert(step && typeof step === 'object', 'La tabla de límites no es válida.', 'SETTINGS_STEPS');
        const returns = Number(step.returns);
        const limit = Number(step.limit);
        H.assert(Number.isInteger(returns) && returns >= 0, 'Los niveles de devoluciones deben ser enteros positivos.', 'SETTINGS_STEPS');
        H.assert(Number.isInteger(limit) && limit >= 1 && limit <= maxBooksPerUser, 'Cada nivel debe permitir entre 1 y ' + maxBooksPerUser + ' libros.', 'SETTINGS_STEPS');
        H.assert(returns > previousReturns, 'Los niveles deben ordenarse de menor a mayor.', 'SETTINGS_STEPS');
        H.assert(limit >= previousLimit, 'Los límites deben crecer conforme aumentan las devoluciones.', 'SETTINGS_STEPS');
        previousReturns = returns;
        previousLimit = limit;
      });
      steps = steps.map(function (s) { return { returns: Number(s.returns), limit: Number(s.limit) }; });
    } else {
      steps = database.settings.limitSteps;
    }

    B.store.transaction(function (draft) {
      Object.assign(draft.settings, {
        loanDays: loanDays,
        graceDays: graceDays,
        warningLimit: warningLimit,
        warningExpiryDays: warningExpiryDays,
        pickupWindowDays: pickupWindowDays,
        dueSoonDays: dueSoonDays,
        maxBooksPerUser: maxBooksPerUser,
        limitSteps: steps,
        warningIntervalDays: warningIntervalDays,
        holdDays: holdDays,
        fineEnabled: p.fineEnabled === undefined ? draft.settings.fineEnabled : !!p.fineEnabled,
        institutionName: institutionName,
        libraryName: libraryName
      });
      addAudit(draft, actor, 'configuración actualizada', 'settings', 'general',
        'Plazo: ' + loanDays + ' días · Advertencias: ' + warningLimit + ' · Límite máximo: ' + maxBooksPerUser + '.');
    });
  }

  Object.assign(S, {
    updateSettings: updateSettings
  });
})(window);
