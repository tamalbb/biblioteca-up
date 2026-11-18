'use strict';

const crypto = require('crypto');

const HOUR_MS = 3600000;
const TOUCH_EVERY_MINUTES = 5;

function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// En la base solo se guarda el hash: una filtración no entrega sesiones ni enlaces.
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function createSessions(config, now) {
  function iso(ms) { return new Date(ms).toISOString(); }

  async function create(q, userId) {
    const token = newToken();
    const at = now();
    await q.query(
      `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, idle_expires_at, expires_at)
       VALUES ($1, $2, $3::text::timestamptz, $3::text::timestamptz, $4::text::timestamptz, $5::text::timestamptz)`,
      [hashToken(token), userId, iso(at), iso(at + config.sessionIdleHours * HOUR_MS), iso(at + config.sessionMaxDays * 24 * HOUR_MS)]
    );
    return token;
  }

  async function resolve(database, token) {
    if (!token) return null;
    const hash = hashToken(token);
    const at = now();
    const found = await database.query(
      `SELECT user_id FROM sessions
       WHERE token_hash = $1 AND expires_at > $2::text::timestamptz AND idle_expires_at > $2::text::timestamptz`,
      [hash, iso(at)]
    );
    if (!found.rows.length) return null;
    await database.query(
      `UPDATE sessions SET last_seen_at = $2::text::timestamptz, idle_expires_at = $3::text::timestamptz
       WHERE token_hash = $1 AND last_seen_at < $4::text::timestamptz`,
      [hash, iso(at), iso(at + config.sessionIdleHours * HOUR_MS), iso(at - TOUCH_EVERY_MINUTES * 60000)]
    );
    return found.rows[0].user_id;
  }

  function revoke(q, token) {
    return q.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }

  function revokeForUser(q, userId, exceptToken) {
    return q.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, exceptToken ? hashToken(exceptToken) : '']);
  }

  return { create: create, resolve: resolve, revoke: revoke, revokeForUser: revokeForUser };
}

module.exports = { createSessions: createSessions, newToken: newToken, hashToken: hashToken };
