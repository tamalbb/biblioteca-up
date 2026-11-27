'use strict';

/* Práctica 14 · Credenciales de la base leídas de AWS Secrets Manager en tiempo
   de ejecución. El secreto usa el formato de RDS:
   { "engine": "mysql", "host": "...", "port": 3306, "username": "...", "password": "...", "dbname": "biblioteca" }
   Nunca se escriben en disco ni en variables de entorno: el servidor las vuelve a
   leer cada pocos minutos y cuando MySQL rechaza la clave tras una rotación. */

function parseSecret(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (_err) {
    throw new Error('El secreto de la base no es JSON válido.');
  }
  const engine = String(data.engine || 'mysql').toLowerCase();
  if (engine !== 'mysql' && engine !== 'mariadb') {
    throw new Error('El secreto de la base debe ser de MySQL; motor recibido: ' + engine + '.');
  }
  const missing = ['host', 'username', 'password'].filter(function (key) { return !data[key]; });
  if (missing.length) throw new Error('Al secreto de la base le falta: ' + missing.join(', ') + '.');
  return {
    host: String(data.host),
    port: Number(data.port) || 3306,
    user: String(data.username),
    password: String(data.password),
    database: String(data.dbname || data.database || 'biblioteca')
  };
}

function createSecretLoader(options) {
  const secretId = options.secretId;
  let client = options.client;
  return async function loadCredentials() {
    if (!client) {
      const { SecretsManagerClient } = require('@aws-sdk/client-secrets-manager');
      // Sin llaves: en EC2 o ECS las credenciales salen del rol del servidor o de la tarea.
      client = new SecretsManagerClient({ region: options.region });
    }
    const { GetSecretValueCommand } = options.sdk || require('@aws-sdk/client-secrets-manager');
    const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
    if (!result.SecretString) throw new Error('El secreto ' + secretId + ' no tiene texto.');
    return parseSecret(result.SecretString);
  };
}

module.exports = { parseSecret: parseSecret, createSecretLoader: createSecretLoader };
