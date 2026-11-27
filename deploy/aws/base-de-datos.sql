-- Ejecutar una vez desde un servidor autorizado, con la cuenta administradora de RDS.
-- Sustituye CLAVE_SEGURA por una clave generada solo para la aplicación.
CREATE USER IF NOT EXISTS 'biblioteca_app'@'%' IDENTIFIED BY 'CLAVE_SEGURA' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON biblioteca.* TO 'biblioteca_app'@'%';
