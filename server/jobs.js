'use strict';

const { deliverPending } = require('./mail');

const OUTBOX_RETENTION_DAYS = 30;

async function runMaintenance(ctx) {
  const swept = await ctx.engine.write(null, function (api) { return api.S.sweep(); });
  const d = ctx.database.dialect;
  const nowIso = ctx.engine.nowIso();
  const cutoff = new Date(ctx.now() - OUTBOX_RETENTION_DAYS * 86400000).toISOString();
  await ctx.database.query(
    'DELETE FROM sessions WHERE expires_at <= ' + d.ts('?') + ' OR idle_expires_at <= ' + d.ts('?'), [nowIso, nowIso]);
  await ctx.database.query('DELETE FROM password_resets WHERE expires_at <= ' + d.ts('?'), [nowIso]);
  await ctx.database.query('DELETE FROM email_verifications WHERE expires_at <= ' + d.ts('?'), [nowIso]);
  await ctx.database.query("DELETE FROM email_outbox WHERE status = 'sent' AND sent_at <= " + d.ts('?'), [cutoff]);
  return swept.result;
}

function startJobs(ctx, logger) {
  function guarded(name, fn) {
    let running = false;
    return async function () {
      if (running) return;
      running = true;
      try {
        await fn();
      } catch (err) {
        logger.error({ err: err }, 'Falló la tarea programada: ' + name);
      } finally {
        running = false;
      }
    };
  }
  const maintenance = guarded('revisión de préstamos', function () { return runMaintenance(ctx); });
  const mail = guarded('envío de correos', function () { return deliverPending(ctx.database, ctx.mailer, ctx.now); });
  const timers = [
    setInterval(maintenance, ctx.config.sweepEveryMinutes * 60000),
    setInterval(mail, ctx.config.mailEveryMinutes * 60000)
  ];
  maintenance();
  mail();
  return function stop() { timers.forEach(clearInterval); };
}

module.exports = { runMaintenance: runMaintenance, startJobs: startJobs };
