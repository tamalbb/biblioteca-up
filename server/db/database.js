'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATION_LOCK = 'biblioteca_migraciones';
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function columns(list) {
  return {
    names: list.map(function (item) { return item[0]; }).join(', '),
    values: list.map(function (item) { return item[1]; }).join(', ')
  };
}

/* Las consultas usan `?` y estas funciones cubren lo que cambia entre motores. */
const postgresDialect = {
  name: 'postgres',
  migrations: 'postgres',
  ts: function (param) { return param + '::text::timestamptz'; },
  date: function (param) { return param + '::text::date'; },
  json: function (param) { return param + '::text::jsonb'; },
  quote: function (name) { return '"' + name + '"'; },
  fromBase64: function (param) { return 'decode(' + param + "::text, 'base64')"; },
  toBase64: function (column) { return 'encode(' + column + ", 'base64')"; },
  insertIgnore: function (table, list) {
    const c = columns(list);
    return 'INSERT INTO ' + table + ' (' + c.names + ') VALUES (' + c.values + ') ON CONFLICT DO NOTHING';
  },
  upsert: function (table, list, key, updated) {
    const c = columns(list);
    return 'INSERT INTO ' + table + ' (' + c.names + ') VALUES (' + c.values + ') ON CONFLICT (' + key + ') DO UPDATE SET ' +
      updated.map(function (name) { return name + ' = EXCLUDED.' + name; }).join(', ');
  }
};

const mysqlDialect = {
  name: 'mysql',
  migrations: 'mysql',
  // Las fechas ISO en UTC tienen longitud fija y se comparan bien como texto.
  ts: function (param) { return param; },
  date: function (param) { return param; },
  json: function (param) { return 'CAST(' + param + ' AS JSON)'; },
  quote: function (name) { return '`' + name + '`'; },
  fromBase64: function (param) { return 'FROM_BASE64(' + param + ')'; },
  toBase64: function (column) { return 'TO_BASE64(' + column + ')'; },
  insertIgnore: function (table, list) {
    const c = columns(list);
    return 'INSERT IGNORE INTO ' + table + ' (' + c.names + ') VALUES (' + c.values + ')';
  },
  upsert: function (table, list, key, updated) {
    const c = columns(list);
    return 'INSERT INTO ' + table + ' (' + c.names + ') VALUES (' + c.values + ') AS nuevo ON DUPLICATE KEY UPDATE ' +
      updated.map(function (name) { return name + ' = nuevo.' + name; }).join(', ');
  }
};

function toPostgresParams(sql) {
  let index = 0;
  return sql.replace(/\?/g, function () { index++; return '$' + index; });
}

function createPostgres(config) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: config.databaseUrl,
    // "true" verifica el certificado; "no-verify" solo si el proveedor lo exige.
    ssl: config.databaseSsl === 'true' ? true : config.databaseSsl === 'no-verify' ? { rejectUnauthorized: false } : undefined,
    max: 10
  });
  function bind(target) {
    return {
      dialect: postgresDialect,
      query: function (sql, params) { return target.query(toPostgresParams(sql), params); },
      exec: function (sql) { return target.query(sql); }
    };
  }
  async function tx(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(bind(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(function () {});
      throw err;
    } finally {
      client.release();
    }
  }
  return Object.assign(bind(pool), {
    tx: tx,
    withMigrationLock: function (fn) {
      return tx(async function (q) {
        await q.query("SELECT pg_advisory_xact_lock(hashtext('" + MIGRATION_LOCK + "'))");
        return fn(q);
      });
    },
    close: function () { return pool.end(); }
  });
}

async function createPglite(dataDir) {
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch (_err) {
    // En la imagen de contenedor no se instala PGlite: ahí la base siempre es MySQL.
    throw new Error('Sin DATABASE_URL ni DB_SECRET_ID se necesita PGlite, que solo se instala en desarrollo.');
  }
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir || undefined);
  function bind(target) {
    return {
      dialect: postgresDialect,
      query: function (sql, params) { return target.query(toPostgresParams(sql), params); },
      exec: function (sql) { return target.exec(sql); }
    };
  }
  function tx(fn) {
    return db.transaction(function (raw) { return fn(bind(raw)); });
  }
  return Object.assign(bind(db), {
    tx: tx,
    withMigrationLock: tx,
    close: function () { return db.close(); }
  });
}

function mysqlSsl(mode) {
  if (mode === 'rds') return 'Amazon RDS';
  if (mode === 'true') return { rejectUnauthorized: true };
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  return undefined;
}

function credentialsFromUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  return {
    host: url.hostname,
    port: Number(url.port) || 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1)
  };
}

// Errores al abrir una conexión: la sentencia todavía no se envió, así que es
// seguro volver a leer las credenciales y reintentar una vez.
const RECONNECT_CODES = new Set(['ER_ACCESS_DENIED_ERROR', 'ENOTFOUND', 'ECONNREFUSED', 'EHOSTUNREACH']);
const OLD_POOL_GRACE_MS = 30000;

function isReconnectError(err) {
  return !!err && (RECONNECT_CODES.has(err.code) || err.errno === 1045);
}

/* options.loadCredentials permite leer usuario, clave y servidor de Secrets
   Manager (práctica 14). Si cambian (rotación o restauración de la práctica 15),
   se crea un pool nuevo y el anterior se cierra 30 segundos después, al terminar
   sus consultas en curso. */
function createMysql(config, options) {
  const opts = options || {};
  const mysql = opts.mysql || require('mysql2/promise');
  const loadCredentials = opts.loadCredentials || function () {
    return Promise.resolve(credentialsFromUrl(config.databaseUrl));
  };
  const log = opts.logger || console;
  let current = null;
  let loading = null;

  function newPool(credentials) {
    return mysql.createPool(Object.assign({}, credentials, {
      ssl: mysqlSsl(config.databaseSsl),
      charset: 'utf8mb4',
      timezone: 'Z',
      connectionLimit: config.databasePoolSize || 5,
      supportBigNumbers: true,
      bigNumberStrings: true,
      stringifyObjects: true
    }));
  }

  function ensurePool(force) {
    if (current && !force) return Promise.resolve(current.pool);
    if (loading) return loading;
    loading = (async function () {
      try {
        const credentials = await loadCredentials();
        const key = JSON.stringify(credentials);
        if (current && current.key === key) return current.pool;
        const previous = current;
        current = { pool: newPool(credentials), key: key };
        if (previous) {
          log.info && log.info('Credenciales de la base actualizadas; se abrió un pool nuevo.');
          setTimeout(function () { previous.pool.end().catch(function () {}); }, OLD_POOL_GRACE_MS).unref();
        }
        return current.pool;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  async function withPool(fn) {
    const active = await ensurePool(false);
    try {
      return await fn(active);
    } catch (err) {
      if (!isReconnectError(err)) throw err;
      return fn(await ensurePool(true));
    }
  }

  // Objeto con la misma forma que un pool de mysql2, siempre sobre el pool vigente.
  const pool = {
    query: function (sql, params) { return withPool(function (p) { return p.query(sql, params); }); },
    getConnection: function () { return withPool(function (p) { return p.getConnection(); }); }
  };

  let refreshTimer = null;
  if (opts.refreshMinutes > 0) {
    refreshTimer = setInterval(function () {
      ensurePool(true).catch(function (err) {
        log.error && log.error('No se pudo releer el secreto de la base: ' + err.message);
      });
    }, opts.refreshMinutes * 60000);
    refreshTimer.unref();
  }

  function bind(target) {
    return {
      dialect: mysqlDialect,
      query: async function (sql, params) {
        const result = await target.query(sql, params);
        return { rows: Array.isArray(result[0]) ? result[0] : [], affectedRows: result[0].affectedRows };
      },
      // MySQL ejecuta una sentencia por llamada; las migraciones separan con «;» al final de línea.
      exec: async function (sql) {
        const statements = sql.replace(/^\s*--.*$/gm, '').split(/;\s*(?:\r?\n|$)/)
          .map(function (item) { return item.trim(); }).filter(Boolean);
        for (const statement of statements) await target.query(statement);
      }
    };
  }
  async function tx(fn) {
    const connection = await pool.getConnection();
    try {
      await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await connection.beginTransaction();
      const result = await fn(bind(connection));
      await connection.commit();
      return result;
    } catch (err) {
      await connection.rollback().catch(function () {});
      throw err;
    } finally {
      connection.release();
    }
  }
  return Object.assign(bind(pool), {
    tx: tx,
    // Los cambios de esquema no son transaccionales en MySQL: el bloqueo evita
    // que dos servidores los apliquen a la vez al arrancar.
    withMigrationLock: async function (fn) {
      const connection = await pool.getConnection();
      try {
        const [rows] = await connection.query('SELECT GET_LOCK(?, 120) AS locked', [MIGRATION_LOCK]);
        if (Number(rows[0].locked) !== 1) throw new Error('No se obtuvo el bloqueo de migraciones.');
        return await fn(bind(connection));
      } finally {
        await connection.query('SELECT RELEASE_LOCK(?)', [MIGRATION_LOCK]).catch(function () {});
        connection.release();
      }
    },
    close: async function () {
      if (refreshTimer) clearInterval(refreshTimer);
      if (loading) await loading.catch(function () {});
      if (current) await current.pool.end();
    }
  });
}

async function openDatabase(config) {
  if (config.dbSecretId) {
    const { createSecretLoader } = require('./secret');
    const database = createMysql(config, {
      loadCredentials: createSecretLoader({ secretId: config.dbSecretId, region: config.awsRegion }),
      refreshMinutes: config.dbSecretRefreshMinutes
    });
    // Falla al arrancar si el secreto no se puede leer, en lugar de en la primera consulta.
    await database.query('SELECT 1');
    return database;
  }
  if (!config.databaseUrl) return createPglite(config.localDataDir);
  const protocol = new URL(config.databaseUrl).protocol;
  return protocol === 'mysql:' ? createMysql(config) : createPostgres(config);
}

async function migrate(database) {
  const directory = path.join(MIGRATIONS_DIR, database.dialect.migrations);
  const files = fs.readdirSync(directory).filter(function (name) { return name.endsWith('.sql'); }).sort();
  await database.withMigrationLock(async function (q) {
    await q.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY)');
    const applied = new Set((await q.query('SELECT name FROM schema_migrations')).rows.map(function (row) { return row.name; }));
    for (const name of files) {
      if (applied.has(name)) continue;
      await q.exec(fs.readFileSync(path.join(directory, name), 'utf8'));
      await q.query('INSERT INTO schema_migrations (name) VALUES (?)', [name]);
    }
  });
}

module.exports = {
  openDatabase: openDatabase,
  createMysql: createMysql,
  createPglite: createPglite,
  migrate: migrate,
  mysqlDialect: mysqlDialect,
  postgresDialect: postgresDialect,
  toPostgresParams: toPostgresParams
};
