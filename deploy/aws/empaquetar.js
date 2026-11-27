'use strict';

/* Crea releases/biblioteca.tar.gz con la versión confirmada en git. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const git = function (args, options) {
  return execFileSync('git', args, Object.assign({ cwd: root, encoding: 'utf8' }, options));
};

if (git(['status', '--porcelain']).trim()) {
  console.error('Hay cambios sin confirmar. Haz commit antes de empaquetar.');
  process.exit(1);
}

fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
const output = path.join('releases', 'biblioteca.tar.gz');
git(['archive', '--format=tar.gz', '-o', output, 'HEAD', 'index.html', 'package.json', 'package-lock.json',
  'assets', 'server', 'deploy/aws/biblioteca.service', ':(exclude)server/test']);
console.log('Paquete creado: ' + output + ' (' + git(['rev-parse', '--short', 'HEAD']).trim() + ')');
