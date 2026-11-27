'use strict';

const repository = require('./repository');

/* Punto único de acceso a los datos. Las escrituras se serializan bloqueando la
   fila de estado, de modo que dos peticiones nunca deciden sobre la misma
   disponibilidad, aunque el balanceador las envíe a servidores distintos. */
function createEngine(database, core, now, images, logger) {
  let cache = null;

  function nowIso() {
    return new Date(now()).toISOString();
  }

  async function snapshot(q) {
    const revision = await repository.readRevision(q);
    if (!cache || cache.revision !== revision) {
      cache = { revision: revision, db: core.freezeHistory(await repository.loadDb(q)) };
    }
    return cache;
  }

  async function initialize() {
    const empty = core.run(null, null, function (api) { return api.B.data.createEmptyDb(); }).result;
    await database.tx(function (q) { return repository.ensureState(q, empty); });
  }

  async function read(actorId, fn) {
    const current = await snapshot(database);
    const outcome = core.run(current.db, actorId, fn);
    if (outcome.error) throw outcome.error;
    return { result: outcome.result, revision: current.revision };
  }

  /* Los errores de negocio (AppError) no deshacen lo ya confirmado por la
     operación: un intento de acceso fallido debe quedar contado. */
  async function write(actorId, fn, options) {
    const opts = options || {};
    let next = null;
    let removedImages = [];
    const outcome = await database.tx(async function (q) {
      await q.query('SELECT id FROM app_state WHERE id = 1 FOR UPDATE');
      const current = await snapshot(q);
      const prepared = opts.prepare ? await opts.prepare(q) : undefined;
      const run = core.run(current.db, actorId, function (api) { return fn(api, prepared); });
      if (run.error && run.error.name !== 'AppError') throw run.error;
      let revision = current.revision;
      if (run.dirty) {
        const saved = await repository.saveDb(q, current.db, run.db, nowIso(), images);
        revision = saved.revision;
        removedImages = saved.removedImages;
        next = { revision: revision, db: run.db };
      }
      if (!run.error && opts.after) await opts.after(q, run.result, prepared);
      return { result: run.result, error: run.error, revision: revision };
    });
    if (next) cache = next;
    // Se borran después de confirmar: si algo falla antes, la imagen sigue existiendo.
    for (const key of removedImages) {
      await images.remove(key).catch(function (err) {
        if (logger) logger.warn({ err: err, key: key }, 'No se pudo borrar una imagen');
      });
    }
    if (outcome.error) throw outcome.error;
    return { result: outcome.result, revision: outcome.revision };
  }

  return { initialize: initialize, read: read, write: write, nowIso: nowIso };
}

module.exports = { createEngine: createEngine };
