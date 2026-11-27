'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMailer } = require('../mail');

test('SMTP_URL=ses envía con la API de SES y el remitente configurado', async function () {
  const enviados = [];
  class SendEmailCommand { constructor(input) { this.input = input; } }
  const client = { send: async function (cmd) { enviados.push(cmd.input); return { MessageId: '1' }; } };
  const mailer = createMailer(
    { smtpUrl: 'ses', mailFrom: 'Biblioteca <biblioteca@ejemplo.mx>', awsRegion: 'us-east-2' },
    console,
    { client: client, sdk: { SendEmailCommand: SendEmailCommand } }
  );
  await mailer.send({ to: 'alumno@uas.edu.mx', subject: 'Aviso', body: 'Tu préstamo vence mañana.' });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].FromEmailAddress, 'Biblioteca <biblioteca@ejemplo.mx>');
  assert.deepEqual(enviados[0].Destination.ToAddresses, ['alumno@uas.edu.mx']);
  assert.equal(enviados[0].Content.Simple.Body.Text.Data, 'Tu préstamo vence mañana.');
});
