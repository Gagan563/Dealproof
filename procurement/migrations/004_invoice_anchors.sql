CREATE TABLE IF NOT EXISTS invoice_chain_anchors (
  invoice_id VARCHAR(80) PRIMARY KEY,
  head_hash CHAR(64) NOT NULL,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
