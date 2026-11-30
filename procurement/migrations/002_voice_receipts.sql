CREATE TABLE IF NOT EXISTS voice_receipt_events (
  order_id VARCHAR(80) NOT NULL,
  sequence_no INT NOT NULL,
  event_kind VARCHAR(50) NOT NULL,
  actor_id VARCHAR(80) NOT NULL,
  recorded_at VARCHAR(40) NOT NULL,
  payload LONGTEXT NOT NULL,
  previous_hash CHAR(64) NOT NULL,
  event_hash CHAR(64) NOT NULL,
  PRIMARY KEY (order_id, sequence_no),
  FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS voice_receipt_heads (
  order_id VARCHAR(80) PRIMARY KEY,
  event_count INT NOT NULL,
  head_hash CHAR(64) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id)
);
