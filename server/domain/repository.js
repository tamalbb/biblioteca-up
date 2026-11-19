'use strict';

const crypto = require('crypto');

// Avisos que además se envían por correo. Los que ocurren en el mostrador no.
const EMAIL_KINDS = new Set(['aprobacion', 'rechazo', 'listo', 'cancelacion', 'recordatorio',
  'vencido', 'advertencia', 'suspension', 'reactivacion', 'cuenta']);
const IMAGE_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const IMAGE_PREFIX = '/api/images/';

const WRITERS = {
  users: {
    sql: `INSERT INTO users (id, email, role, status, data) VALUES ($1, $2, $3, $4, $5::text::jsonb)
          ON CONFLICT (id) DO UPDATE SET email = $2, role = $3, status = $4, data = $5::text::jsonb`,
    params: function (u) { return [u.id, u.email, u.role, u.status, JSON.stringify(u)]; }
  },
  books: {
    sql: `INSERT INTO books (id, active, copies_total, data) VALUES ($1, $2, $3, $4::text::jsonb)
          ON CONFLICT (id) DO UPDATE SET active = $2, copies_total = $3, data = $4::text::jsonb`,
    params: function (b) { return [b.id, b.active !== false, Number(b.copiesTotal) || 0, JSON.stringify(b)]; }
  },
  loans: {
    sql: `INSERT INTO loans (id, user_id, book_id, status, pickup_date, due_date, data)
          VALUES ($1, $2, $3, $4, $5::text::date, $6::text::date, $7::text::jsonb)
          ON CONFLICT (id) DO UPDATE SET status = $4, pickup_date = $5::text::date,
            due_date = $6::text::date, data = $7::text::jsonb`,
    params: function (l) { return [l.id, l.userId, l.bookId, l.status, l.pickupDate, l.dueDate, JSON.stringify(l)]; }
  },
  notifications: {
    sql: `INSERT INTO notifications (id, user_id, created_at, data) VALUES ($1, $2, $3::text::timestamptz, $4::text::jsonb)
          ON CONFLICT (id) DO UPDATE SET data = $4::text::jsonb`,
    params: function (n) { return [n.id, n.userId, n.createdAt, JSON.stringify(n)]; }
  },
  audit: {
    sql: `INSERT INTO audit_log (id, at, actor_id, action, entity, entity_id, data)
          VALUES ($1, $2::text::timestamptz, $3, $4, $5, $6, $7::text::jsonb)`,
    params: function (a) { return [a.id, a.at, a.actorId || null, a.action, a.entity || null, a.entityId || null, JSON.stringify(a)]; }
  }
};

const TABLES = { users: 'users', books: 'books', loans: 'loans', notifications: 'notifications', audit: 'audit_log' };

async function ensureState(q, emptyDb) {
  await q.query(
    `INSERT INTO app_state (id, meta, settings, counters) VALUES (1, $1::text::jsonb, $2::text::jsonb, $3::text::jsonb)
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(emptyDb.meta), JSON.stringify(emptyDb.settings), JSON.stringify(emptyDb.counters)]
  );
}

async function readRevision(q) {
  const result = await q.query('SELECT revision::text AS revision FROM app_state WHERE id = 1');
  if (!result.rows.length) throw new Error('La base de datos no está inicializada.');
  return result.rows[0].revision;
}

async function loadDb(q) {
  const state = (await q.query('SELECT meta, settings, counters FROM app_state WHERE id = 1')).rows[0];
  const db = { version: 3, meta: state.meta, settings: state.settings, counters: state.counters };
  for (const name of Object.keys(TABLES)) {
    const rows = (await q.query('SELECT data FROM ' + TABLES[name] + ' ORDER BY seq')).rows;
    db[name] = rows.map(function (row) { return row.data; });
  }
  return db;
}

function imageKeyOf(url) {
  return typeof url === 'string' && url.startsWith(IMAGE_PREFIX) ? url.slice(IMAGE_PREFIX.length) : null;
}

// Las imágenes salen del documento: viven en su tabla y se sirven por URL.
async function storeImages(q, items, previous, field, nowIso) {
  for (const item of items) {
    if (previous.get(item.id) === item) continue;
    const value = item[field];
    const match = typeof value === 'string' ? IMAGE_RE.exec(value) : null;
    if (match) {
      const key = 'img_' + crypto.randomUUID();
      await q.query(
        `INSERT INTO images (key, mime, content, created_at)
         VALUES ($1, $2, decode($3::text, 'base64'), $4::text::timestamptz)`,
        [key, match[1], match[2], nowIso]
      );
      item[field] = IMAGE_PREFIX + key;
    } else if (value && !imageKeyOf(value)) {
      item[field] = null;
    }
    const before = previous.get(item.id);
    const oldKey = before ? imageKeyOf(before[field]) : null;
    if (oldKey && before[field] !== item[field]) await q.query('DELETE FROM images WHERE key = $1', [oldKey]);
  }
}

function byId(items) {
  return new Map(items.map(function (item) { return [item.id, item]; }));
}

async function saveDb(q, before, after, nowIso) {
  await storeImages(q, after.users, byId(before.users), 'photo', nowIso);
  await storeImages(q, after.books, byId(before.books), 'cover', nowIso);

  const usersById = byId(after.users);
  for (const name of ['users', 'books', 'loans', 'notifications', 'audit']) {
    // Las operaciones solo agregan al final: cada registro conserva su posición.
    const previous = before[name];
    const next = after[name];
    if (next.length < previous.length) throw new Error('Una operación intentó eliminar registros de ' + name + '.');
    for (let index = 0; index < next.length; index++) {
      const item = next[index];
      const old = previous[index];
      if (item === old) continue;
      if (old && old.id !== item.id) throw new Error('Una operación alteró el orden de ' + name + '.');
      if (old && (name === 'audit' || JSON.stringify(old) === JSON.stringify(item))) continue;
      await q.query(WRITERS[name].sql, WRITERS[name].params(item));
      if (name === 'notifications' && !old) await queueNotificationEmail(q, item, usersById, after.settings, nowIso);
    }
  }

  const result = await q.query(
    `UPDATE app_state SET revision = revision + 1, meta = $1::text::jsonb,
       settings = $2::text::jsonb, counters = $3::text::jsonb
     WHERE id = 1 RETURNING revision::text AS revision`,
    [JSON.stringify(after.meta), JSON.stringify(after.settings), JSON.stringify(after.counters)]
  );
  return result.rows[0].revision;
}

function queueNotificationEmail(q, item, usersById, settings, nowIso) {
  const user = usersById.get(item.userId);
  if (!user || user.role !== 'user' || !EMAIL_KINDS.has(item.kind)) return Promise.resolve();
  return queueEmail(q, {
    to: user.email,
    subject: item.title + ' | ' + (settings.libraryName || 'Biblioteca'),
    body: 'Hola, ' + user.name + ':\n\n' + item.message + '\n\n' + (settings.libraryName || 'Biblioteca')
  }, nowIso);
}

function queueEmail(q, mail, nowIso) {
  return q.query(
    `INSERT INTO email_outbox (id, to_email, subject, body, next_attempt_at, created_at)
     VALUES ($1, $2, $3, $4, $5::text::timestamptz, $5::text::timestamptz)`,
    ['mail_' + crypto.randomUUID(), mail.to, mail.subject, mail.body, nowIso]
  );
}

module.exports = { ensureState: ensureState, readRevision: readRevision, loadDb: loadDb, saveDb: saveDb, queueEmail: queueEmail };
