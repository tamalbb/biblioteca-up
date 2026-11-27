-- Cada entidad guarda su documento en `data`; las columnas repiten los campos
-- que necesitan índices o restricciones.

CREATE TABLE app_state (
  id integer PRIMARY KEY CHECK (id = 1),
  revision bigint NOT NULL DEFAULT 0,
  meta jsonb NOT NULL,
  settings jsonb NOT NULL,
  counters jsonb NOT NULL
);

CREATE TABLE users (
  seq bigserial UNIQUE,
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  role text NOT NULL CHECK (role IN ('admin', 'user')),
  status text NOT NULL CHECK (status IN ('activo', 'pendiente', 'suspendido', 'rechazado')),
  data jsonb NOT NULL
);

CREATE TABLE books (
  seq bigserial UNIQUE,
  id text PRIMARY KEY,
  active boolean NOT NULL,
  copies_total integer NOT NULL CHECK (copies_total >= 0),
  data jsonb NOT NULL
);

CREATE TABLE loans (
  seq bigserial UNIQUE,
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  book_id text NOT NULL REFERENCES books (id),
  status text NOT NULL CHECK (status IN ('pendiente', 'aprobado', 'listo', 'entregado', 'devuelto',
    'vencido', 'rechazado', 'cancelado', 'extraviado')),
  pickup_date date NOT NULL,
  due_date date NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX loans_user_idx ON loans (user_id);
CREATE INDEX loans_book_idx ON loans (book_id);
CREATE INDEX loans_status_idx ON loans (status);

CREATE TABLE notifications (
  seq bigserial UNIQUE,
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL,
  data jsonb NOT NULL
);
CREATE INDEX notifications_user_idx ON notifications (user_id);

CREATE TABLE audit_log (
  seq bigserial UNIQUE,
  id text PRIMARY KEY,
  at timestamptz NOT NULL,
  actor_id text,
  action text NOT NULL,
  entity text,
  entity_id text,
  data jsonb NOT NULL
);
CREATE INDEX audit_log_at_idx ON audit_log (at);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

CREATE TABLE images (
  key text PRIMARY KEY,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  content bytea NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE email_outbox (
  id text PRIMARY KEY,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  sent_at timestamptz,
  last_error text
);
CREATE INDEX email_outbox_due_idx ON email_outbox (status, next_attempt_at);
