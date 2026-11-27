# Práctica 15 · Respaldo y prueba real de restauración

Requiere AWS CLI y `jq`, y el cliente `mysql` en el servidor autorizado.

1. **Estado actual.** En la práctica 6 la retención quedó en 1 día. Consulta:
   `aws rds describe-db-instances --db-instance-identifier biblioteca-db --query "DBInstances[0].[BackupRetentionPeriod,PreferredBackupWindow,LatestRestorableTime]" --profile biblioteca --region us-east-2`
2. **RPO real.** Con respaldos automáticos activos, RDS permite restaurar a cualquier segundo hasta la
   «hora restaurable más reciente», que normalmente va unos 5 minutos atrás del presente. Peor caso teórico ≈ 5 min
   de datos; con retención de 1 día, un error descubierto después de 24 h ya no se puede revertir.
3. **Respaldo manual, cronometrado:**
   `aws rds create-db-snapshot --db-instance-identifier biblioteca-db --db-snapshot-identifier biblioteca-p15-manual --profile biblioteca --region us-east-2`
   y `aws rds wait db-snapshot-available --db-snapshot-identifier biblioteca-p15-manual ...`
4. **Dato testigo** y 5. **pérdida provocada:** `testigo.sql` (solo toca `prueba_respaldo`). Anoten las horas exactas.
6. **Restaurar:** `./prueba-restauracion.sh "INSTANTE_ANTES_DEL_DELETE_EN_UTC"`. Crea `biblioteca-db-restaurada`
   y cambia el host en el secreto `biblioteca/db`.
   - Si la app todavía usa `DATABASE_URL` (sin práctica 14), cambien el host en `biblioteca/produccion` y lancen una
     actualización de instancias de `asg-biblioteca` o un despliegue nuevo del servicio ECS.
7. **Verificar:** cuando `/salud` responda, detengan el cronómetro y corran el `SELECT` de verificación.
8. **Al terminar:** decidan si producción se queda en la instancia restaurada o regresa a `biblioteca-db`
   (regresar el host en el secreto) y eliminen la que sobre para no pagar dos bases.
