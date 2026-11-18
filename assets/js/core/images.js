/* Almacen externo de imagenes. Las fotografias y portadas se guardan en
   IndexedDB para no consumir la cuota de localStorage. La base principal solo
   conserva las claves; al iniciar se hidratan en memoria para que la interfaz
   siga trabajando de forma sincrona. */
(function (global) {
  'use strict';

  const B = global.Biblio = global.Biblio || {};
  const H = B.helpers;

  const DB_NAME = 'biblioup.images.v1';
  const STORE_NAME = 'images';
  const DB_VERSION = 1;
  const supported = typeof global.indexedDB !== 'undefined' && global.indexedDB !== null;

  let connection = null;
  let opening = null;
  let hydrating = null;

  function open() {
    if (!supported) return Promise.reject(new Error('IndexedDB no disponible.'));
    if (connection) return Promise.resolve(connection);
    if (opening) return opening;
    opening = new Promise(function (resolve, reject) {
      let request;
      try {
        request = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      request.onupgradeneeded = function () {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = function () {
        connection = request.result;
        connection.onversionchange = function () {
          connection.close();
          connection = null;
        };
        resolve(connection);
      };
      request.onerror = function () {
        reject(request.error || new Error('No se pudo abrir el almacen de imagenes.'));
      };
      request.onblocked = function () {
        reject(new Error('Otra pestana esta bloqueando el almacen de imagenes.'));
      };
    }).then(function (db) {
      opening = null;
      return db;
    }, function (err) {
      opening = null;
      throw err;
    });
    return opening;
  }

  function put(key, dataUrl) {
    if (!supported || !key || !dataUrl) return Promise.resolve(false);
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        try {
          tx = db.transaction(STORE_NAME, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        tx.objectStore(STORE_NAME).put({
          key: key,
          dataUrl: dataUrl,
          updatedAt: new Date().toISOString()
        });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('No se pudo guardar la imagen.')); };
        tx.onabort = function () { reject(tx.error || new Error('Se cancelo el guardado de la imagen.')); };
      });
    }).catch(function () { return false; });
  }

  function remove(key) {
    if (!supported || !key) return Promise.resolve(false);
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        try {
          tx = db.transaction(STORE_NAME, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('No se pudo eliminar la imagen.')); };
        tx.onabort = function () { reject(tx.error || new Error('Se cancelo la eliminacion de la imagen.')); };
      });
    }).catch(function () { return false; });
  }

  function all() {
    if (!supported) return Promise.resolve({});
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        try {
          tx = db.transaction(STORE_NAME, 'readonly');
        } catch (err) {
          reject(err);
          return;
        }
        const request = tx.objectStore(STORE_NAME).getAll();
        request.onsuccess = function () {
          const map = {};
          (request.result || []).forEach(function (item) {
            if (item && item.key && item.dataUrl) map[item.key] = item.dataUrl;
          });
          resolve(map);
        };
        request.onerror = function () { reject(request.error || new Error('No se pudieron leer las imagenes.')); };
      });
    }).catch(function () { return {}; });
  }

  function save(kind, id, key, dataUrl, previousKey, previousPendingKey) {
    if (!supported || !key || !dataUrl) return Promise.resolve(false);
    return put(key, dataUrl).then(function (stored) {
      if (!stored) return false;
      const attached = B.store.attachImageKey(kind, id, key, false);
      if (!attached) {
        remove(key);
        return false;
      }
      if (previousKey && previousKey !== key) remove(previousKey);
      if (previousPendingKey && previousPendingKey !== key) remove(previousPendingKey);
      return true;
    }).catch(function () { return false; });
  }

  function migrateLegacyImages(images) {
    images = images || {};
    const db = B.store.getDb();
    if (!db) return Promise.resolve(0);
    const jobs = [];

    db.users.forEach(function (user) {
      if (!user.photo || user.photoPendingKey) return;
      if (user.photoKey && images[user.photoKey] && user.photoInStore) return;
      const key = H.uid('img');
      jobs.push(put(key, user.photo).then(function (stored) {
        return stored && B.store.attachImageKey('user', user.id, key, true);
      }));
    });

    db.books.forEach(function (book) {
      if (!book.cover || book.coverPendingKey) return;
      if (book.coverKey && images[book.coverKey] && book.coverInStore) return;
      const key = H.uid('img');
      jobs.push(put(key, book.cover).then(function (stored) {
        return stored && B.store.attachImageKey('book', book.id, key, true);
      }));
    });

    return Promise.all(jobs).then(function (results) {
      return results.filter(Boolean).length;
    });
  }

  function hydrate() {
    if (!supported) return Promise.resolve(0);
    if (hydrating) return hydrating;
    hydrating = all().then(function (map) {
      const restored = B.store.hydrateImages(map);
      return migrateLegacyImages(map).then(function (migrated) {
        return restored + migrated;
      });
    }).catch(function (err) {
      console.warn('No se pudieron cargar las imagenes guardadas:', err);
      return 0;
    }).then(function (count) {
      hydrating = null;
      return count;
    }, function (err) {
      hydrating = null;
      throw err;
    });
    return hydrating;
  }

  B.images = {
    available: function () { return supported; },
    save: save,
    remove: remove,
    all: all,
    hydrate: hydrate
  };
})(window);
