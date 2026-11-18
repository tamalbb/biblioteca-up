/* Ejecutor de pruebas en Node. No forma parte de la aplicación publicada:
   sirve para validar la lógica sin abrir el navegador.
   Uso: node pruebas/ejecutar.js */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const memory = new Map();

global.window = global;
global.addEventListener = function () {};
global.localStorage = {
  getItem: function (key) { return memory.has(key) ? memory.get(key) : null; },
  setItem: function (key, value) { memory.set(key, String(value)); },
  removeItem: function (key) { memory.delete(key); },
  clear: function () { memory.clear(); }
};

['helpers', 'data', 'store', 'images'].forEach(function (name) {
  const file = path.join(root, 'assets', 'js', 'core', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
});

['shared', 'auth', 'accounts', 'books', 'loans', 'catalog', 'reports', 'settings'].forEach(function (name) {
  const file = path.join(root, 'assets', 'js', 'core', 'services', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
});

require('./pruebas.js');

const results = global.BiblioTests.run();
let failed = 0;

results.forEach(function (item) {
  if (item.ok) {
    console.log('OK   ' + item.name);
  } else {
    failed++;
    console.log('FALLA ' + item.name);
    console.log('      ' + item.detail);
  }
});

console.log('');
console.log(results.length - failed + ' de ' + results.length + ' pruebas correctas.');
if (failed) process.exitCode = 1;
