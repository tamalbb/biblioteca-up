// P09 · Función "préstamos activos de un alumno": GET /prestamos/{alumno}
// Lee DynamoDB (tabla de la P07) con el rol de la función; sin llaves en el código.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const inicioContenedor = Date.now();

export const handler = async (evento) => {
  const alumno = evento.pathParameters?.alumno || evento.alumno || 'A2023001';
  const r = await db.send(new QueryCommand({
    TableName: 'biblioteca-prestamos',
    KeyConditionExpression: 'alumno = :a AND begins_with(sk, :e)',
    ExpressionAttributeValues: { ':a': alumno, ':e': 'ACTIVO#' }
  }));
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      alumno,
      activos: r.Items.map((i) => ({ libro: i.libro, vence: i.vence })),
      contenedorDesde: new Date(inicioContenedor).toISOString()
    })
  };
};
