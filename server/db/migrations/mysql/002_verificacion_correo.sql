CREATE TABLE email_verifications (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  email VARCHAR(190) NOT NULL,
  created_at CHAR(24) NOT NULL,
  expires_at CHAR(24) NOT NULL,
  KEY email_verifications_user_idx (user_id),
  CONSTRAINT email_verifications_usuario FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
