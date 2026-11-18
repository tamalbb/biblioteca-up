/* Utilidades comunes: fechas, validaciones, imágenes, formato.
   Se cargan como script clásico para que la aplicación funcione también
   al abrir index.html directamente desde el disco. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};

  const DAY_MS = 86400000;
  const clock = { now: function () { return new Date(); } };

  function now() {
    return clock.now();
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toISODate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function fromISODate(iso) {
    if (!iso || typeof iso !== 'string') return null;
    const parts = iso.slice(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return isNaN(d.getTime()) ? null : d;
  }

  function todayISO() {
    return toISODate(now());
  }

  function isValidISODate(iso) {
    const d = fromISODate(iso);
    return !!d && toISODate(d) === iso;
  }

  function addDays(iso, days) {
    const d = fromISODate(iso);
    if (!d) return null;
    d.setDate(d.getDate() + days);
    return toISODate(d);
  }

  function daysBetween(fromISO, toISOValue) {
    const a = fromISODate(fromISO);
    const b = fromISODate(toISOValue);
    if (!a || !b) return 0;
    // Se comparan en UTC para que los cambios de horario no alteren el resultado.
    const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((ub - ua) / DAY_MS);
  }

  function formatDate(iso, options) {
    if (!iso) return '—';
    const d = fromISODate(iso);
    if (!d) return '—';
    const full = options && options.long;
    return d.toLocaleDateString('es-MX', full
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatDateTime(timestamp) {
    if (!timestamp) return '—';
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
      + ', ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  }

  // Fecha local (AAAA-MM-DD) de una marca de tiempo ISO. Evita el desfase de
  // un día que aparece al recortar la cadena UTC en zonas como UTC-7.
  function localDateOf(timestamp) {
    if (!timestamp) return null;
    const d = new Date(timestamp);
    return isNaN(d.getTime()) ? null : toISODate(d);
  }

  function nowISO() {
    return now().toISOString();
  }

  function relativeTime(timestamp) {
    const diff = now().getTime() - new Date(timestamp).getTime();
    if (isNaN(diff)) return '';
    const min = Math.round(diff / 60000);
    if (min < 1) return 'Ahora mismo';
    if (min < 60) return 'Hace ' + min + ' min';
    const hours = Math.round(min / 60);
    if (hours < 24) return 'Hace ' + hours + ' h';
    const days = Math.round(hours / 24);
    if (days === 1) return 'Ayer';
    if (days < 30) return 'Hace ' + days + ' días';
    return formatDate(toISODate(new Date(timestamp)));
  }

  function normalize(text) {
    return String(text == null ? '' : text)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function matches(query, fields) {
    const q = normalize(query);
    if (!q) return true;
    const haystack = normalize(fields.filter(Boolean).join(' '));
    return q.split(/\s+/).every(function (token) {
      return haystack.indexOf(token) >= 0;
    });
  }

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
  const MATRICULA_RE = /^[A-Za-z0-9][A-Za-z0-9-]{4,15}$/;
  const PHONE_RE = /^[0-9+()\s-]{10,18}$/;

  function isValidEmail(value) {
    return EMAIL_RE.test(String(value || '').trim());
  }

  function isValidMatricula(value) {
    return MATRICULA_RE.test(String(value || '').trim());
  }

  function isValidPhone(value) {
    return PHONE_RE.test(String(value || '').trim());
  }

  function passwordProblem(value) {
    const pass = String(value || '');
    if (pass.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
    if (!/[A-Za-z]/.test(pass) || !/\d/.test(pass)) {
      return 'La contraseña debe combinar letras y números.';
    }
    return '';
  }

  // Hash heredado (versiones 2.0 y anteriores). Se conserva únicamente para
  // verificar cuentas antiguas; al iniciar sesión se migran a PBKDF2.
  function legacyHash(password, salt) {
    const input = String(salt || '') + '::' + String(password || '');
    let h1 = 0x811c9dc5;
    let h2 = 0x1000193;
    let h3 = 0x9e3779b9;
    let h4 = 0x85ebca6b;
    for (let i = 0; i < input.length; i++) {
      const c = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
      h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35);
      h4 = Math.imul(h4 ^ (c + 0x9e37), 0x27d4eb2f);
    }
    const hex = function (n) { return (n >>> 0).toString(16).padStart(8, '0'); };
    return hex(h1) + hex(h2) + hex(h3) + hex(h4);
  }

  /* SHA-256 y PBKDF2-HMAC-SHA256 síncronos. Se implementan aquí porque
     crypto.subtle es asíncrono y no está disponible en todos los contextos
     en los que se abre la aplicación (por ejemplo, desde el disco). */
  const SHA_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const SHA_W = new Uint32Array(64);

  function sha256(bytes) {
    const length = bytes.length;
    const total = ((length + 9 + 63) >> 6) << 6;
    const data = new Uint8Array(total);
    data.set(bytes);
    data[length] = 0x80;
    const view = new DataView(data.buffer);
    view.setUint32(total - 8, Math.floor(length / 0x20000000));
    view.setUint32(total - 4, (length << 3) >>> 0);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = SHA_W;
    for (let offset = 0; offset < total; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15];
        const y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach(function (value, i) { outView.setUint32(i * 4, value >>> 0); });
    return out;
  }

  function utf8(text) {
    const encoded = unescape(encodeURIComponent(String(text)));
    const bytes = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) bytes[i] = encoded.charCodeAt(i);
    return bytes;
  }

  function toHex(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function concatBytes(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  }

  function hmacSha256(key, message) {
    let k = key.length > 64 ? sha256(key) : key;
    const inner = new Uint8Array(64);
    const outer = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      const byte = i < k.length ? k[i] : 0;
      inner[i] = byte ^ 0x36;
      outer[i] = byte ^ 0x5c;
    }
    return sha256(concatBytes(outer, sha256(concatBytes(inner, message))));
  }

  const PASSWORD_ALGORITHM = 'pbkdf2-sha256';
  const PASSWORD_ITERATIONS = 10000;

  function pbkdf2(password, salt, iterations) {
    const key = utf8(password);
    let block = hmacSha256(key, concatBytes(utf8(salt), new Uint8Array([0, 0, 0, 1])));
    const result = block.slice();
    for (let i = 1; i < iterations; i++) {
      block = hmacSha256(key, block);
      for (let j = 0; j < 32; j++) result[j] ^= block[j];
    }
    return toHex(result);
  }

  // Devuelve el registro que se guarda en la cuenta. La sal es única por
  // usuario y la derivación es deliberadamente lenta.
  function hashPassword(password, salt) {
    return pbkdf2(String(password || ''), String(salt || ''), PASSWORD_ITERATIONS);
  }

  function constantTimeEqual(a, b) {
    const x = String(a || '');
    const y = String(b || '');
    let diff = x.length ^ y.length;
    for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i % (y.length || 1));
    return diff === 0;
  }

  // Verifica una contraseña contra la cuenta. `legacy` indica que la cuenta
  // todavía usa el hash anterior y debe migrarse.
  function verifyPassword(user, password) {
    if (!user || !user.passwordHash) return { ok: false, legacy: false };
    if (user.hashAlg === PASSWORD_ALGORITHM) {
      const iterations = Number(user.hashIterations) || PASSWORD_ITERATIONS;
      return { ok: constantTimeEqual(pbkdf2(String(password || ''), String(user.salt || ''), iterations), user.passwordHash), legacy: false };
    }
    return { ok: constantTimeEqual(legacyHash(password, user.salt), user.passwordHash), legacy: true };
  }

  function passwordRecord(password) {
    const salt = randomSalt();
    return {
      salt: salt,
      passwordHash: hashPassword(password, salt),
      hashAlg: PASSWORD_ALGORITHM,
      hashIterations: PASSWORD_ITERATIONS
    };
  }

  function randomSalt() {
    if (global.crypto && global.crypto.getRandomValues) {
      const arr = new Uint32Array(4);
      global.crypto.getRandomValues(arr);
      return Array.prototype.map.call(arr, function (n) { return n.toString(36); }).join('');
    }
    return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  function uid(prefix) {
    let id;
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      id = global.crypto.randomUUID();
    } else {
      id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }
    return (prefix ? prefix + '_' : '') + id;
  }

  function codeNumber(prefix, total) {
    return prefix + '-' + String(total + 1).padStart(4, '0');
  }

  function AppError(message, code) {
    const err = new Error(message);
    err.name = 'AppError';
    err.code = code || 'APP_ERROR';
    return err;
  }

  function assert(condition, message, code) {
    if (!condition) throw AppError(message, code);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function plural(count, singular, pluralForm) {
    return count === 1 ? singular : (pluralForm || singular + 's');
  }

  function sortBy(list, selector, direction) {
    const dir = direction === 'desc' ? -1 : 1;
    return list.slice().sort(function (a, b) {
      const va = selector(a);
      const vb = selector(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va).localeCompare(String(vb), 'es', { sensitivity: 'base' }) * dir;
      }
      return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
    });
  }

  function groupBy(list, selector) {
    return list.reduce(function (acc, item) {
      const key = selector(item);
      (acc[key] = acc[key] || []).push(item);
      return acc;
    }, {});
  }

  function truncate(text, max) {
    const value = String(text || '');
    return value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value;
  }

  const COVER_PALETTES = [
    { bg: '#243642', ink: '#f7f1e5', line: '#b98b4e' },
    { bg: '#4a2e2b', ink: '#f8efe2', line: '#d9a066' },
    { bg: '#1f3d36', ink: '#f3f1e4', line: '#c9a86a' },
    { bg: '#3b3a4a', ink: '#f5f1e8', line: '#c2a878' },
    { bg: '#6b4b2a', ink: '#fbf5e9', line: '#e7c884' },
    { bg: '#25384d', ink: '#f4efe3', line: '#c7a979' },
    { bg: '#4b3b52', ink: '#f7f2e7', line: '#cdaa7d' },
    { bg: '#2f4630', ink: '#f5f2e5', line: '#d0b07c' }
  ];

  function coverTheme(book) {
    const text = normalize((book && book.title) || '') + normalize((book && book.author) || '');
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return COVER_PALETTES[hash % COVER_PALETTES.length];
  }

  function validateImageFile(file, options) {
    const opts = options || {};
    const maxMB = opts.maxMB || 5;
    const allowed = opts.allowed || ['image/jpeg', 'image/png', 'image/webp'];
    assert(file, 'Selecciona una imagen.', 'IMAGE_REQUIRED');
    assert(allowed.indexOf(file.type) >= 0, 'Formato no permitido. Usa JPG, PNG o WebP.', 'IMAGE_TYPE');
    assert(file.size <= maxMB * 1024 * 1024, 'La imagen supera el límite de ' + maxMB + ' MB.', 'IMAGE_SIZE');
  }

  function processSquareImage(file, options) {
    const opts = options || {};
    const size = opts.size || 500;
    const quality = opts.quality || 0.85;
    return processImage(file, { width: size, height: size, quality: quality, maxMB: opts.maxMB, maxPixels: opts.maxPixels });
  }

  // Recorta al centro y escala a las dimensiones indicadas. Se usa para
  // fotografías de perfil (cuadradas) y portadas de libros (verticales).
  function processImage(file, options) {
    const opts = options || {};
    const targetW = opts.width || 500;
    const targetH = opts.height || 500;
    const quality = opts.quality || 0.85;
    const maxPixels = opts.maxPixels || 40000000;

    return new Promise(function (resolve, reject) {
      try {
        validateImageFile(file, opts);
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = function () {
          const pixels = (img.naturalWidth || img.width) * (img.naturalHeight || img.height);
          if (!(pixels > 0) || pixels > maxPixels) {
            URL.revokeObjectURL(url);
            reject(AppError('La imagen tiene demasiados píxeles. Usa una versión más pequeña.', 'IMAGE_PIXELS'));
            return;
          }
          try {
            const targetRatio = targetW / targetH;
            const sourceRatio = img.width / img.height;
            let sx = 0;
            let sy = 0;
            let sw = img.width;
            let sh = img.height;
            if (sourceRatio > targetRatio) {
              sw = Math.round(img.height * targetRatio);
              sx = Math.floor((img.width - sw) / 2);
            } else {
              sh = Math.round(img.width / targetRatio);
              sy = Math.floor((img.height - sh) / 2);
            }
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch (err) {
            reject(AppError('No se pudo procesar la imagen.', 'IMAGE_PROCESS'));
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          reject(AppError('El archivo no parece ser una imagen válida.', 'IMAGE_READ'));
        };
        img.src = url;
      } catch (err) {
        reject(err);
      }
    });
  }

  function dataUrlSizeKB(dataUrl) {
    if (!dataUrl) return 0;
    const base64 = String(dataUrl).split(',')[1] || '';
    return Math.round((base64.length * 3) / 4 / 1024);
  }

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // Genera un CSV compatible con Excel (BOM UTF-8 y comillas escapadas).
  // Las celdas que empiezan, tras espacios, con = + - @ se neutralizan para evitar fórmulas.
  function toCSV(headers, rows) {
    const cell = function (value) {
      let text = value == null ? '' : String(value);
      if (/^\s*[=+\-@]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const lines = [headers.map(cell).join(',')].concat(rows.map(function (row) { return row.map(cell).join(','); }));
    return '\ufeff' + lines.join('\r\n');
  }

  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(AppError('No se pudo leer el archivo.', 'FILE_READ')); };
      reader.readAsText(file);
    });
  }

  B.helpers = {
    DAY_MS: DAY_MS,
    clock: clock,
    now: now,
    todayISO: todayISO,
    toISODate: toISODate,
    fromISODate: fromISODate,
    isValidISODate: isValidISODate,
    addDays: addDays,
    daysBetween: daysBetween,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    localDateOf: localDateOf,
    nowISO: nowISO,
    relativeTime: relativeTime,
    normalize: normalize,
    normalizeEmail: normalizeEmail,
    matches: matches,
    isValidEmail: isValidEmail,
    isValidMatricula: isValidMatricula,
    isValidPhone: isValidPhone,
    passwordProblem: passwordProblem,
    hashPassword: hashPassword,
    verifyPassword: verifyPassword,
    passwordRecord: passwordRecord,
    PASSWORD_ALGORITHM: PASSWORD_ALGORITHM,
    PASSWORD_ITERATIONS: PASSWORD_ITERATIONS,
    sha256Hex: function (text) { return toHex(sha256(utf8(text))); },
    randomSalt: randomSalt,
    uid: uid,
    codeNumber: codeNumber,
    AppError: AppError,
    assert: assert,
    clamp: clamp,
    initials: initials,
    plural: plural,
    sortBy: sortBy,
    groupBy: groupBy,
    truncate: truncate,
    coverTheme: coverTheme,
    validateImageFile: validateImageFile,
    processSquareImage: processSquareImage,
    processImage: processImage,
    dataUrlSizeKB: dataUrlSizeKB,
    download: download,
    toCSV: toCSV,
    readTextFile: readTextFile
  };
})(window);
