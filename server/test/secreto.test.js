'use strict';

/* Práctica 14 · La app sigue funcionando cuando se rota la clave de la base o
   cuando la práctica 15 la apunta a una instancia restaurada, sin reiniciar. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { createMysql } = require('../db/database');
const { parseSecret, createSecretLoader } = require('../db/secret');

/* Servidor MySQL simulado: acepta una sola clave y un solo host a la vez. */
function fakeMysql(server) {
  return {
    pools: [],
    createPool: function (options) {
      const pool = {
        options: options,
        ended: false,
        query: async function (sql) {
          if (options.host !== server.host) {
            const err = new Error('getaddrinfo ENOTFOUND ' + options.host);
            err.code = 'ENOTFOUND';
            throw err;
          }
          if (options.password !== server.password) {
            const err = new Error("Access denied for user '" + options.user + "'");
            err.code = 'ER_ACCESS_DENIED_ERROR';
            err.errno = 1045;
            throw err;
          }
          server.queries.push({ sql: sql, host: options.host });
          return [[{ ok: 1 }]];
        },
        getConnection: async function () {
          await pool.query('SELECT 1');
          return {
            query: pool.query,
            beginTransaction: async function () {},
            commit: async function () {},
            rollback: async function () {},
            release: function () {}
          };
        },
        end: async function () { pool.ended = true; }
      };
      this.pools.push(pool);
      return pool;
    }
  };
}

function setup() {
  const server = { host: 'biblioteca-db.local', password: 'clave-1', queries: [] };
  const secret = { host: 'biblioteca-db.local', password: 'clave-1' };
  const mysql = fakeMysql(server);
  let reads = 0;
  const database = createMysql({ databaseSsl: 'rds' }, {
    mysql: mysql,
    logger: { info: function () {}, error: function () {} },
    loadCredentials: async function () {
      reads++;
      return { host: secret.host, port: 3306, user: 'biblioteca_app', password: secret.password, database: 'biblioteca' };
    }
  });
  return { server: server, secret: secret, mysql: mysql, database: database, reads: function () { return reads; } };
}

test('lee el secreto una vez y reutiliza el pool', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  await t.database.query('SELECT 2');
  assert.equal(t.reads(), 1);
  assert.equal(t.mysql.pools.length, 1);
  assert.equal(t.mysql.pools[0].options.ssl, 'Amazon RDS');
});

test('tras rotar la clave relee el secreto y reintenta sin error para el usuario', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  // Secrets Manager rota: cambia la clave en MySQL y en el secreto.
  t.server.password = 'clave-2';
  t.secret.password = 'clave-2';
  const result = await t.database.query('SELECT 2');
  assert.deepEqual(result.rows, [{ ok: 1 }]);
  assert.equal(t.mysql.pools.length, 2);
  assert.equal(t.mysql.pools[1].options.password, 'clave-2');
});

test('las transacciones también se recuperan tras la rotación', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  t.server.password = 'clave-3';
  t.secret.password = 'clave-3';
  const value = await t.database.tx(async function (q) { await q.query('UPDATE x'); return 'hecho'; });
  assert.equal(value, 'hecho');
});

test('al restaurar la base (práctica 15) basta con cambiar el host en el secreto', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  t.server.host = 'biblioteca-db-restaurada.local';
  t.secret.host = 'biblioteca-db-restaurada.local';
  await t.database.query('SELECT 2');
  assert.equal(t.server.queries.at(-1).host, 'biblioteca-db-restaurada.local');
});

test('si la clave del secreto también es incorrecta, el error llega a quien consulta', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  t.server.password = 'clave-nueva';
  await assert.rejects(t.database.query('SELECT 2'), { code: 'ER_ACCESS_DENIED_ERROR' });
});

test('otros errores de SQL no provocan relectura del secreto', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  t.mysql.pools[0].query = async function () { const err = new Error('sintaxis'); err.code = 'ER_PARSE_ERROR'; throw err; };
  await assert.rejects(t.database.query('SELEC'), { code: 'ER_PARSE_ERROR' });
  assert.equal(t.reads(), 1);
});

test('close cierra el pool vigente', async function () {
  const t = setup();
  await t.database.query('SELECT 1');
  await t.database.close();
  assert.equal(t.mysql.pools[0].ended, true);
});

test('parseSecret acepta el formato de RDS y rechaza otros motores', function () {
  const parsed = parseSecret(JSON.stringify({
    engine: 'mysql', host: 'h', port: 3306, username: 'u', password: 'p', dbname: 'biblioteca'
  }));
  assert.deepEqual(parsed, { host: 'h', port: 3306, user: 'u', password: 'p', database: 'biblioteca' });
  assert.throws(function () { parseSecret('{"engine":"postgres","host":"h","username":"u","password":"p"}'); }, /MySQL/);
  assert.throws(function () { parseSecret('{"engine":"mysql","host":"h"}'); }, /username, password/);
  assert.throws(function () { parseSecret('no es json'); }, /JSON/);
});

test('createSecretLoader pide el secreto indicado a Secrets Manager', async function () {
  const asked = [];
  class GetSecretValueCommand { constructor(input) { this.input = input; } }
  const client = {
    send: async function (command) {
      asked.push(command.input.SecretId);
      return { SecretString: JSON.stringify({ engine: 'mysql', host: 'h', username: 'u', password: 'p' }) };
    }
  };
  const load = createSecretLoader({ secretId: 'biblioteca/db', client: client, sdk: { GetSecretValueCommand: GetSecretValueCommand } });
  const credentials = await load();
  assert.deepEqual(asked, ['biblioteca/db']);
  assert.equal(credentials.database, 'biblioteca');
});
