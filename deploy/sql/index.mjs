// Ejecuta sentencias SQL contra RDS desde dentro de la VPC (la base no es pública).
// Las credenciales llegan en el evento, leídas de Secrets Manager por sql.sh; nunca se devuelven.
import mysql from 'mysql2/promise';
import fs from 'node:fs';

const ca = fs.readFileSync(new URL('./us-east-2-bundle.pem', import.meta.url));
const ocultar = (s) => s.replace(/IDENTIFIED BY '[^']*'/gi, "IDENTIFIED BY '***'");

export const handler = async (evento) => {
  const inicio = Date.now();
  let conexion;
  try {
    conexion = await mysql.createConnection({
      host: evento.host,
      port: 3306,
      user: evento.user,
      password: evento.password,
      database: evento.database,
      // tls=false sirve para demostrar que la base rechaza conexiones sin cifrar.
      ssl: evento.tls === false ? undefined : { ca, rejectUnauthorized: true },
      connectTimeout: 10000,
      dateStrings: true
    });
  } catch (err) {
    return { conectado: false, error: err.code || 'ERROR', mensaje: ocultar(err.message) };
  }
  const resultados = [];
  try {
    for (const sentencia of evento.sql || []) {
      try {
        const [filas] = await conexion.query(sentencia);
        resultados.push({ sql: ocultar(sentencia), resultado: filas });
      } catch (err) {
        resultados.push({ sql: ocultar(sentencia), error: err.code, mensaje: ocultar(err.message) });
      }
    }
  } finally {
    await conexion.end();
  }
  return { conectado: true, ms: Date.now() - inicio, resultados };
};
