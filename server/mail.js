'use strict';

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
const STALE_SENDING_MINUTES = 10;

/* SMTP_URL=ses envía con la API de Amazon SES usando el rol del servidor o de la tarea:
   no hay usuario ni clave SMTP que guardar (práctica 14). */
function createSesMailer(config, options) {
  const sdk = (options && options.sdk) || require('@aws-sdk/client-sesv2');
  const client = (options && options.client) || new sdk.SESv2Client({ region: config.awsRegion });
  return {
    send: function (mail) {
      return client.send(new sdk.SendEmailCommand({
        FromEmailAddress: config.mailFrom,
        Destination: { ToAddresses: [mail.to] },
        Content: {
          Simple: {
            Subject: { Data: mail.subject, Charset: 'UTF-8' },
            Body: { Text: { Data: mail.body, Charset: 'UTF-8' } }
          }
        }
      }));
    }
  };
}

function createMailer(config, logger, options) {
  if (config.smtpUrl === 'ses') return createSesMailer(config, options);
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

/* Cada servidor reserva correos distintos, así un mensaje no sale dos veces
   aunque varias instancias revisen la bandeja al mismo tiempo. */
function claimBatch(database, nowIso, staleIso) {
  return database.tx(async function (q) {
    const d = q.dialect;
    const rows = (await q.query(
      "SELECT id, to_email, subject, body, attempts FROM email_outbox WHERE (status = 'pending' AND next_attempt_at <= " + d.ts('?') +
        ") OR (status = 'sending' AND next_attempt_at <= " + d.ts('?') + ') ORDER BY created_at LIMIT ' + BATCH_SIZE + ' FOR UPDATE SKIP LOCKED',
      [nowIso, staleIso]
    )).rows;
    for (const row of rows) {
      row.attempts = Number(row.attempts) + 1;
      await q.query(
        "UPDATE email_outbox SET status = 'sending', attempts = ?, next_attempt_at = " + d.ts('?') + ' WHERE id = ?',
        [row.attempts, nowIso, row.id]
      );
    }
    return rows;
  });
}

async function deliverPending(database, mailer, now) {
  const d = database.dialect;
  const at = new Date(now());
  const nowIso = at.toISOString();
  const staleIso = new Date(at.getTime() - STALE_SENDING_MINUTES * 60000).toISOString();
  const batch = await claimBatch(database, nowIso, staleIso);

  let sent = 0;
  for (const row of batch) {
    try {
      await mailer.send({ to: row.to_email, subject: row.subject, body: row.body });
      // El contenido deja de conservarse una vez entregado.
      await database.query(
        "UPDATE email_outbox SET status = 'sent', sent_at = " + d.ts('?') + ", body = '', last_error = NULL WHERE id = ?",
        [nowIso, row.id]
      );
      sent++;
    } catch (err) {
      const retryAt = new Date(at.getTime() + row.attempts * row.attempts * 60000).toISOString();
      await database.query(
        'UPDATE email_outbox SET status = ?, next_attempt_at = ' + d.ts('?') + ', last_error = ? WHERE id = ?',
        [row.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', retryAt, String(err && err.message || err).slice(0, 300), row.id]
      );
    }
  }
  return sent;
}

module.exports = { createMailer: createMailer, createSesMailer: createSesMailer, deliverPending: deliverPending };
