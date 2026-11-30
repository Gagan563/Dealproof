CREATE TABLE IF NOT EXISTS retailer_delivery_defaults (
  retailer_id VARCHAR(80) PRIMARY KEY,
  address VARCHAR(600) NOT NULL,
  FOREIGN KEY (retailer_id) REFERENCES organizations(id)
);

CREATE TABLE IF NOT EXISTS order_delivery_addresses (
  order_id VARCHAR(80) PRIMARY KEY,
  address VARCHAR(600) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id)
);
