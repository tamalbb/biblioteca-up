-- Tablas del sistema en la base `biblioteca`. No modifican las tablas creadas en
-- las prácticas (usuario, rol, libro, autor, categoria, ejemplar, prestamo,
-- adeudo y auditoria). Las fechas se guardan como texto ISO en UTC.

CREATE TABLE app_state (
  id INT PRIMARY KEY,
  revision BIGINT NOT NULL DEFAULT 0,
  meta JSON NOT NULL,
  settings JSON NOT NULL,
  counters JSON NOT NULL,
  CONSTRAINT app_state_unica CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE users (
  seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  id VARCHAR(100) PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  role VARCHAR(10) NOT NULL,
  status VARCHAR(20) NOT NULL,
  data JSON NOT NULL,
  CONSTRAINT users_rol CHECK (role IN ('admin', 'user')),
  CONSTRAINT users_estado CHECK (status IN ('activo', 'pendiente', 'suspendido', 'rechazado'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE books (
  seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  id VARCHAR(100) PRIMARY KEY,
  active BOOLEAN NOT NULL,
  copies_total INT NOT NULL,
  data JSON NOT NULL,
  CONSTRAINT books_ejemplares CHECK (copies_total >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE loans (
  seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  id VARCHAR(100) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  book_id VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL,
  pickup_date CHAR(10) NOT NULL,
  due_date CHAR(10) NOT NULL,
  data JSON NOT NULL,
  KEY loans_user_idx (user_id),
  KEY loans_book_idx (book_id),
  KEY loans_status_idx (status),
  CONSTRAINT loans_usuario FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT loans_libro FOREIGN KEY (book_id) REFERENCES books (id),
  CONSTRAINT loans_estado CHECK (status IN ('pendiente', 'aprobado', 'listo', 'entregado', 'devuelto',
    'vencido', 'rechazado', 'cancelado', 'extraviado'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE notifications (
  seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  id VARCHAR(100) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  created_at CHAR(24) NOT NULL,
  data JSON NOT NULL,
  KEY notifications_user_idx (user_id),
  CONSTRAINT notifications_usuario FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE audit_log (
  seq BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  id VARCHAR(100) PRIMARY KEY,
  at CHAR(24) NOT NULL,
  actor_id VARCHAR(100),
  action VARCHAR(190) NOT NULL,
  entity VARCHAR(50),
  entity_id VARCHAR(100),
  data JSON NOT NULL,
  KEY audit_log_at_idx (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  created_at CHAR(24) NOT NULL,
  last_seen_at CHAR(24) NOT NULL,
  idle_expires_at CHAR(24) NOT NULL,
  expires_at CHAR(24) NOT NULL,
  KEY sessions_user_idx (user_id),
  CONSTRAINT sessions_usuario FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE password_resets (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  created_at CHAR(24) NOT NULL,
  expires_at CHAR(24) NOT NULL,
  used_at CHAR(24),
  KEY password_resets_user_idx (user_id),
  CONSTRAINT password_resets_usuario FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Solo se usa cuando no hay bucket configurado, como en desarrollo.
CREATE TABLE images (
  `key` VARCHAR(100) PRIMARY KEY,
  mime VARCHAR(20) NOT NULL,
  content MEDIUMBLOB NOT NULL,
  created_at CHAR(24) NOT NULL,
  CONSTRAINT images_tipo CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE email_outbox (
  id VARCHAR(100) PRIMARY KEY,
  to_email VARCHAR(190) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  next_attempt_at CHAR(24) NOT NULL,
  created_at CHAR(24) NOT NULL,
  sent_at CHAR(24),
  last_error TEXT,
  KEY email_outbox_due_idx (status, next_attempt_at),
  CONSTRAINT email_outbox_estado CHECK (status IN ('pending', 'sending', 'sent', 'failed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
