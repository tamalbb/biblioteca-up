'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadConfig } = require('../config');
const config = Object.assign(loadConfig({
  NODE_ENV: 'test', APP_URL: 'http://biblio.test', APP_TIMEZONE: 'America/Mazatlan', SETUP_TOKEN: 'codigo-instalacion'
}), { scryptCost: 1024, globalRateLimit: 100000, authRateLimit: 100000 });

const crypto = require('crypto');
const { createPglite, openDatabase, mysqlDialect, toPostgresParams } = require('../db/database');
const { createS3Images } = require('../images');
const { createContext, buildApp, COOKIE } = require('../app');
const { deliverPending } = require('../mail');
const { runMaintenance } = require('../jobs');

const PASSWORD = 'Biblioteca2026';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const DAY = 86400000;

/* Por omisión las pruebas usan PGlite. Con TEST_MYSQL_URL (un servidor MySQL de
   pruebas) cada una corre en su propia base temporal. */
async function createTestDatabase() {
  const adminUrl = process.env.TEST_MYSQL_URL;
  if (!adminUrl) return createPglite();
  const mysql = require('mysql2/promise');
  const name = 'prueba_' + crypto.randomBytes(6).toString('hex');
  const admin = await mysql.createConnection(adminUrl);
  await admin.query('CREATE DATABASE ' + name);
  const url = new URL(adminUrl);
  url.pathname = '/' + name;
  const database = await openDatabase({ databaseUrl: url.toString(), databasePoolSize: 8 });
  const close = database.close;
  database.close = async function () {
    await close();
    await admin.query('DROP DATABASE ' + name);
    await admin.end();
  };
  return database;
}

async function setup(overrides) {
  const database = await createTestDatabase();
  const clock = { at: new Date('2026-11-11T17:00:00Z').getTime() };
  const sent = [];
  const mailer = { fail: false, send: async function (mail) { if (mailer.fail) throw new Error('SMTP caído'); sent.push(mail); } };
  const options = {
    config: Object.assign({}, config, overrides),
    database: database,
    mailer: mailer,
    images: overrides && overrides.images,
    now: function () { return clock.at; }
  };
  const ctx = await createContext(options);
  const app = await buildApp(ctx, { logger: false });

  async function call(method, url, opts) {
    const o = opts || {};
    const res = await app.inject({
      method: method, url: url, headers: o.headers,
      cookies: o.token ? { [COOKIE]: o.token } : undefined,
      payload: o.body
    });
    const cookie = res.cookies.find(function (c) { return c.name === COOKIE; });
    return { status: res.statusCode, body: res.body ? safeJson(res.body) : null, cookie: cookie, token: cookie && cookie.value, raw: res };
  }
  const command = function (token, name) {
    return call('POST', '/api/commands/' + name, { token: token, body: { args: [].slice.call(arguments, 2) } });
  };
  const state = async function (token) { return (await call('GET', '/api/state', { token: token })).body; };
  let seq = 0;
  async function verificationToken(email) {
    const rows = (await database.query(
      'SELECT body FROM email_outbox WHERE to_email = ? AND body LIKE ? ORDER BY created_at DESC, id', [email, '%verificar?token=%']
    )).rows;
    return rows.length ? /token=([\w-]+)/.exec(rows[0].body)[1] : null;
  }
  async function visitor(label, options) {
    seq++;
    const email = (label || 'visitante') + seq + '@correo.mx';
    const res = await call('POST', '/api/auth/register', { body: {
      type: 'visitante', name: 'Persona ' + seq, email: email, password: PASSWORD,
      idType: 'INE', idNumber: 'IDENT' + String(seq).padStart(4, '0')
    } });
    assert.equal(res.status, 201);
    if (!options || options.verify !== false) {
      const verified = await call('POST', '/api/email/verify', { body: { token: await verificationToken(email) } });
      assert.equal(verified.status, 204);
    }
    return { token: res.token, id: res.body.user.id, email: email };
  }
  async function admin() {
    const res = await call('POST', '/api/auth/setup', { body: { setupToken: 'codigo-instalacion', name: 'Responsable', email: 'admin@biblio.mx', password: PASSWORD } });
    assert.equal(res.status, 201);
    return { token: res.token, id: res.body.user.id };
  }
  async function book(adminToken, copies, extra) {
    const res = await command(adminToken, 'createBook', Object.assign({
      title: 'Libro de prueba', author: 'Autora', category: 'Ciencia', topic: 'Física', genre: 'Académico',
      description: 'Descripción suficientemente larga.', copiesTotal: copies
    }, extra));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.result;
  }
  const dates = function () {
    const today = ctx.core.run(null, null, function (api) { return { t: api.H.todayISO(), d: api.H.addDays(api.H.todayISO(), 10) }; }).result;
    return { pickupDate: today.t, dueDate: today.d };
  };
  async function loan(token, bookId) {
    const res = await command(token, 'requestLoan', Object.assign({ bookId: bookId }, dates()));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.result;
  }
  return { app, ctx, database, clock, sent, mailer, call, command, state, visitor, verificationToken, admin, book, loan, dates,
    close: async function () { await app.close(); await database.close(); } };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch (err) { return text; }
}

function suite(name, fn, overrides) {
  test(name, async function () {
    const t = await setup(overrides);
    try { await fn(t); } finally { await t.close(); }
  });
}

suite('la primera cuenta exige el código de instalación y solo se crea una vez', async function (t) {
  assert.equal((await t.call('GET', '/api/public')).body.needsSetup, true);
  const body = { name: 'Intruso', email: 'x@correo.mx', password: PASSWORD };
  assert.equal((await t.call('POST', '/api/auth/setup', { body: body })).status, 403);
  assert.equal((await t.call('POST', '/api/auth/setup', { body: Object.assign({ setupToken: 'malo' }, body) })).status, 403);
  const results = await Promise.all(['a', 'b'].map(function (l) {
    return t.call('POST', '/api/auth/setup', { body: { setupToken: 'codigo-instalacion', name: 'Admin ' + l, email: l + '@biblio.mx', password: PASSWORD } });
  }));
  assert.deepEqual(results.map(function (r) { return r.status; }).sort(), [201, 403]);
  assert.equal((await t.call('GET', '/api/public')).body.needsSetup, false);
});

suite('la cookie de sesión es segura y las respuestas no exponen credenciales', async function (t) {
  const res = await t.call('POST', '/api/auth/setup', { body: { setupToken: 'codigo-instalacion', name: 'Responsable', email: 'admin@biblio.mx', password: PASSWORD } });
  assert.equal(res.cookie.httpOnly, true);
  assert.equal(res.cookie.sameSite, 'Strict');
  await t.visitor();
  const raw = JSON.stringify(await t.state(res.token));
  for (const field of ['passwordHash', '"salt"', 'failedLogins', 'lockedUntil']) assert.ok(!raw.includes(field), field);
  const stored = await t.database.query('SELECT token_hash FROM sessions');
  assert.ok(stored.rows.every(function (row) { return row.token_hash !== res.token; }));
});

suite('un usuario solo recibe sus datos y ve la ocupación sin nombres', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 2);
  const a = await t.visitor('ana');
  const b = await t.visitor('beto');
  const loanA = await t.loan(a.token, bookId);
  assert.equal((await t.command(adm.token, 'approveLoan', loanA.id)).status, 200);
  const view = await t.state(b.token);
  assert.deepEqual(view.users.map(function (u) { return u.id; }), [b.id]);
  assert.deepEqual(view.audit, []);
  assert.equal(view.notifications.filter(function (n) { return n.userId !== b.id; }).length, 0);
  assert.equal(view.loans.length, 1);
  assert.deepEqual(Object.keys(view.loans[0]).sort(), ['bookId', 'id', 'status', 'userId']);
  assert.equal(view.loans[0].userId, null);
  assert.ok(!JSON.stringify(view).includes(a.email));
});

suite('los permisos se validan en el servidor', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const user = await t.visitor();
  const other = await t.visitor();
  const request = await t.loan(user.token, bookId);
  assert.equal((await t.call('GET', '/api/state')).status, 401);
  assert.equal((await t.call('POST', '/api/commands/approveLoan', { body: { args: [request.id] } })).status, 401);
  assert.equal((await t.command(user.token, 'approveLoan', request.id)).status, 403);
  assert.equal((await t.command(other.token, 'cancelLoan', request.id, 'No es mi solicitud')).status, 403);
  for (const name of ['login', 'sweep', 'constructor', '__proto__', 'createFirstAdmin']) {
    assert.equal((await t.command(user.token, name)).status, 404, name);
  }
  assert.equal((await t.command(user.token, 'markAllNotificationsRead', 'sobra')).status, 422);
  assert.equal((await t.command(user.token, 'updateProfile', { address: 'x'.repeat(3000) })).status, 422);
});

suite('rechaza peticiones de otro origen', async function (t) {
  const res = await t.call('POST', '/api/auth/login', { headers: { origin: 'https://malicioso.example' }, body: { email: 'a@b.mx', password: 'x' } });
  assert.equal(res.status, 403);
  const ok = await t.call('POST', '/api/auth/login', { headers: { origin: 'http://biblio.test' }, body: { email: 'a@b.mx', password: 'x' } });
  assert.equal(ok.status, 401);
});

suite('el flujo completo de préstamo persiste aunque se reinicie el servidor', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const user = await t.visitor();
  const request = await t.loan(user.token, bookId);
  assert.equal(request.code, 'SOL-0001');
  assert.equal((await t.command(adm.token, 'approveLoan', request.id)).status, 200);
  assert.equal((await t.command(adm.token, 'deliverLoan', request.id, { identityConfirmed: true })).status, 200);
  const back = await t.command(adm.token, 'returnLoan', request.id, { condition: 'Buen estado' });
  assert.equal(back.body.result.lateDays, 0);

  const ctx2 = await createContext({ config: t.ctx.config, database: t.database, mailer: t.mailer, now: t.ctx.now });
  const app2 = await buildApp(ctx2, { logger: false });
  const res = await app2.inject({ method: 'GET', url: '/api/state', cookies: { [COOKIE]: adm.token } });
  await app2.close();
  assert.equal(res.json().loans.find(function (l) { return l.id === request.id; }).status, 'devuelto');
  const row = await t.database.query('SELECT status FROM loans WHERE id = ?', [request.id]);
  assert.equal(row.rows[0].status, 'devuelto');
  assert.ok(res.json().audit.some(function (a) { return a.action === 'libro devuelto'; }));
});

suite('dos aprobaciones simultáneas no reservan el mismo ejemplar', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const [a, b] = [await t.visitor(), await t.visitor()];
  const [la, lb] = [await t.loan(a.token, bookId), await t.loan(b.token, bookId)];
  const results = await Promise.all([t.command(adm.token, 'approveLoan', la.id), t.command(adm.token, 'approveLoan', lb.id)]);
  assert.deepEqual(results.map(function (r) { return r.status; }).sort(), [200, 409]);
  const held = await t.database.query(`SELECT COUNT(*) AS n FROM loans WHERE status = 'aprobado'`);
  assert.equal(Number(held.rows[0].n), 1);
});

suite('una clave de solicitud no devuelve préstamos ajenos', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 3);
  const [a, b] = [await t.visitor(), await t.visitor()];
  const payload = Object.assign({ bookId: bookId, requestKey: 'misma-clave' }, t.dates());
  const first = await t.command(a.token, 'requestLoan', payload);
  const second = await t.command(b.token, 'requestLoan', payload);
  assert.notEqual(second.body.result.id, first.body.result.id);
  assert.equal(second.body.result.userId, b.id);
});

suite('los intentos fallidos se conservan y bloquean la cuenta', async function (t) {
  const user = await t.visitor();
  for (let i = 0; i < 4; i++) {
    assert.equal((await t.call('POST', '/api/auth/login', { body: { email: user.email, password: 'incorrecta1' } })).status, 401);
  }
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: user.email, password: 'incorrecta1' } })).status, 429);
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: user.email, password: PASSWORD } })).status, 429);
  t.clock.at += 6 * 60000;
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: user.email, password: PASSWORD } })).status, 200);
  const unknown = await t.call('POST', '/api/auth/login', { body: { email: 'nadie@correo.mx', password: PASSWORD } });
  assert.equal(unknown.status, 401);
});

suite('la sesión caduca por inactividad y se cierra', async function (t) {
  const user = await t.visitor();
  t.clock.at += 6 * 3600000;
  assert.ok(await t.state(user.token));
  t.clock.at += 11 * 3600000;
  assert.equal((await t.call('GET', '/api/state', { token: user.token })).status, 200, 'la actividad renueva el plazo');
  t.clock.at += 13 * 3600000;
  assert.equal((await t.call('GET', '/api/state', { token: user.token })).status, 401);
  const again = await t.call('POST', '/api/auth/login', { body: { email: user.email, password: PASSWORD } });
  assert.equal((await t.call('POST', '/api/auth/logout', { token: again.token })).status, 204);
  assert.equal((await t.call('GET', '/api/state', { token: again.token })).status, 401);
});

suite('cambiar la contraseña cierra las demás sesiones', async function (t) {
  const user = await t.visitor();
  const second = await t.call('POST', '/api/auth/login', { body: { email: user.email, password: PASSWORD } });
  assert.equal((await t.command(user.token, 'changePassword', PASSWORD, 'NuevaClave2027')).status, 200);
  assert.equal((await t.call('GET', '/api/state', { token: user.token })).status, 200);
  assert.equal((await t.call('GET', '/api/state', { token: second.token })).status, 401);
});

suite('una contraseña temporal obliga a cambiarla antes de operar', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const user = await t.visitor();
  assert.equal((await t.command(adm.token, 'resetPassword', user.id, 'Temporal2027')).status, 200);
  assert.equal((await t.call('GET', '/api/state', { token: user.token })).status, 401, 'las sesiones anteriores se cierran');
  const login = await t.call('POST', '/api/auth/login', { body: { email: user.email, password: 'Temporal2027' } });
  const blocked = await t.command(login.token, 'requestLoan', Object.assign({ bookId: bookId }, t.dates()));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await t.command(login.token, 'changePassword', 'Temporal2027', 'Definitiva2027')).status, 200);
  await t.loan(login.token, bookId);
});

suite('la recuperación por correo es de un solo uso y no revela cuentas', async function (t) {
  const user = await t.visitor();
  await deliverPending(t.database, t.mailer, t.ctx.now);
  t.sent.length = 0;
  const unknown = await t.call('POST', '/api/password/forgot', { body: { email: 'nadie@correo.mx' } });
  const known = await t.call('POST', '/api/password/forgot', { body: { email: user.email } });
  assert.equal(unknown.status, 202);
  assert.deepEqual(known.body, unknown.body);
  await deliverPending(t.database, t.mailer, t.ctx.now);
  assert.equal(t.sent.length, 1);
  assert.equal(t.sent[0].to, user.email);
  const token = /token=([\w-]+)/.exec(t.sent[0].body)[1];

  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: token, password: 'corta' } })).status, 422);
  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: token, password: 'Recuperada2027' } })).status, 204);
  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: token, password: 'OtraClave2027' } })).status, 422);
  assert.equal((await t.call('GET', '/api/state', { token: user.token })).status, 401);
  assert.equal((await t.call('POST', '/api/auth/login', { body: { email: user.email, password: 'Recuperada2027' } })).status, 200);

  await t.call('POST', '/api/password/forgot', { body: { email: user.email } });
  await deliverPending(t.database, t.mailer, t.ctx.now);
  const links = t.sent.filter(function (mail) { return /token=/.test(mail.body); });
  assert.equal(links.length, 2);
  const late = /token=([\w-]+)/.exec(links[1].body)[1];
  t.clock.at += 61 * 60000;
  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: late, password: 'Vencida2027' } })).status, 422);
});

suite('la revisión automática funciona sin nadie conectado y avisa por correo', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 2);
  const user = await t.visitor();
  const request = await t.loan(user.token, bookId);
  await deliverPending(t.database, t.mailer, t.ctx.now);
  t.sent.length = 0;
  t.clock.at += 2 * DAY;
  assert.equal(await runMaintenance(t.ctx), 1);
  assert.equal(await runMaintenance(t.ctx), 0);
  const row = await t.database.query('SELECT status FROM loans WHERE id = ?', [request.id]);
  assert.equal(row.rows[0].status, 'cancelado');
  await deliverPending(t.database, t.mailer, t.ctx.now);
  assert.deepEqual(t.sent.map(function (m) { return m.to; }), [user.email]);
  assert.match(t.sent[0].subject, /Solicitud vencida/);
});

suite('los correos fallidos se reintentan y no conservan el contenido al enviarse', async function (t) {
  const user = await t.visitor();
  const total = Number((await t.database.query('SELECT COUNT(*) AS n FROM email_outbox')).rows[0].n);
  assert.ok(total >= 2);
  t.mailer.fail = true;
  assert.equal(await deliverPending(t.database, t.mailer, t.ctx.now), 0);
  assert.equal(await deliverPending(t.database, t.mailer, t.ctx.now), 0);
  let rows = (await t.database.query('SELECT status, attempts FROM email_outbox')).rows;
  assert.ok(rows.every(function (row) { return row.status === 'pending' && row.attempts === 1; }));
  t.mailer.fail = false;
  t.clock.at += 2 * 60000;
  assert.equal(await deliverPending(t.database, t.mailer, t.ctx.now), total);
  rows = (await t.database.query('SELECT status, body FROM email_outbox')).rows;
  assert.ok(rows.every(function (row) { return row.status === 'sent' && row.body === ''; }));
  assert.equal(t.sent[0].to, user.email);
});

suite('las imágenes se guardan aparte y requieren sesión', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1, { cover: PNG });
  const user = await t.visitor();
  let book = (await t.state(user.token)).books.find(function (b) { return b.id === bookId; });
  assert.match(book.cover, /^\/api\/images\/img_/);
  const url = book.cover;
  assert.equal((await t.call('GET', url)).status, 401);
  const image = await t.call('GET', url, { token: user.token });
  assert.equal(image.status, 200);
  assert.equal(image.raw.headers['content-type'], 'image/png');
  assert.equal(image.raw.headers['x-content-type-options'], 'nosniff');
  assert.equal(image.raw.headers['cache-control'], 'private, no-cache');
  const cached = await t.call('GET', url, { token: user.token, headers: { 'if-none-match': image.raw.headers.etag } });
  assert.equal(cached.status, 304);
  assert.equal((await t.call('GET', url, { headers: { 'if-none-match': image.raw.headers.etag } })).status, 401);

  assert.equal((await t.command(adm.token, 'updateBook', bookId, { cover: url, copiesTotal: 2 })).status, 200);
  book = (await t.state(adm.token)).books.find(function (b) { return b.id === bookId; });
  assert.equal(book.cover, url, 'editar el libro conserva la portada');
  assert.equal((await t.command(adm.token, 'updateBook', bookId, { cover: null })).status, 200);
  assert.equal((await t.call('GET', url, { token: user.token })).status, 404, 'la imagen anterior se elimina');
  assert.equal((await t.command(adm.token, 'updateBook', bookId, { cover: 'javascript:alert(1)' })).status, 422);
});

suite('limita los intentos de acceso por dirección', async function (t) {
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await t.call('POST', '/api/auth/login', { body: { email: 'a@b.mx', password: 'x' } })).status);
  assert.deepEqual(statuses, [401, 401, 401, 429]);
}, { authRateLimit: 3 });

suite('hay que confirmar el correo para solicitar y el enlace es de un solo uso', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const user = await t.visitor('nueva', { verify: false });
  assert.equal((await t.state(user.token)).users[0].emailVerified, false);
  const blocked = await t.command(user.token, 'requestLoan', Object.assign({ bookId: bookId }, t.dates()));
  assert.equal(blocked.status, 422);
  assert.match(blocked.body.error.message, /Confirma tu correo/);
  const stored = await t.database.query('SELECT token_hash FROM email_verifications');
  const token = await t.verificationToken(user.email);
  assert.ok(stored.rows.every(function (row) { return row.token_hash !== token; }));

  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: 'inventado' } })).status, 422);
  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: token } })).status, 204);
  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: token } })).status, 422);
  assert.equal((await t.state(user.token)).users[0].emailVerified, true);
  await t.loan(user.token, bookId);
});

suite('el enlace de confirmación vence y se puede reenviar con moderación', async function (t) {
  const user = await t.visitor('tarde', { verify: false });
  const first = await t.verificationToken(user.email);
  assert.equal((await t.call('POST', '/api/email/resend')).status, 401);
  assert.equal((await t.call('POST', '/api/email/resend', { token: user.token, body: {} })).status, 202);
  assert.equal(await t.verificationToken(user.email), first, 'no se reenvía de inmediato');
  t.clock.at += 61000;
  assert.equal((await t.call('POST', '/api/email/resend', { token: user.token, body: {} })).status, 202);
  const second = await t.verificationToken(user.email);
  assert.notEqual(second, first);
  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: first } })).status, 422, 'el anterior deja de valer');
  t.clock.at += 25 * 3600000;
  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: second } })).status, 422);
});

suite('cambiar el correo exige confirmarlo y avisa a la dirección anterior', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 2);
  const user = await t.visitor('cambio');
  await t.call('POST', '/api/password/forgot', { body: { email: user.email } });
  const resetMail = (await t.database.query(`SELECT body FROM email_outbox WHERE subject LIKE 'Restablece%'`)).rows[0].body;
  const resetToken = /token=([\w-]+)/.exec(resetMail)[1];

  assert.equal((await t.command(user.token, 'updateProfile', { email: 'nuevo@correo.mx' })).status, 200);
  assert.equal((await t.state(user.token)).users[0].emailVerified, false);
  assert.equal((await t.command(user.token, 'requestLoan', Object.assign({ bookId: bookId }, t.dates()))).status, 422);
  const notice = await t.database.query(`SELECT 1 AS found FROM email_outbox WHERE to_email = ? AND subject LIKE 'Cambio de correo%'`, [user.email]);
  assert.equal(notice.rows.length, 1);
  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: resetToken, password: 'Robada2027' } })).status, 422,
    'el enlace enviado al correo anterior deja de servir');

  const token = await t.verificationToken('nuevo@correo.mx');
  assert.equal((await t.call('POST', '/api/email/verify', { body: { token: token } })).status, 204);
  await t.loan(user.token, bookId);
});

suite('restablecer la contraseña por correo también confirma la dirección', async function (t) {
  const user = await t.visitor('olvido', { verify: false });
  await t.call('POST', '/api/password/forgot', { body: { email: user.email } });
  const mail = (await t.database.query(`SELECT body FROM email_outbox WHERE subject LIKE 'Restablece%'`)).rows[0].body;
  assert.equal((await t.call('POST', '/api/password/reset', { body: { token: /token=([\w-]+)/.exec(mail)[1], password: 'Recuperada2027' } })).status, 204);
  const login = await t.call('POST', '/api/auth/login', { body: { email: user.email, password: 'Recuperada2027' } });
  assert.equal((await t.state(login.token)).users[0].emailVerified, true);
});

suite('el historial completo es solo para administración y el estado se mantiene ligero', async function (t) {
  const adm = await t.admin();
  const user = await t.visitor();
  await t.ctx.engine.write(null, function (api) {
    api.B.store.transaction(function (draft) {
      for (let i = 0; i < 150; i++) api.C.addAudit(draft, { id: adm.id, name: 'Responsable' }, 'prueba ' + i, 'user', user.id, '');
      for (let i = 0; i < 250; i++) api.C.notify(draft, user.id, { kind: 'solicitud', title: 'Aviso ' + i, message: 'Texto' });
    });
    api.B.store.transaction(function (draft) {
      draft.notifications.forEach(function (n, index) {
        if (n.userId === user.id && n.title !== 'Aviso 0') draft.notifications[index] = Object.assign({}, n, { read: true });
      });
    });
  });
  const state = await t.state(adm.token);
  assert.equal(state.audit.length, 100);
  assert.ok(state.auditTotal > 150);
  assert.equal(state.audit[state.audit.length - 1].action, 'prueba 149');
  assert.equal((await t.call('GET', '/api/audit')).status, 401);
  assert.equal((await t.call('GET', '/api/audit', { token: user.token })).status, 403);
  const full = await t.call('GET', '/api/audit', { token: adm.token });
  assert.equal(full.body.audit.length, state.auditTotal);
  const own = (await t.state(user.token)).notifications;
  assert.equal(own.length, 201, 'conserva los recientes y todo lo no leído');
  assert.ok(own.some(function (n) { return n.title === 'Aviso 0' && !n.read; }));
  const zipped = await t.call('GET', '/api/state', { token: adm.token, headers: { 'accept-encoding': 'gzip' } });
  assert.equal(zipped.raw.headers['content-encoding'], 'gzip');
});

suite('el historial compartido se persiste y no se puede alterar por accidente', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1);
  const user = await t.visitor();
  const request = await t.loan(user.token, bookId);
  await t.command(adm.token, 'approveLoan', request.id);
  await t.command(adm.token, 'deliverLoan', request.id, { identityConfirmed: true });
  await t.command(adm.token, 'returnLoan', request.id, {});
  const note = (await t.state(user.token)).notifications.find(function (n) { return !n.read; });
  assert.equal((await t.command(user.token, 'markNotificationRead', note.id)).status, 200);
  const stored = await t.database.query('SELECT data FROM notifications WHERE id = ?', [note.id]);
  assert.equal(stored.rows[0].data.read, true);
  await assert.rejects(t.ctx.engine.write(null, function (api) {
    api.B.store.transaction(function (draft) {
      draft.loans.find(function (l) { return l.id === request.id; }).status = 'entregado';
    });
  }), TypeError);
  assert.equal((await t.database.query('SELECT status FROM loans WHERE id = ?', [request.id])).rows[0].status, 'devuelto');
});

function fakeS3() {
  const objects = new Map();
  const command = function (kind) { return function (input) { this.kind = kind; this.input = input; }; };
  const sdk = {
    PutObjectCommand: command('put'), HeadObjectCommand: command('head'),
    GetObjectCommand: command('get'), DeleteObjectCommand: command('delete')
  };
  const client = {
    send: async function (cmd) {
      const key = cmd.input.Key;
      if (cmd.kind === 'put') { objects.set(key, cmd.input); return {}; }
      if (cmd.kind === 'delete') { objects.delete(key); return {}; }
      const stored = objects.get(key);
      if (!stored) throw Object.assign(new Error('no existe'), { name: 'NotFound' });
      return cmd.kind === 'head'
        ? { ContentType: stored.ContentType }
        : { Body: { transformToByteArray: async function () { return stored.Body; } } };
    }
  };
  return { objects: objects, images: createS3Images({ bucket: 'bucket-prueba', sdk: sdk, client: client }) };
}

const s3 = fakeS3();
suite('con bucket, las imágenes se guardan cifradas en S3 y se sirven con sesión', async function (t) {
  const adm = await t.admin();
  const bookId = await t.book(adm.token, 1, { cover: PNG });
  const url = (await t.state(adm.token)).books.find(function (b) { return b.id === bookId; }).cover;
  const stored = s3.objects.get('imagenes/' + url.split('/').pop());
  assert.equal(stored.Bucket, 'bucket-prueba');
  assert.equal(stored.ServerSideEncryption, 'AES256');
  assert.equal((await t.database.query('SELECT COUNT(*) AS n FROM images')).rows[0].n * 1, 0);
  assert.equal((await t.call('GET', url)).status, 401);
  const image = await t.call('GET', url, { token: adm.token });
  assert.equal(image.status, 200);
  assert.equal(image.raw.headers['content-type'], 'image/png');
  assert.equal((await t.command(adm.token, 'updateBook', bookId, { cover: null })).status, 200);
  assert.equal(s3.objects.size, 0);
  assert.equal((await t.call('GET', url, { token: adm.token })).status, 404);
}, { images: s3.images });

suite('responde a la revisión de salud del balanceador', async function (t) {
  const res = await t.call('GET', '/salud');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('genera sentencias válidas para cada motor', function () {
  assert.equal(toPostgresParams('a = ? AND b = ?'), 'a = $1 AND b = $2');
  assert.equal(mysqlDialect.upsert('t', [['id', '?'], ['v', 'CAST(? AS JSON)']], 'id', ['v']),
    'INSERT INTO t (id, v) VALUES (?, CAST(? AS JSON)) AS nuevo ON DUPLICATE KEY UPDATE v = nuevo.v');
  assert.equal(mysqlDialect.insertIgnore('t', [['id', '1']]), 'INSERT IGNORE INTO t (id) VALUES (1)');
  assert.equal(mysqlDialect.quote('key'), '`key`');
});

suite('publica la interfaz sin exponer el resto del proyecto', async function (t) {
  const page = await t.call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.raw.headers['content-type'], /text\/html/);
  assert.equal((await t.call('GET', '/assets/js/core/remote.js')).status, 200);
  for (const url of ['/package.json', '/.env', '/server/app.js', '/assets/../package.json', '/assets/%2e%2e/package.json', '/.git/config']) {
    assert.equal((await t.call('GET', url)).status, 404, url);
  }
});

suite('informa la revisión de datos y la sesión actual', async function (t) {
  const user = await t.visitor();
  assert.equal((await t.call('GET', '/api/revision')).status, 401);
  const view = await t.state(user.token);
  assert.equal(view.currentUserId, user.id);
  const first = await t.call('GET', '/api/revision', { token: user.token });
  assert.equal(first.body.revision, view.revision);
  await t.command(user.token, 'updateProfile', { address: 'Calle 1' });
  const second = await t.call('GET', '/api/revision', { token: user.token });
  assert.notEqual(second.body.revision, first.body.revision);
  assert.equal((await t.call('GET', '/api/public')).body.setupTokenRequired, true);
});

suite('los errores internos no revelan detalles', async function (t) {
  await t.database.exec('DROP TABLE sessions');
  const res = await t.call('GET', '/api/state', { token: 'cualquiera' });
  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL');
  assert.ok(!JSON.stringify(res.body).includes('sessions'));
});
