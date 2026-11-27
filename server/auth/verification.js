'use strict';

const { queueEmail } = require('../domain/repository');
const { newToken, hashToken } = require('./sessions');

const VALID_HOURS = 24;
const RESEND_AFTER_SECONDS = 60;

function createVerification(config, now) {
  function iso(ms) { return new Date(ms).toISOString(); }

  // Cada envío reemplaza el enlace anterior y queda ligado a ese correo.
  async function issue(q, user) {
    const d = q.dialect;
    const token = newToken();
    const at = now();
    await q.query('DELETE FROM email_verifications WHERE user_id = ?', [user.id]);
    await q.query(
      'INSERT INTO email_verifications (token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ' +
        d.ts('?') + ', ' + d.ts('?') + ')',
      [hashToken(token), user.id, user.email, iso(at), iso(at + VALID_HOURS * 3600000)]
    );
    await queueEmail(q, {
      to: user.email,
      subject: 'Confirma tu correo | ' + user.library,
      body: 'Hola, ' + user.name + ':\n\nConfirma tu correo con este enlace para poder solicitar préstamos. Vence en ' +
        VALID_HOURS + ' horas:\n\n' + config.appUrl + '/#/verificar?token=' + token +
        '\n\nSi no creaste esta cuenta, ignora este mensaje.'
    }, iso(at));
  }

  async function find(q, token) {
    const result = await q.query(
      'SELECT user_id, email FROM email_verifications WHERE token_hash = ? AND expires_at > ' + q.dialect.ts('?'),
      [hashToken(token), iso(now())]
    );
    return result.rows[0] || null;
  }

  function consume(q, userId) {
    return q.query('DELETE FROM email_verifications WHERE user_id = ?', [userId]);
  }

  async function recentlySent(q, userId) {
    const result = await q.query(
      'SELECT 1 AS found FROM email_verifications WHERE user_id = ? AND created_at > ' + q.dialect.ts('?'),
      [userId, iso(now() - RESEND_AFTER_SECONDS * 1000)]
    );
    return result.rows.length > 0;
  }

  return { issue: issue, find: find, consume: consume, recentlySent: recentlySent };
}

module.exports = { createVerification: createVerification };
