'use strict';

const crypto = require('crypto');

// Avisos que además se envían por correo. Los que ocurren en el mostrador no.
const EMAIL_KINDS = new Set(['aprobacion', 'rechazo', 'listo', 'cancelacion', 'recordatorio',
  'vencido', 'advertencia', 'suspension', 'reactivacion', 'cuenta']);
const IMAGE_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const IMAGE_PREFIX = '/api/images/';

const WRITERS = {
  users: {
    sql: function (d) {
      return d.upsert('users', [['id', '?'], ['email', '?'], ['role', '?'], ['status', '?'], ['data', d.json('?')]],
        'id', ['email', 'role', 'status', 'data']);
    },
    params: function (u) { return [u.id, u.email, u.role, u.status, JSON.stringify(u)]; }
  },
  books: {
    sql: function (d) {
      return d.upsert('books', [['id', '?'], ['active', '?'], ['copies_total', '?'], ['data', d.json('?')]],
        'id', ['active', 'copies_total', 'data']);
    },
    params: function (b) { return [b.id, b.active !== false, Number(b.copiesTotal) || 0, JSON.stringify(b)]; }
  },
  loans: {
    sql: function (d) {
      return d.upsert('loans', [['id', '?'], ['user_id', '?'], ['book_id', '?'], ['status', '?'],
        ['pickup_date', d.date('?')], ['due_date', d.date('?')], ['data', d.json('?')]],
      'id', ['status', 'pickup_date', 'due_date', 'data']);
    },
    params: function (l) { return [l.id, l.userId, l.bookId, l.status, l.pickupDate, l.dueDate, JSON.stringify(l)]; }
  },
  notifications: {
    sql: function (d) {
      return d.upsert('notifications', [['id', '?'], ['user_id', '?'], ['created_at', d.ts('?')], ['data', d.json('?')]],
        'id', ['data']);
    },
    params: function (n) { return [n.id, n.userId, n.createdAt, JSON.stringify(n)]; }
  },
  audit: {
    sql: function (d) {
      return 'INSERT INTO audit_log (id, at, actor_id, action, entity, entity_id, data) VALUES (?, ' + d.ts('?') +
        ', ?, ?, ?, ?, ' + d.json('?') + ')';
    },
    params: function (a) { return [a.id, a.at, a.actorId || null, a.action, a.entity || null, a.entityId || null, JSON.stringify(a)]; }
  }
};

const TABLES = { users: 'users', books: 'books', loans: 'loans', notifications: 'notifications', audit: 'audit_log' };

async function ensureState(q, emptyDb) {
  const d = q.dialect;
  await q.query(
    d.insertIgnore('app_state', [['id', '1'], ['meta', d.json('?')], ['settings', d.json('?')], ['counters', d.json('?')]]),
    [JSON.stringify(emptyDb.meta), JSON.stringify(emptyDb.settings), JSON.stringify(emptyDb.counters)]
  );
}

async function readRevision(q) {
  const result = await q.query('SELECT revision FROM app_state WHERE id = 1');
  if (!result.rows.length) throw new Error('La base de datos no está inicializada.');
  return String(result.rows[0].revision);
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

// Las imágenes salen del documento: se guardan aparte y se sirven por URL.
async function storeImages(q, items, previous, field, nowIso, images, removed) {
  for (const item of items) {
    if (previous.get(item.id) === item) continue;
    const value = item[field];
    const match = typeof value === 'string' ? IMAGE_RE.exec(value) : null;
    if (match) {
      const key = 'img_' + crypto.randomUUID();
      await images.put(q, { key: key, mime: match[1], base64: match[2] }, nowIso);
      item[field] = IMAGE_PREFIX + key;
    } else if (value && !imageKeyOf(value)) {
      item[field] = null;
    }
    const before = previous.get(item.id);
    const oldKey = before ? imageKeyOf(before[field]) : null;
    if (oldKey && before[field] !== item[field]) removed.push(oldKey);
  }
}

function byId(items) {
  return new Map(items.map(function (item) { return [item.id, item]; }));
}

async function saveDb(q, before, after, nowIso, images) {
  const d = q.dialect;
  const removedImages = [];
  await storeImages(q, after.users, byId(before.users), 'photo', nowIso, images, removedImages);
  await storeImages(q, after.books, byId(before.books), 'cover', nowIso, images, removedImages);

  const usersById = byId(after.users);
  for (const name of ['users', 'books', 'loans', 'notifications', 'audit']) {
    // Las operaciones solo agregan al final: cada registro conserva su posición.
    const previous = before[name];
    const next = after[name];
    if (next.length < previous.length) throw new Error('Una operación intentó eliminar registros de ' + name + '.');
    const sql = WRITERS[name].sql(d);
    for (let index = 0; index < next.length; index++) {
      const item = next[index];
      const old = previous[index];
      if (item === old) continue;
      if (old && old.id !== item.id) throw new Error('Una operación alteró el orden de ' + name + '.');
      if (old && (name === 'audit' || JSON.stringify(old) === JSON.stringify(item))) continue;
      await q.query(sql, WRITERS[name].params(item));
      if (name === 'notifications' && !old) await queueNotificationEmail(q, item, usersById, after.settings, nowIso);
    }
  }

  await q.query(
    'UPDATE app_state SET revision = revision + 1, meta = ' + d.json('?') + ', settings = ' + d.json('?') +
      ', counters = ' + d.json('?') + ' WHERE id = 1',
    [JSON.stringify(after.meta), JSON.stringify(after.settings), JSON.stringify(after.counters)]
  );
  return { revision: await readRevision(q), removedImages: removedImages };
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
  const d = q.dialect;
  return q.query(
    'INSERT INTO email_outbox (id, to_email, subject, body, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ' +
      d.ts('?') + ', ' + d.ts('?') + ')',
    ['mail_' + crypto.randomUUID(), mail.to, mail.subject, mail.body, nowIso, nowIso]
  );
}

module.exports = { ensureState: ensureState, readRevision: readRevision, loadDb: loadDb, saveDb: saveDb, queueEmail: queueEmail };
