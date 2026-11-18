'use strict';

const MAX_TEXT = 2000;
const MAX_IMAGE = 600000;
const MAX_DEPTH = 4;

function same(value) { return value; }

/* Lista cerrada de operaciones disponibles. El actor nunca viene del cliente:
   siempre es el dueño de la sesión. `arity` son los argumentos tras el actor. */
const COMMANDS = new Map(Object.entries({
  requestLoan: { arity: 1, result: same },
  cancelLoan: { arity: 2 },
  updateProfile: { arity: 1 },
  setProfilePhoto: { arity: 2, imageArg: 0 },
  removeProfilePhoto: { arity: 0 },
  changePassword: { arity: 2, revokeOtherSessions: true },
  markNotificationRead: { arity: 1 },
  markAllNotificationsRead: { arity: 0 },

  approveLoan: { arity: 1, admin: true },
  rejectLoan: { arity: 2, admin: true },
  deliverLoan: { arity: 2, admin: true },
  returnLoan: { arity: 2, admin: true, result: same },
  markLoanLost: { arity: 2, admin: true },
  createBook: { arity: 1, admin: true, result: same },
  updateBook: { arity: 2, admin: true },
  setBookActive: { arity: 2, admin: true },
  updateSettings: { arity: 1, admin: true },
  createAdmin: { arity: 1, admin: true, result: same },
  resetPassword: { arity: 2, admin: true, revokeTargetSessions: true },
  adminUpdateUser: { arity: 2, admin: true },
  issueWarning: { arity: 2, admin: true },
  suspendUser: { arity: 2, admin: true },
  reactivateUser: { arity: 2, admin: true },
  approveMatricula: { arity: 1, admin: true },
  rejectMatricula: { arity: 2, admin: true }
}));

function checkValue(H, value, key, depth) {
  H.assert(depth <= MAX_DEPTH, 'Los datos enviados no son válidos.', 'INVALID_INPUT');
  if (typeof value === 'string') {
    H.assert(value.length <= (key === 'cover' || key === 'image' ? MAX_IMAGE : MAX_TEXT), 'Un texto es demasiado largo.', 'TEXT_LENGTH');
  } else if (Array.isArray(value)) {
    H.assert(value.length <= 20, 'Los datos enviados no son válidos.', 'INVALID_INPUT');
    value.forEach(function (item) { checkValue(H, item, '', depth + 1); });
  } else if (value && typeof value === 'object') {
    Object.keys(value).forEach(function (name) { checkValue(H, value[name], name, depth + 1); });
  }
}

function checkArgs(H, command, args) {
  H.assert(Array.isArray(args) && args.length <= command.arity, 'Los datos enviados no son válidos.', 'INVALID_INPUT');
  args.forEach(function (arg, index) {
    checkValue(H, arg, index === command.imageArg ? 'image' : '', 0);
  });
}

function execute(api, name, command, actorId, rawArgs) {
  const { S, H, C } = api;
  const actor = C.findUser(S._shared.db(), actorId);
  H.assert(actor, 'Tu sesión ya no es válida.', 'AUTH_REQUIRED');
  H.assert(!actor.mustChangePassword || name === 'changePassword',
    'Debes cambiar tu contraseña temporal antes de continuar.', 'PASSWORD_CHANGE_REQUIRED');
  H.assert(!command.admin || actor.role === 'admin', 'Esta acción requiere permisos de administrador.', 'FORBIDDEN');
  const args = rawArgs === undefined ? [] : rawArgs;
  checkArgs(H, command, args);
  if (name === 'setProfilePhoto') {
    const size = args[1] && typeof args[1] === 'object' ? args[1] : {};
    args[1] = { width: Number(size.width) || null, height: Number(size.height) || null };
  }
  const result = S[name].apply(S, [actorId].concat(args));
  return command.result ? command.result(result) : null;
}

module.exports = { COMMANDS: COMMANDS, execute: execute };
