-- Práctica 15 · Tabla de prueba y dato testigo. No toca las tablas del sistema.
CREATE TABLE IF NOT EXISTS prueba_respaldo (
  id INT AUTO_INCREMENT PRIMARY KEY,
  descripcion VARCHAR(190) NOT NULL,
  creado_utc DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3))
) ENGINE=InnoDB;

-- Datos de prueba que luego se borrarán
INSERT INTO prueba_respaldo (descripcion) VALUES ('registro de prueba 1'), ('registro de prueba 2'), ('registro de prueba 3');

-- Dato testigo: anoten la hora que devuelve el SELECT
INSERT INTO prueba_respaldo (descripcion) VALUES ('TESTIGO P15 equipo Up');
SELECT id, descripcion, creado_utc FROM prueba_respaldo WHERE descripcion = 'TESTIGO P15 equipo Up';

-- Pérdida provocada (ejecutar después del testigo y anotar la hora):
-- DELETE FROM prueba_respaldo;

-- Verificación en la instancia restaurada:
-- SELECT id, descripcion, creado_utc FROM prueba_respaldo ORDER BY id;
