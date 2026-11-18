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
  function login(email, password) {
    const database = db();
    const normalized = H.normalizeEmail(email);
    const user = database.users.find(function (u) { return H.normalizeEmail(u.email) === normalized; });
    if (!user) throw H.AppError('El correo o la contraseña no son correctos.', 'LOGIN_FAILED');

    const nowMs = H.now().getTime();
    const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil).getTime() : 0;
    if (lockedUntil > nowMs) {
      const minutes = Math.max(1, Math.ceil((lockedUntil - nowMs) / 60000));
      throw H.AppError('Demasiados intentos fallidos. Vuelve a intentarlo en ' + minutes + ' ' +
        H.plural(minutes, 'minuto', 'minutos') + '.', 'LOGIN_LOCKED');
    }

    const check = H.verifyPassword(user, password);
    if (!check.ok) {
      let locked = false;
      B.store.transaction(function (draft) {
        const target = findUser(draft, user.id);
        target.failedLogins = (Number(target.failedLogins) || 0) + 1;
        if (target.failedLogins >= MAX_LOGIN_ATTEMPTS) {
          target.failedLogins = 0;
          target.lockedUntil = new Date(nowMs + LOCK_MINUTES * 60000).toISOString();
          locked = true;
          addAudit(draft, SYSTEM, 'acceso bloqueado temporalmente', 'user', target.id,
            MAX_LOGIN_ATTEMPTS + ' intentos fallidos de inicio de sesión para ' + target.email + '.');
        }
      }, { bestEffort: true });
      throw H.AppError(locked
        ? 'Demasiados intentos fallidos. El acceso a esta cuenta se bloqueó durante ' + LOCK_MINUTES + ' minutos.'
        : 'El correo o la contraseña no son correctos.', locked ? 'LOGIN_LOCKED' : 'LOGIN_FAILED');
    }

    B.store.transaction(function (draft) {
      const target = findUser(draft, user.id);
      target.lastLoginAt = nowISO();
      target.failedLogins = 0;
      target.lockedUntil = null;
      // Las cuentas creadas con el hash anterior se actualizan al entrar.
      if (check.legacy) Object.assign(target, H.passwordRecord(String(password)));
    }, { bestEffort: true });
    return user.id;
  }

  function assertNewPassword(password) {
    const problem = H.passwordProblem(password);
    H.assert(!problem, problem, 'PASSWORD_WEAK');
    H.assert(String(password).length <= 128, 'La contraseña es demasiado larga.', 'PASSWORD_LENGTH');
  }

  function changePassword(userId, currentPassword, newPassword) {
    assertActor(userId);
    const database = db();
    const user = requireUser(database, userId);
    H.assert(H.verifyPassword(user, currentPassword).ok, 'La contraseña actual no es correcta.', 'PASSWORD_WRONG');
    assertNewPassword(newPassword);
    H.assert(String(newPassword) !== String(currentPassword), 'La contraseña nueva debe ser distinta de la actual.', 'PASSWORD_SAME');
    const record = H.passwordRecord(String(newPassword));
    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      Object.assign(target, record, { mustChangePassword: false, passwordChangedAt: nowISO() });
      notify(draft, userId, {
        kind: 'cuenta', title: 'Contraseña actualizada',
        message: 'La contraseña de tu cuenta se cambió. Si no fuiste tú, acude a la biblioteca.'
      });
      addAudit(draft, { id: userId, name: target.name }, 'contraseña actualizada', 'user', userId, 'El usuario cambió su contraseña.');
    });
  }

  // Sin servidor de correo no existe «olvidé mi contraseña»: la biblioteca
  // asigna una contraseña temporal después de identificar a la persona.
  function resetPassword(actorId, userId, newPassword) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const user = requireUser(database, userId);
    H.assert(user.id !== actor.id, 'Cambia tu propia contraseña desde Mi perfil.', 'FORBIDDEN');
    assertNewPassword(newPassword);
    const record = H.passwordRecord(String(newPassword));
    B.store.transaction(function (draft) {
      const target = requireUser(draft, userId);
      Object.assign(target, record, {
        mustChangePassword: true, passwordChangedAt: nowISO(), failedLogins: 0, lockedUntil: null
      });
      notify(draft, userId, {
        kind: 'cuenta', title: 'Contraseña restablecida',
        message: 'La biblioteca te asignó una contraseña temporal. Cámbiala desde Mi perfil.'
      });
      addAudit(draft, actor, 'contraseña restablecida', 'user', userId, 'Contraseña temporal asignada a ' + target.name + '.');
    });
  }

  function validateStaffPayload(database, payload) {
    const name = cleanText(payload && payload.name, 90);
    const email = H.normalizeEmail(payload && payload.email);
    const password = String(payload && payload.password || '');
    H.assert(name.length >= 3, 'Escribe el nombre completo.', 'NAME_REQUIRED');
    H.assert(H.isValidEmail(email) && email.length <= 120, 'El correo electrónico no tiene un formato válido.', 'EMAIL_INVALID');
    assertNewPassword(password);
    H.assert(!database.users.some(function (u) { return H.normalizeEmail(u.email) === email; }),
      'Ese correo electrónico ya está registrado.', 'EMAIL_DUPLICATED');
    return { name: name, email: email, password: password };
  }

  function staffUser(data) {
    const timestamp = nowISO();
    return Object.assign({
      id: H.uid('usr'), name: data.name, email: data.email,
      role: 'admin', type: 'institucional', status: 'activo',
      matricula: null, institution: '', career: 'Personal de biblioteca', phone: '',
      idType: '', idNumber: '', address: '', photo: null,
      warnings: [], sanctions: [], suspension: null, rejectionReason: '',
      emailVerified: true, createdAt: timestamp, lastLoginAt: null,
      failedLogins: 0, lockedUntil: null
    }, H.passwordRecord(data.password));
  }

  function needsSetup() {
    return !db().users.some(function (u) { return u.role === 'admin'; });
  }

  // Solo disponible mientras no exista ninguna cuenta administradora.
  function createFirstAdmin(payload) {
    const database = db();
    H.assert(needsSetup(), 'El sistema ya tiene una cuenta administradora.', 'FORBIDDEN');
    const data = validateStaffPayload(database, payload);
    const user = staffUser(data);
    B.store.transaction(function (draft) {
      H.assert(!draft.users.some(function (u) { return u.role === 'admin'; }), 'El sistema ya tiene una cuenta administradora.', 'FORBIDDEN');
      user.lastLoginAt = nowISO();
      draft.users.push(user);
      addAudit(draft, { id: user.id, name: user.name }, 'configuración inicial', 'user', user.id, 'Se creó la primera cuenta administradora.');
    });
    return user.id;
  }

  function createAdmin(actorId, payload) {
    const database = db();
    const actor = requireAdmin(database, actorId);
    const data = validateStaffPayload(database, payload);
    const user = staffUser(data);
    user.mustChangePassword = true;
    B.store.transaction(function (draft) {
      draft.users.push(user);
      addAudit(draft, actor, 'cuenta administradora creada', 'user', user.id, user.name + ' (' + user.email + ').');
    });
    return user.id;
  }

  function registerUser(payload) {
    H.assert(payload && typeof payload === 'object', 'No se recibieron los datos del registro.', 'INVALID_INPUT');
    const database = db();
    const type = payload.type;
    const types = B.data.USER_TYPES;
    H.assert(types[type], 'Selecciona un tipo de usuario válido.', 'INVALID_TYPE');

    const name = cleanText(payload.name, 91);
    const email = H.normalizeEmail(payload.email);
    const password = String(payload.password || '');
    const matricula = cleanText(payload.matricula, 20).toUpperCase();
    const institution = cleanText(payload.institution, 120);
    const career = cleanText(payload.career, 120);
    const phone = cleanText(payload.phone, 20);
    const idType = cleanText(payload.idType, 30);
    const idNumber = cleanText(payload.idNumber, 30).toUpperCase();
    const address = cleanText(payload.address, 160);

    H.assert(name.length >= 3, 'Escribe tu nombre completo.', 'NAME_REQUIRED');
    H.assert(name.length <= 90, 'El nombre es demasiado largo.', 'NAME_LENGTH');
    H.assert(H.isValidEmail(email) && email.length <= 120, 'El correo electrónico no tiene un formato válido.', 'EMAIL_INVALID');
    assertNewPassword(password);

    let status = 'activo';
    let notificationTitle = '';
    let notificationMessage = '';

    if (type === 'institucional') {
      H.assert(H.isValidMatricula(matricula), 'La matrícula no tiene un formato válido (por ejemplo, 2115164-4).', 'MATRICULA_INVALID');
      H.assert(career.length >= 3, 'Indica el programa educativo al que perteneces.', 'CAREER_REQUIRED');
      status = 'pendiente';
      notificationTitle = 'Cuenta pendiente de validación';
      notificationMessage = 'Recibimos tu registro como alumno de la institución. La biblioteca verificará tu matrícula y te avisará cuando la cuenta esté activa.';
    } else if (type === 'externa') {
      H.assert(H.isValidMatricula(matricula), 'La matrícula no tiene un formato válido.', 'MATRICULA_INVALID');
      H.assert(institution.length >= 3, 'Indica el nombre de tu institución.', 'INSTITUTION_REQUIRED');
      status = 'pendiente';
      notificationTitle = 'Cuenta pendiente de validación';
      notificationMessage = 'Recibimos tu registro como alumno externo. La biblioteca verificará tus datos. Al recoger cada libro deberás presentar tu credencial escolar vigente.';
    } else {
      H.assert(ID_TYPES.indexOf(idType) >= 0, 'Selecciona el tipo de identificación que presentarás.', 'ID_TYPE_REQUIRED');
      H.assert(idNumber.length >= 6, 'Escribe el número de tu identificación.', 'ID_NUMBER_REQUIRED');
      notificationTitle = 'Registro completado';
      notificationMessage = 'Tu cuenta de visitante está activa. Para recoger un libro deberás presentar ' + databaseTextId(database) + '.';
      if (phone) H.assert(H.isValidPhone(phone), 'El teléfono no tiene un formato válido.', 'PHONE_INVALID');
    }

    if (phone && type !== 'visitante') {
      H.assert(H.isValidPhone(phone), 'El teléfono no tiene un formato válido.', 'PHONE_INVALID');
    }

    const duplicateEmail = database.users.find(function (u) { return H.normalizeEmail(u.email) === email; });
    H.assert(!duplicateEmail, 'Ese correo electrónico ya está registrado.', 'EMAIL_DUPLICATED');

    if (matricula) {
      const duplicateMatricula = database.users.find(function (u) {
        return u.matricula && u.matricula.toUpperCase() === matricula;
      });
      H.assert(!duplicateMatricula, 'Esa matrícula ya está registrada en otra cuenta.', 'MATRICULA_DUPLICATED');
    }

    if (type === 'visitante') {
      const duplicateId = database.users.find(function (u) {
        return u.idNumber && u.idNumber.toUpperCase() === idNumber;
      });
      H.assert(!duplicateId, 'Ese número de identificación ya está registrado.', 'ID_DUPLICATED');
    }

    const userId = H.uid('usr');
    const credentials = H.passwordRecord(password);
    const timestamp = nowISO();

    B.store.transaction(function (draft) {
      const user = Object.assign({
        id: userId,
        name: name,
        email: email,
        role: 'user',
        type: type,
        status: status,
        matricula: type === 'visitante' ? null : matricula,
        institution: type === 'externa' ? institution : '',
        career: type === 'visitante' ? '' : career,
        phone: phone,
        idType: type === 'visitante' ? idType : '',
        idNumber: type === 'visitante' ? idNumber : '',
        address: address,
        photo: null,
        warnings: [],
        sanctions: [],
        suspension: null,
        rejectionReason: '',
        emailVerified: true,
        createdAt: timestamp,
        lastLoginAt: timestamp,
        failedLogins: 0,
        lockedUntil: null
      }, credentials);
      draft.users.push(user);

      notify(draft, userId, {
        kind: 'cuenta',
        title: notificationTitle,
        message: notificationMessage
      });
      addAudit(draft, { id: userId, name: name }, 'registro de usuario', 'user', userId,
        B.data.USER_TYPES[type].label + '. Estado inicial: ' + status + '.');

      if (status === 'pendiente') {
        notifyAdmins(draft, {
          kind: 'solicitud',
          title: 'Nuevo registro por validar',
          message: name + ' (' + B.data.USER_TYPES[type].label + ') creó una cuenta. Revisa su matrícula en Gestión de usuarios.'
        });
      }
    });

    return userId;
  }

  function databaseTextId(database) {
    return (database.settings.visitanteIdNote || 'una identificación oficial vigente');
  }

  Object.assign(S, {
    login: login,
    needsSetup: needsSetup,
    createFirstAdmin: createFirstAdmin,
    createAdmin: createAdmin,
    changePassword: changePassword,
    resetPassword: resetPassword,
    registerUser: registerUser
  });
})(window);
