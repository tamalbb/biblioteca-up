'use strict';

/* Fotografías y portadas. En AWS viven en un bucket privado; sin bucket, en la
   base de datos. Siempre se entregan a través del servidor, con sesión. */

function createDatabaseImages(database) {
  return {
    put: function (q, image, nowIso) {
      const d = q.dialect;
      return q.query(
        'INSERT INTO images (' + d.quote('key') + ', mime, content, created_at) VALUES (?, ?, ' +
          d.fromBase64('?') + ', ' + d.ts('?') + ')',
        [image.key, image.mime, image.base64, nowIso]
      );
    },
    mime: async function (key) {
      const found = await database.query('SELECT mime FROM images WHERE ' + database.dialect.quote('key') + ' = ?', [key]);
      return found.rows.length ? found.rows[0].mime : null;
    },
    read: async function (key) {
      const d = database.dialect;
      const found = await database.query('SELECT ' + d.toBase64('content') + ' AS content FROM images WHERE ' + d.quote('key') + ' = ?', [key]);
      return found.rows.length ? Buffer.from(found.rows[0].content, 'base64') : null;
    },
    remove: function (key) {
      return database.query('DELETE FROM images WHERE ' + database.dialect.quote('key') + ' = ?', [key]);
    }
  };
}

function isMissing(err) {
  return !!err && (err.name === 'NotFound' || err.name === 'NoSuchKey' || (err.$metadata && err.$metadata.httpStatusCode === 404));
}

function createS3Images(options) {
  const sdk = options.sdk || require('@aws-sdk/client-s3');
  // Sin llaves: en EC2 las credenciales provienen del rol de la instancia.
  const client = options.client || new sdk.S3Client({ region: options.region });
  const bucket = options.bucket;
  const objectKey = function (key) { return 'imagenes/' + key; };
  return {
    put: function (_q, image) {
      return client.send(new sdk.PutObjectCommand({
        Bucket: bucket,
        Key: objectKey(image.key),
        Body: Buffer.from(image.base64, 'base64'),
        ContentType: image.mime,
        ServerSideEncryption: 'AES256'
      }));
    },
    mime: async function (key) {
      try {
        return (await client.send(new sdk.HeadObjectCommand({ Bucket: bucket, Key: objectKey(key) }))).ContentType;
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },
    read: async function (key) {
      try {
        const result = await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
        return Buffer.from(await result.Body.transformToByteArray());
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },
    remove: function (key) {
      return client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
    }
  };
}

function createImages(config, database) {
  return config.s3Bucket
    ? createS3Images({ bucket: config.s3Bucket, region: config.awsRegion })
    : createDatabaseImages(database);
}

module.exports = { createImages: createImages, createS3Images: createS3Images, createDatabaseImages: createDatabaseImages };
