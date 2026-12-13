-- DevSage AI MySQL 8.0 Schema
-- Stores indexed repositories, source files (with content for the code viewer),
-- tree-sitter code chunks, investigation history, and user feedback.

CREATE TABLE IF NOT EXISTS repositories (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  file_count INT NOT NULL DEFAULT 0,
  chunk_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  repository_id BIGINT NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  language ENUM('python', 'javascript') NOT NULL,
  line_count INT NOT NULL,
  content MEDIUMTEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_repo_file_path (repository_id, file_path),
  CONSTRAINT fk_files_repository
    FOREIGN KEY (repository_id) REFERENCES repositories(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chunks (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  repository_id BIGINT NOT NULL,
  file_id BIGINT NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  language ENUM('python', 'javascript') NOT NULL,
  symbol_name VARCHAR(255) NULL,
  chunk_type ENUM('function', 'class', 'method', 'window') NOT NULL,
  start_line INT NOT NULL,
  end_line INT NOT NULL,
  content MEDIUMTEXT NOT NULL,
  embedding JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_chunks_repo (repository_id),
  INDEX idx_chunks_file (file_id),
  FULLTEXT INDEX idx_chunks_fulltext (symbol_name, content),
  CONSTRAINT fk_chunks_repository
    FOREIGN KEY (repository_id) REFERENCES repositories(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_chunks_file
    FOREIGN KEY (file_id) REFERENCES files(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS investigations (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  repository_id BIGINT NOT NULL,
  query_text MEDIUMTEXT NOT NULL,
  supported BOOLEAN NOT NULL DEFAULT FALSE,
  confidence VARCHAR(20) NOT NULL DEFAULT 'low',
  answer_json JSON NOT NULL,
  retrieved_chunks_json JSON NOT NULL,
  verification_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_investigations_repo (repository_id),
  CONSTRAINT fk_investigations_repository
    FOREIGN KEY (repository_id) REFERENCES repositories(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS investigation_feedback (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  investigation_id BIGINT NOT NULL,
  rating ENUM('up', 'down') NOT NULL,
  comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_feedback_investigation (investigation_id),
  CONSTRAINT fk_feedback_investigation
    FOREIGN KEY (investigation_id) REFERENCES investigations(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
