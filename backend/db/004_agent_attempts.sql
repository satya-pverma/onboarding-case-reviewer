CREATE TABLE IF NOT EXISTS agent_attempts (
  run_id BIGINT UNSIGNED NOT NULL,
  agent_name ENUM('document', 'identity', 'risk', 'recommendation') NOT NULL,
  attempt_number INT UNSIGNED NOT NULL,
  input JSON NOT NULL,
  output JSON,
  status ENUM('RUNNING', 'SUCCEEDED', 'INVALID_OUTPUT', 'FAILED') NOT NULL,
  error_details JSON,
  started_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  finished_at TIMESTAMP(6),
  PRIMARY KEY (run_id, agent_name, attempt_number),
  FOREIGN KEY (run_id) REFERENCES review_runs (id)
);
