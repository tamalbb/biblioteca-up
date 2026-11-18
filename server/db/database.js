'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATION_LOCK = 727000;
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

/* Ambos adaptadores ofrecen la misma interfaz:
   query(sql, params), exec(sql), tx(fn) y close(). */
function createPostgres(config) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: config.databaseUrl,
    // "true" verifica el certificado; "no-verify" solo si el proveedor lo exige.
    ssl: config.databaseSsl === 'true' ? true : config.databaseSsl === 'no-verify' ? { rejectUnauthorized: false } : undefined,
    max: 10
  });
  return {
    query: function (sql, params) { return pool.query(sql, params); },
    exec: function (sql) { return pool.query(sql); },
    tx: async function (fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: function (sql, params) { return client.query(sql, params); },
          exec: function (sql) { return client.query(sql); }
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(function () {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: function () { return pool.end(); }
  };
}

async function createPglite(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir || undefined);
  return {
    query: function (sql, params) { return db.query(sql, params); },
    exec: function (sql) { return db.exec(sql); },
    tx: function (fn) {
      return db.transaction(function (tx) {
        return fn({
          query: function (sql, params) { return tx.query(sql, params); },
          exec: function (sql) { return tx.exec(sql); }
        });
      });
    },
    close: function () { return db.close(); }
  };
}

function openDatabase(config) {
  return config.databaseUrl ? Promise.resolve(createPostgres(config)) : createPglite(config.localDataDir);
}

async function migrate(database) {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter(function (name) { return name.endsWith('.sql'); }).sort();
  await database.tx(async function (q) {
    await q.query('SELECT pg_advisory_xact_lock($1::bigint)', [MIGRATION_LOCK]);
    await q.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const applied = new Set((await q.query('SELECT name FROM schema_migrations')).rows.map(function (row) { return row.name; }));
    for (const name of files) {
      if (applied.has(name)) continue;
      await q.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
      await q.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
  });
}

module.exports = { openDatabase: openDatabase, createPglite: createPglite, migrate: migrate };
