'use strict';

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
const STALE_SENDING_MINUTES = 10;

function createMailer(config, logger) {
  if (config.smtpUrl) {
    const transport = require('nodemailer').createTransport(config.smtpUrl);
    return {
      send: function (mail) {
        return transport.sendMail({ from: config.mailFrom, to: mail.to, subject: mail.subject, text: mail.body });
      }
    };
  }
  return {
    // Solo en desarrollo: en producción SMTP_URL es obligatoria.
    send: async function (mail) {
      logger.info('Correo de desarrollo para %s: %s\n%s', mail.to, mail.subject, mail.body);
    }
  };
}

/* Los correos se registran en la misma transacción que el cambio que los
   origina y se envían después, con reintentos si el proveedor falla. */
async function deliverPending(database, mailer, now) {
  const at = new Date(now());
  const nowIso = at.toISOString();
  const staleIso = new Date(at.getTime() - STALE_SENDING_MINUTES * 60000).toISOString();
  const batch = (await database.query(
    `UPDATE email_outbox SET status = 'sending', attempts = attempts + 1, next_attempt_at = $1::text::timestamptz
     WHERE id IN (
       SELECT id FROM email_outbox
       WHERE (status = 'pending' AND next_attempt_at <= $1::text::timestamptz)
          OR (status = 'sending' AND next_attempt_at <= $2::text::timestamptz)
       ORDER BY created_at LIMIT $3 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, to_email, subject, body, attempts`,
    [nowIso, staleIso, BATCH_SIZE]
  )).rows;

  let sent = 0;
  for (const row of batch) {
    try {
      await mailer.send({ to: row.to_email, subject: row.subject, body: row.body });
      // El contenido deja de conservarse una vez entregado.
      await database.query(
        `UPDATE email_outbox SET status = 'sent', sent_at = $2::text::timestamptz, body = '', last_error = NULL WHERE id = $1`,
        [row.id, nowIso]
      );
      sent++;
    } catch (err) {
      const attempts = Number(row.attempts);
      const retryAt = new Date(at.getTime() + attempts * attempts * 60000).toISOString();
      await database.query(
        `UPDATE email_outbox SET status = $2, next_attempt_at = $3::text::timestamptz, last_error = $4 WHERE id = $1`,
        [row.id, attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', retryAt, String(err && err.message || err).slice(0, 300)]
      );
    }
  }
  return sent;
}

module.exports = { createMailer: createMailer, deliverPending: deliverPending };
