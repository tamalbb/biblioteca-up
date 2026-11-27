'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Fastify = require('fastify');

const { migrate } = require('./db/database');
const { createCore } = require('./domain/core');
const { createEngine } = require('./domain/engine');
const { COMMANDS, execute } = require('./domain/commands');
const { publicUser, stateFor } = require('./domain/views');
const { queueEmail } = require('./domain/repository');
const { createSessions, newToken, hashToken } = require('./auth/sessions');
const { createVerification } = require('./auth/verification');
const { createImages } = require('./images');

const COOKIE = 'biblio_sid';
const MAX_PASSWORD = 128;
const PUBLIC_ROOT = path.join(__dirname, '..');

const STATUS_BY_CODE = {
  AUTH_REQUIRED: 401, LOGIN_FAILED: 401, FORBIDDEN: 403, SESSION_MISMATCH: 403, SETUP_FORBIDDEN: 403,
  PASSWORD_CHANGE_REQUIRED: 403, ORIGIN_FORBIDDEN: 403, COMMAND_NOT_FOUND: 404, LOGIN_LOCKED: 429
};

function statusFor(code) {
  const value = String(code || '');
  if (STATUS_BY_CODE[value]) return STATUS_BY_CODE[value];
  if (value.endsWith('_NOT_FOUND')) return 404;
  if (value.endsWith('_DUPLICATED') || value === 'LOAN_STATUS' || value === 'BOOK_UNAVAILABLE') return 409;
  return 422;
}

function sameSecret(a, b) {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

async function createContext(options) {
  const now = options.now || Date.now;
  const core = createCore({ now: now, scryptCost: options.config.scryptCost });
  await migrate(options.database);
  const images = options.images || createImages(options.config, options.database);
  const engine = createEngine(options.database, core, now, images);
  await engine.initialize();
  return {
    config: options.config,
    database: options.database,
    mailer: options.mailer,
    now: now,
    core: core,
    images: images,
    engine: engine,
    sessions: createSessions(options.config, now),
    verification: createVerification(options.config, now)
  };
}

async function buildApp(ctx, options) {
  const { config, database, engine, sessions, verification, core, images } = ctx;
  const { H } = core;
  const app = Fastify({
    logger: options && options.logger !== undefined ? options.logger : { level: config.logLevel },
    bodyLimit: 1024 * 1024,
    trustProxy: config.trustProxy
  });

  await app.register(require('@fastify/cookie'));
  await app.register(require('@fastify/compress'), { global: true, encodings: ['gzip'], threshold: 2048 });
  await app.register(require('@fastify/rate-limit'), {
    global: true,
    max: config.globalRateLimit,
    timeWindow: '1 minute',
    allowList: function (req) { return !req.url.startsWith('/api/'); },
    keyGenerator: function (req) {
      return req.cookies[COOKIE] ? 'sesion:' + hashToken(req.cookies[COOKIE]) : 'ip:' + req.ip;
    }
  });
  // Solo se publican los recursos de la interfaz, nunca el resto del proyecto.
  await app.register(require('@fastify/static'), {
    root: path.join(PUBLIC_ROOT, 'assets'),
    prefix: '/assets/',
    decorateReply: false
  });

  const strictLimit = {
    rateLimit: { max: config.authRateLimit, timeWindow: '1 minute', keyGenerator: function (req) { return 'ip:' + req.ip; } }
  };
  const indexHtml = fs.readFileSync(path.join(PUBLIC_ROOT, 'index.html'));

  app.addHook('onRequest', async function (req) {
    if (req.method === 'GET' || req.method === 'HEAD') return;
    const origin = req.headers.origin;
    if (!origin || origin === config.appOrigin) return;
    // En desarrollo se admite abrir el sistema como localhost o 127.0.0.1.
    if (!config.production && origin === req.protocol + '://' + req.headers.host) return;
    throw H.AppError('Origen no permitido.', 'ORIGIN_FORBIDDEN');
  });

  app.addHook('onSend', async function (_req, reply) {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    if (config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  });

  app.setErrorHandler(function (err, req, reply) {
    if (err.name === 'AppError') {
      return reply.code(statusFor(err.code)).send({ error: { code: err.code, message: err.message } });
    }
    if (err.statusCode && err.statusCode < 500) {
      const message = err.statusCode === 429 ? 'Demasiadas solicitudes. Espera un momento.' : 'La solicitud no es válida.';
      return reply.code(err.statusCode).send({ error: { code: 'BAD_REQUEST', message: message } });
    }
    req.log.error({ err: err }, 'Error interno');
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Ocurrió un error interno. Intenta de nuevo.' } });
  });

  function bodyOf(req) {
    H.assert(req.body && typeof req.body === 'object' && !Array.isArray(req.body), 'La solicitud no es válida.', 'INVALID_INPUT');
    return req.body;
  }

  function setSessionCookie(reply, token) {
    reply.setCookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.cookieSecure,
      path: '/',
      maxAge: config.sessionMaxDays * 86400
    });
  }

  async function requireSession(req) {
    const userId = await sessions.resolve(database, req.cookies[COOKIE]);
    H.assert(userId, 'Inicia sesión para continuar.', 'AUTH_REQUIRED');
    return userId;
  }

  function createSessionAfter(holder) {
    return async function (q, userId) { holder.token = await sessions.create(q, userId); };
  }

  function mailIdentity(api, user) {
    return { id: user.id, name: user.name, email: user.email, library: api.S._shared.db().settings.libraryName };
  }

  async function userResponse(userId) {
    const read = await engine.read(userId, function (api) { return api.C.findUser(api.S._shared.db(), userId); });
    return { user: publicUser(read.result) };
  }

  function sendIndex(_req, reply) {
    return reply.type('text/html; charset=utf-8').send(indexHtml);
  }
  app.get('/', sendIndex);
  app.get('/index.html', sendIndex);

  // `/salud` es la ruta que revisa el balanceador de AWS.
  async function health() {
    await database.query('SELECT 1');
    return { status: 'ok' };
  }
  app.get('/health', { config: { rateLimit: false } }, health);
  app.get('/salud', { config: { rateLimit: false } }, health);

  app.get('/api/public', async function () {
    const read = await engine.read(null, function (api) {
      const settings = api.S._shared.db().settings;
      return {
        needsSetup: api.S.needsSetup(),
        setupTokenRequired: !!config.setupToken,
        libraryName: settings.libraryName,
        institutionName: settings.institutionName
      };
    });
    return read.result;
  });

  app.post('/api/auth/setup', { config: strictLimit }, async function (req, reply) {
    const body = bodyOf(req);
    if (config.setupToken && !sameSecret(body.setupToken || '', config.setupToken)) {
      throw H.AppError('El código de instalación no es correcto.', 'SETUP_FORBIDDEN');
    }
    const holder = {};
    const done = await engine.write(null, function (api) {
      return api.S.createFirstAdmin({ name: body.name, email: body.email, password: body.password });
    }, { after: createSessionAfter(holder) });
    setSessionCookie(reply, holder.token);
    return reply.code(201).send(await userResponse(done.result));
  });

  app.post('/api/auth/register', { config: strictLimit }, async function (req, reply) {
    const body = bodyOf(req);
    const holder = {};
    let created = null;
    const done = await engine.write(null, function (api) {
      const userId = api.S.registerUser(body);
      api.B.store.transaction(function (draft) { api.C.requireUser(draft, userId).emailVerified = false; });
      created = mailIdentity(api, api.C.findUser(api.S._shared.db(), userId));
      return userId;
    }, {
      after: async function (q, userId) {
        holder.token = await sessions.create(q, userId);
        await verification.issue(q, created);
      }
    });
    setSessionCookie(reply, holder.token);
    return reply.code(201).send(await userResponse(done.result));
  });

  app.post('/api/email/verify', { config: strictLimit }, async function (req, reply) {
    const token = String(bodyOf(req).token || '');
    await engine.write(null, function (api, row) {
      api.B.store.transaction(function (draft) {
        const target = api.C.requireUser(draft, row.user_id);
        H.assert(target.email === row.email, 'El enlace ya no corresponde a tu correo. Solicita uno nuevo.', 'VERIFY_INVALID');
        target.emailVerified = true;
        target.emailVerifiedAt = H.nowISO();
        api.C.notify(draft, target.id, {
          kind: 'verificacion', title: 'Correo confirmado', message: 'Tu correo quedó confirmado.'
        });
        api.C.addAudit(draft, { id: target.id, name: target.name }, 'correo confirmado', 'user', target.id, target.email + '.');
      });
    }, {
      prepare: async function (q) {
        const row = await verification.find(q, token);
        H.assert(row, 'El enlace no es válido o ya venció. Solicita uno nuevo desde tu cuenta.', 'VERIFY_INVALID');
        return row;
      },
      after: function (q, _result, row) { return verification.consume(q, row.user_id); }
    });
    return reply.code(204).send();
  });

  app.post('/api/email/resend', { config: strictLimit }, async function (req, reply) {
    const userId = await requireSession(req);
    const read = await engine.read(userId, function (api) {
      const user = api.C.findUser(api.S._shared.db(), userId);
      return user && user.emailVerified === false ? mailIdentity(api, user) : null;
    });
    if (read.result) {
      await database.tx(async function (q) {
        if (!(await verification.recentlySent(q, userId))) await verification.issue(q, read.result);
      });
    }
    return reply.code(202).send({ ok: true });
  });

  app.post('/api/auth/login', { config: strictLimit }, async function (req, reply) {
    const body = bodyOf(req);
    const email = H.normalizeEmail(body.email);
    const password = String(body.password || '').slice(0, MAX_PASSWORD + 1);
    const holder = {};
    const done = await engine.write(null, function (api) {
      const exists = api.S._shared.db().users.some(function (u) { return u.email === email; });
      if (!exists) core.burnPasswordCheck(password);
      return api.S.login(email, password);
    }, { after: createSessionAfter(holder) });
    if (req.cookies[COOKIE]) await sessions.revoke(database, req.cookies[COOKIE]);
    setSessionCookie(reply, holder.token);
    return userResponse(done.result);
  });

  app.post('/api/auth/logout', async function (req, reply) {
    if (req.cookies[COOKIE]) await sessions.revoke(database, req.cookies[COOKIE]);
    reply.clearCookie(COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.post('/api/password/forgot', { config: strictLimit }, async function (req, reply) {
    const email = H.normalizeEmail(bodyOf(req).email);
    const read = await engine.read(null, function (api) {
      const db = api.S._shared.db();
      const user = db.users.find(function (u) { return u.email === email; });
      return user ? { id: user.id, name: user.name, email: user.email, library: db.settings.libraryName } : null;
    });
    const user = read.result;
    if (user) {
      const token = newToken();
      const nowIso = engine.nowIso();
      const expires = new Date(ctx.now() + config.passwordResetMinutes * 60000).toISOString();
      await database.tx(async function (q) {
        await q.query('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
        await q.query(
          'INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ' +
            q.dialect.ts('?') + ', ' + q.dialect.ts('?') + ')',
          [hashToken(token), user.id, nowIso, expires]
        );
        await queueEmail(q, {
          to: user.email,
          subject: 'Restablece tu contraseña | ' + user.library,
          body: 'Hola, ' + user.name + ':\n\nUsa este enlace para crear una contraseña nueva. Vence en ' +
            config.passwordResetMinutes + ' minutos y solo funciona una vez:\n\n' +
            config.appUrl + '/#/restablecer?token=' + token +
            '\n\nSi no lo solicitaste, ignora este mensaje.'
        }, nowIso);
      });
    }
    // La respuesta es igual exista o no la cuenta.
    return reply.code(202).send({ ok: true });
  });

  app.post('/api/password/reset', { config: strictLimit }, async function (req, reply) {
    const body = bodyOf(req);
    const hash = hashToken(body.token || '');
    const password = String(body.password || '');
    await engine.write(null, function (api, userId) {
      const problem = H.passwordProblem(password);
      H.assert(!problem, problem, 'PASSWORD_WEAK');
      H.assert(password.length <= MAX_PASSWORD, 'La contraseña es demasiado larga.', 'PASSWORD_LENGTH');
      const record = H.passwordRecord(password);
      api.B.store.transaction(function (draft) {
        const target = api.C.requireUser(draft, userId);
        Object.assign(target, record, {
          mustChangePassword: false, passwordChangedAt: H.nowISO(), failedLogins: 0, lockedUntil: null,
          // El enlace llegó a este correo: también demuestra que es de la persona.
          emailVerified: true
        });
        api.C.notify(draft, userId, {
          kind: 'cuenta', title: 'Contraseña actualizada',
          message: 'La contraseña de tu cuenta se cambió. Si no fuiste tú, acude a la biblioteca.'
        });
        api.C.addAudit(draft, { id: userId, name: target.name }, 'contraseña restablecida por correo', 'user', userId,
          'El usuario usó un enlace de recuperación.');
      });
    }, {
      prepare: async function (q) {
        const found = await q.query(
          'SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ' + q.dialect.ts('?'),
          [hash, engine.nowIso()]
        );
        H.assert(found.rows.length, 'El enlace no es válido o ya venció. Solicita uno nuevo.', 'RESET_INVALID');
        return found.rows[0].user_id;
      },
      after: async function (q, _result, userId) {
        await q.query('UPDATE password_resets SET used_at = ' + q.dialect.ts('?') + ' WHERE token_hash = ?', [engine.nowIso(), hash]);
        await sessions.revokeForUser(q, userId);
      }
    });
    return reply.code(204).send();
  });

  app.get('/api/state', async function (req) {
    const userId = await requireSession(req);
    const read = await engine.read(userId, function (api) {
      const db = api.S._shared.db();
      const user = api.C.findUser(db, userId);
      H.assert(user, 'Tu sesión ya no es válida.', 'AUTH_REQUIRED');
      return { db: db, user: user };
    });
    return stateFor(read.result.db, read.result.user, read.revision);
  });

  app.get('/api/audit', async function (req) {
    const userId = await requireSession(req);
    const read = await engine.read(userId, function (api) {
      const db = api.S._shared.db();
      const user = api.C.findUser(db, userId);
      H.assert(user, 'Tu sesión ya no es válida.', 'AUTH_REQUIRED');
      H.assert(user.role === 'admin', 'Esta acción requiere permisos de administrador.', 'FORBIDDEN');
      return db.audit;
    });
    return { audit: read.result, revision: read.revision };
  });

  // Consulta ligera para saber si hay cambios y si la sesión sigue vigente.
  app.get('/api/revision', async function (req) {
    await requireSession(req);
    return { revision: (await engine.read(null, function () { return null; })).revision };
  });

  app.post('/api/commands/:name', async function (req) {
    const userId = await requireSession(req);
    const name = req.params.name;
    const command = COMMANDS.get(name);
    H.assert(command, 'La operación no existe.', 'COMMAND_NOT_FOUND');
    const args = bodyOf(req).args;
    const token = req.cookies[COOKIE];
    let emailChange = null;
    const done = await engine.write(userId, function (api) {
      const before = api.C.findUser(api.S._shared.db(), userId);
      const result = execute(api, name, command, userId, args);
      const after = api.C.findUser(api.S._shared.db(), userId);
      if (before.email !== after.email) {
        emailChange = { previous: before.email, verified: after.emailVerified !== false, user: mailIdentity(api, after) };
      }
      return result;
    }, {
      after: async function (q) {
        if (command.revokeOtherSessions) await sessions.revokeForUser(q, userId, token);
        if (command.revokeTargetSessions) await sessions.revokeForUser(q, args[0]);
        if (!emailChange) return;
        // Un enlace enviado al correo anterior ya no debe dar acceso.
        await q.query('DELETE FROM password_resets WHERE user_id = ?', [userId]);
        await verification.consume(q, userId);
        if (!emailChange.verified) await verification.issue(q, emailChange.user);
        await queueEmail(q, {
          to: emailChange.previous,
          subject: 'Cambio de correo | ' + emailChange.user.library,
          body: 'Hola, ' + emailChange.user.name + ':\n\nEl correo de tu cuenta se cambió por otro. ' +
            'Si no fuiste tú, acude a la biblioteca.'
        }, engine.nowIso());
      }
    });
    return { result: done.result === undefined ? null : done.result, revision: done.revision };
  });

  app.get('/api/images/:key', async function (req, reply) {
    await requireSession(req);
    H.assert(/^img_[0-9a-f-]{36}$/.test(req.params.key), 'No se encontró la imagen.', 'IMAGE_NOT_FOUND');
    const mime = await images.mime(req.params.key);
    H.assert(mime, 'No se encontró la imagen.', 'IMAGE_NOT_FOUND');
    // El navegador debe preguntar siempre: así respeta el cierre de sesión y
    // las imágenes borradas, también en computadoras compartidas.
    const etag = '"' + req.params.key + '"';
    reply.header('Cache-Control', 'private, no-cache');
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    const content = await images.read(req.params.key);
    H.assert(content, 'No se encontró la imagen.', 'IMAGE_NOT_FOUND');
    reply.header('Content-Type', mime);
    return reply.send(content);
  });

  return app;
}

module.exports = { createContext: createContext, buildApp: buildApp, COOKIE: COOKIE };
