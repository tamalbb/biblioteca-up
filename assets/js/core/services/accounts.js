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
  function updateProfile(userId, payload) {
    assertActor(userId);
    const database = db();
    const user = requireUser(database, userId);

    const patch = payload || {};
    const name = cleanText(patch.name == null ? user.name : patch.name, 91);
    const email = H.normalizeEmail(patch.email == null ? user.email : patch.email);
    const phone = cleanText(patch.phone == null ? user.phone : patch.phone, 20);
    const career = cleanText(patch.career == null ? user.career : patch.career, 120);
    const institution = cleanText(patch.institution == null ? user.institution : patch.institution, 120);
    const address = cleanText(patch.address == null ? user.address : patch.address, 160);
    const idType = cleanText(patch.idType == null ? user.idType : patch.idType, 30);
    const idNumber = cleanText(patch.idNumber == null ? user.idNumber : patch.idNumber, 30).toUpperCase();
    const isStaff = user.role === 'admin';

    H.assert(name.length >= 3, 'Escribe tu nombre completo.', 'NAME_REQUIRED');
    H.assert(name.length <= 90, 'El nombre es demasiado largo.', 'NAME_LENGTH');
    H.assert(H.isValidEmail(email) && email.length <= 120, 'El correo electrónico no tiene un formato válido.', 'EMAIL_INVALID');
    if (phone) H.assert(H.isValidPhone(phone), 'El teléfono no tiene un formato válido.', 'PHONE_INVALID');
    if (user.type === 'institucional' && !isStaff) H.assert(career.length >= 3, 'Indica tu programa educativo.', 'CAREER_REQUIRED');
    if (user.type === 'externa') {
      H.assert(career.length >= 3, 'Indica tu programa educativo.', 'CAREER_REQUIRED');
      H.assert(institution.length >= 3, 'Indica el nombre de tu institución.', 'INSTITUTION_REQUIRED');
    }
    if (user.type === 'visitante') {
      H.assert(ID_TYPES.indexOf(idType) >= 0, 'Selecciona un tipo de identificación válido.', 'ID_TYPE_REQUIRED');
      H.assert(idNumber.length >= 6, 'Escribe el número de tu identificación.', 'ID_NUMBER_REQUIRED');
    }

    const duplicateEmail = database.users.find(function (u) {
      return u.id !== userId && H.normalizeEmail(u.email) === email;
    });
    H.assert(!duplicateEmail, 'Ese correo electrónico ya está en uso.', 'EMAIL_DUPLICATED');

    if (user.type === 'visitante') {
      const duplicateId = database.users.find(function (u) {
        return u.id !== userId && u.idNumber && u.idNumber.toUpperCase() === idNumber;
      });
      H.assert(!duplicateId, 'Ese número de identificación ya está registrado.', 'ID_DUPLICATED');
    }

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      target.name = name;
      // Un correo nuevo debe confirmarse otra vez.
      if (target.email !== email && target.role !== 'admin') target.emailVerified = false;
      target.email = email;
      target.phone = phone;
      target.address = address;
      if (target.type !== 'visitante') target.career = career;
      if (target.type === 'externa') target.institution = institution;
      if (target.type === 'visitante') {
        target.idType = idType;
        target.idNumber = idNumber;
      }
      addAudit(draft, { id: userId, name: name }, 'perfil actualizado', 'user', userId, 'El usuario actualizó sus datos personales.');
    });
  }

  function setProfilePhoto(userId, dataUrl, dimensions) {
    assertActor(userId);
    const database = db();
    const user = requireUser(database, userId);
    H.assert(typeof dataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(dataUrl), 'La fotografía no tiene un formato válido.', 'PHOTO_INVALID');
    H.assert(H.dataUrlSizeKB(dataUrl) <= 400, 'La fotografía es demasiado grande. Intenta con otra imagen.', 'PHOTO_SIZE');
    const previousKey = user.photoKey || '';
    const previousPendingKey = user.photoPendingKey || '';
    const imageKey = B.images && B.images.available() ? H.uid('img') : '';

    B.store.transaction(function (draft) {
      const user = requireUser(draft, userId);
      user.photo = dataUrl;
      user.photoKey = '';
      user.photoPendingKey = imageKey;
      user.photoInStore = false;
      user.photoUpdatedAt = nowISO();
      user.photoSize = dimensions || null;
      addAudit(draft, { id: userId, name: user.name }, 'fotografía actualizada', 'user', userId, 'Se actualizó la fotografía de perfil.');
    });

    if (imageKey) {
      B.images.save('user', userId, imageKey, dataUrl, previousKey, previousPendingKey);
    }
  }

  function removeProfilePhoto(userId) {
    assertActor(userId);
    const database = db();
    const user = requireUser(database, userId);
    if (!user.photo && !user.photoKey) return;
    const previousKey = user.photoKey || '';
    const previousPendingKey = user.photoPendingKey || '';
    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      target.photo = null;
      target.photoKey = '';
      target.photoPendingKey = '';
      target.photoInStore = false;
      target.photoUpdatedAt = nowISO();
      addAudit(draft, { id: userId, name: target.name }, 'fotografía eliminada', 'user', userId, 'Se quitó la fotografía de perfil.');
    });
    if (B.images && B.images.available()) {
      if (previousKey) B.images.remove(previousKey);
      if (previousPendingKey) B.images.remove(previousPendingKey);
    }
  }

  // Corrección de datos que el usuario no puede modificar por su cuenta
  // (nombre oficial, matrícula, programa e institución).
  function adminUpdateUser(actorId, userId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.role !== 'admin', 'Las cuentas administrativas se editan desde su propio perfil.', 'FORBIDDEN');
    const p = payload || {};
    const name = cleanText(p.name == null ? user.name : p.name, 91);
    const matricula = cleanText(p.matricula == null ? (user.matricula || '') : p.matricula, 20).toUpperCase();
    const career = cleanText(p.career == null ? user.career : p.career, 120);
    const institution = cleanText(p.institution == null ? user.institution : p.institution, 120);

    H.assert(name.length >= 3 && name.length <= 90, 'Escribe el nombre completo.', 'NAME_REQUIRED');
    if (user.type !== 'visitante') {
      H.assert(H.isValidMatricula(matricula), 'La matrícula no tiene un formato válido.', 'MATRICULA_INVALID');
      H.assert(career.length >= 3, 'Indica el programa educativo.', 'CAREER_REQUIRED');
      H.assert(!database.users.some(function (u) {
        return u.id !== userId && u.matricula && u.matricula.toUpperCase() === matricula;
      }), 'Esa matrícula ya está registrada en otra cuenta.', 'MATRICULA_DUPLICATED');
    }
    if (user.type === 'externa') H.assert(institution.length >= 3, 'Indica el nombre de la institución.', 'INSTITUTION_REQUIRED');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      const changes = [];
      if (target.name !== name) changes.push('nombre');
      target.name = name;
      if (target.type !== 'visitante') {
        if ((target.matricula || '') !== matricula) changes.push('matrícula ' + (target.matricula || '—') + ' → ' + matricula);
        if (target.career !== career) changes.push('programa educativo');
        target.matricula = matricula;
        target.career = career;
      }
      if (target.type === 'externa') {
        if (target.institution !== institution) changes.push('institución');
        target.institution = institution;
      }
      if (!changes.length) return;
      notify(draft, userId, {
        kind: 'cuenta', title: 'Datos actualizados por la biblioteca',
        message: 'La biblioteca corrigió los datos de tu cuenta: ' + changes.join(', ') + '.'
      });
      addAudit(draft, actor, 'datos de usuario corregidos', 'user', userId, name + ': ' + changes.join(', ') + '.');
    });
  }

  function issueWarning(actorId, userId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.role !== 'admin', 'No se pueden registrar advertencias a una cuenta administrativa.', 'FORBIDDEN');
    const reason = String(payload && payload.reason || '').trim();
    const message = String(payload && payload.message || '').trim();
    H.assert(reason.length >= 5, 'Indica el motivo de la advertencia.', 'REASON_REQUIRED');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      issueWarningInternal(draft, target, {
        reason: reason,
        message: message,
        by: actor.name,
        actorId: actor.id,
        loanId: payload && payload.loanId
      });
    });
  }

  function suspendUser(actorId, userId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.role !== 'admin', 'No se puede suspender una cuenta administrativa.', 'FORBIDDEN');
    H.assert(user.status !== 'suspendido', 'La cuenta ya está suspendida.', 'ALREADY_SUSPENDED');
    const cause = String(payload && payload.cause || 'otras');
    H.assert(SUSPENSION_CAUSES[cause], 'Selecciona un motivo de suspensión válido.', 'CAUSE_INVALID');
    const note = String(payload && payload.note || '').trim();
    if (cause === 'otras') H.assert(note.length >= 5, 'Explica el motivo de la suspensión.', 'REASON_REQUIRED');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      suspendInternal(draft, target, {
        cause: cause,
        reason: SUSPENSION_CAUSES[cause],
        note: note,
        by: actor.name,
        actorId: actor.id
      });
    });
  }

  function reactivateUser(actorId, userId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.status === 'suspendido', 'La cuenta no está suspendida.', 'NOT_SUSPENDED');
    const resolution = String(payload && payload.resolution || 'decision');
    H.assert(['devolucion', 'multa_pagada', 'decision'].indexOf(resolution) >= 0, 'Selecciona una forma de resolución válida.', 'RESOLUTION_INVALID');
    const note = String(payload && payload.note || '').trim();

    const suspension = user.suspension || {};
    if (suspension.cause === 'libro' && resolution !== 'multa_pagada') {
      H.assert(!hasOutstandingIssue(database, user.id),
        'El usuario aún tiene un ejemplar sin devolver. Registra la devolución o autoriza la reactivación por pago de multa.', 'OUTSTANDING_BOOK');
    }
    if (resolution === 'decision') H.assert(note.length >= 5, 'Explica el motivo de la reactivación.', 'NOTE_REQUIRED');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      reactivateInternal(draft, target, {
        resolution: resolution,
        note: note || 'Reactivación autorizada por la biblioteca.',
        actor: actor,
        actorName: actor.name
      });
    });
  }

  function approveMatricula(actorId, userId) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.role !== 'admin', 'Esta acción no aplica a cuentas administrativas.', 'FORBIDDEN');
    H.assert(user.status === 'pendiente' || user.status === 'rechazado', 'La cuenta no está pendiente de validación.', 'NOT_PENDING');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      target.status = 'activo';
      target.rejectionReason = '';
      target.validatedAt = nowISO();
      target.validatedBy = actor.id;
      notify(draft, userId, {
        kind: 'cuenta',
        title: 'Cuenta validada',
        message: 'Tu matrícula fue verificada y tu cuenta está activa. Ya puedes solicitar préstamos. Al recoger un libro presenta ' + identificationFor(target) + '.'
      });
      addAudit(draft, actor, 'matrícula autorizada', 'user', userId, 'Cuenta de ' + target.name + ' activada.');
    });
  }

  function rejectMatricula(actorId, userId, reason) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.role !== 'admin', 'Esta acción no aplica a cuentas administrativas.', 'FORBIDDEN');
    H.assert(user.status === 'pendiente', 'La cuenta no está pendiente de validación.', 'NOT_PENDING');
    const cleanReason = String(reason || '').trim();
    H.assert(cleanReason.length >= 5, 'Escribe el motivo del rechazo.', 'REASON_REQUIRED');

    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      target.status = 'rechazado';
      target.rejectionReason = cleanReason;
      notify(draft, userId, {
        kind: 'cuenta',
        title: 'Registro rechazado',
        message: 'No pudimos validar tu registro. Motivo: ' + cleanReason + '. Acude a la biblioteca para revisar tu caso.'
      });
      addAudit(draft, actor, 'matrícula rechazada', 'user', userId, target.name + '. Motivo: ' + cleanReason);
    });
  }

  Object.assign(S, {
    updateProfile: updateProfile,
    adminUpdateUser: adminUpdateUser,
    setProfilePhoto: setProfilePhoto,
    removeProfilePhoto: removeProfilePhoto,
    approveMatricula: approveMatricula,
    rejectMatricula: rejectMatricula,
    issueWarning: issueWarning,
    suspendUser: suspendUser,
    reactivateUser: reactivateUser
  });
})(window);
