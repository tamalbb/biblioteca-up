'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function loadEnvFile(env) {
  const file = path.join(ROOT, '.env');
  if (env !== process.env || !fs.existsSync(file)) return;
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(function (line) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && env[match[1]] === undefined) env[match[1]] = match[2];
  });
}

function loadConfig(env) {
  const source = env || process.env;
  loadEnvFile(source);
  const production = source.NODE_ENV === 'production';
  const appUrl = String(source.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const timezone = source.APP_TIMEZONE || 'America/Mazatlan';
  // El día de préstamo debe ser el de la biblioteca, no el del servidor.
  process.env.TZ = timezone;

  const config = {
    production: production,
    port: Number(source.PORT) || 3000,
    host: source.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    appUrl: appUrl,
    appOrigin: new URL(appUrl).origin,
    timezone: timezone,
    databaseUrl: source.DATABASE_URL || '',
    databaseSsl: source.DATABASE_SSL || '',
    localDataDir: source.LOCAL_DATA_DIR || path.join(ROOT, '.data', 'postgres'),
    setupToken: source.SETUP_TOKEN || '',
    smtpUrl: source.SMTP_URL || '',
    mailFrom: source.MAIL_FROM || 'Biblioteca <no-responder@localhost>',
    trustProxy: Number(source.TRUST_PROXY) || false,
    cookieSecure: appUrl.startsWith('https://'),
    logLevel: source.LOG_LEVEL || 'info',
    sessionIdleHours: 12,
    sessionMaxDays: 30,
    passwordResetMinutes: 60,
    scryptCost: 32768,
    // Por sesión. El acceso se limita por dirección, compartida en una red escolar.
    globalRateLimit: 300,
    authRateLimit: 60,
    sweepEveryMinutes: 60,
    mailEveryMinutes: 1
  };

  if (production) {
    const missing = [];
    if (!config.databaseUrl) missing.push('DATABASE_URL');
    if (!config.setupToken) missing.push('SETUP_TOKEN');
    if (!config.smtpUrl) missing.push('SMTP_URL');
    if (!source.MAIL_FROM) missing.push('MAIL_FROM');
    if (!source.APP_URL) missing.push('APP_URL');
    if (missing.length) throw new Error('Faltan variables de entorno: ' + missing.join(', '));
    if (!config.cookieSecure) throw new Error('APP_URL debe usar https en producción.');
  }
  return config;
}

module.exports = { loadConfig: loadConfig };
