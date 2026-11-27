// P07 · CRUD de préstamos en DynamoDB (tabla biblioteca-prestamos).
// Credenciales: las temporales del rol de quien ejecuta (CloudShell o Lambda). Ninguna llave en el código.
// Uso: node prestamos.mjs insertar | consultar <alumno> | actualizar | eliminar | escanear
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand, DeleteCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

const TABLA = 'biblioteca-prestamos';
const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-2' }));
const cap = { ReturnConsumedCapacity: 'TOTAL' };
const ver = (r) => console.log(JSON.stringify(r));

// Clave de partición: el alumno. Clave de ordenamiento: estado#vencimiento#libro,
// así «préstamos activos de un alumno» es una sola consulta con begins_with('ACTIVO#').
const prestamos = [
  { alumno: 'A2023001', libro: 'cien-anos-de-soledad', estado: 'ACTIVO', vence: '2026-12-04' },
  { alumno: 'A2023001', libro: 'la-metamorfosis', estado: 'ACTIVO', vence: '2026-12-02' },
  { alumno: 'A2023001', libro: 'el-principito', estado: 'DEVUELTO', vence: '2026-11-10' },
  { alumno: 'A2023002', libro: 'harry-potter-1', estado: 'ACTIVO', vence: '2026-12-01' },
  { alumno: 'A2023003', libro: 'el-proceso', estado: 'VENCIDO', vence: '2026-11-20' }
].map((p) => ({ ...p, sk: `${p.estado}#${p.vence}#${p.libro}`, prestado: new Date().toISOString() }));

const op = process.argv[2];
if (op === 'insertar') {
  for (const p of prestamos) {
    const r = await db.send(new PutCommand({ TableName: TABLA, Item: p, ...cap }));
    ver({ insertado: `${p.alumno} / ${p.sk}`, capacidad: r.ConsumedCapacity.CapacityUnits });
  }
} else if (op === 'consultar') {
  const alumno = process.argv[3] || 'A2023001';
  const r = await db.send(new QueryCommand({ TableName: TABLA, ...cap,
    KeyConditionExpression: 'alumno = :a AND begins_with(sk, :e)',
    ExpressionAttributeValues: { ':a': alumno, ':e': 'ACTIVO#' } }));
  ver({ consulta: `préstamos activos de ${alumno}`, encontrados: r.Count, leidos: r.ScannedCount, capacidad: r.ConsumedCapacity.CapacityUnits,
    libros: r.Items.map((i) => `${i.libro} (vence ${i.vence})`) });
} else if (op === 'actualizar') {
  // Renovar: la fecha es parte de la clave, así que se cambia un atributo (renovaciones) y se reporta el nuevo valor.
  const r = await db.send(new UpdateCommand({ TableName: TABLA, ...cap,
    Key: { alumno: 'A2023001', sk: 'ACTIVO#2026-12-02#la-metamorfosis' },
    UpdateExpression: 'SET renovaciones = if_not_exists(renovaciones, :cero) + :uno, nota = :n',
    ExpressionAttributeValues: { ':cero': 0, ':uno': 1, ':n': 'Renovado en mostrador' }, ReturnValues: 'ALL_NEW' }));
  ver({ actualizado: r.Attributes, capacidad: r.ConsumedCapacity.CapacityUnits });
} else if (op === 'eliminar') {
  const r = await db.send(new DeleteCommand({ TableName: TABLA, ...cap,
    Key: { alumno: 'A2023003', sk: 'VENCIDO#2026-11-20#el-proceso' }, ReturnValues: 'ALL_OLD' }));
  ver({ eliminado: r.Attributes && `${r.Attributes.alumno} / ${r.Attributes.sk}`, capacidad: r.ConsumedCapacity.CapacityUnits });
} else if (op === 'escanear') {
  // Consulta ineficiente a propósito: «todos los préstamos activos» sin usar la clave de partición.
  const r = await db.send(new ScanCommand({ TableName: TABLA, ...cap,
    FilterExpression: 'estado = :v', ExpressionAttributeValues: { ':v': 'ACTIVO' } }));
  ver({ escaneo: 'préstamos ACTIVO de todos los alumnos (sin clave)', encontrados: r.Count, leidos: r.ScannedCount, capacidad: r.ConsumedCapacity.CapacityUnits });
} else {
  console.log('Uso: node prestamos.mjs insertar | consultar <alumno> | actualizar | eliminar | escanear');
}
