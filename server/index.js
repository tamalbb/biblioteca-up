'use strict';

const { loadConfig } = require('./config');

async function main() {
  // La configuración fija la zona horaria antes de cargar las reglas.
  const config = loadConfig();
  const { openDatabase } = require('./db/database');
  const { createContext, buildApp } = require('./app');
  const { createMailer } = require('./mail');
  const { startJobs } = require('./jobs');

  const database = await openDatabase(config);
  const pendingMailer = { send: function (mail) { return realMailer.send(mail); } };
  const ctx = await createContext({ config: config, database: database, mailer: pendingMailer });
  const app = await buildApp(ctx);
  const realMailer = createMailer(config, app.log);
  const stopJobs = startJobs(ctx, app.log);

  async function shutdown() {
    stopJobs();
    await app.close();
    await database.close();
    process.exit(0);
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  await app.listen({ port: config.port, host: config.host });
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
