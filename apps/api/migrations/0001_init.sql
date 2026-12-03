-- Inbox-to-Order initial schema. Every tenant-owned table carries tenant_id.
-- Money is stored as integer cents. JSON columns are TEXT.

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  niche TEXT NOT NULL,
  settings TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES tenants(id),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'rep', 'viewer')),
  password_hash TEXT NOT NULL
);

CREATE TABLE price_lists (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR'
);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  customer_number TEXT NOT NULL,
  name TEXT NOT NULL,
  email_domains TEXT NOT NULL DEFAULT '[]',
  contact_email TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  credit_limit_cents INTEGER NOT NULL DEFAULT 0,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  price_list_id TEXT REFERENCES price_lists(id),
  UNIQUE (tenant_id, customer_number)
);
CREATE INDEX customers_tenant ON customers(tenant_id);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL,
  pack_size REAL NOT NULL DEFAULT 1,
  min_qty REAL NOT NULL DEFAULT 0,
  attributes TEXT NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, sku)
);

CREATE VIRTUAL TABLE products_fts USING fts5(
  sku, name, description, tenant_id UNINDEXED, product_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER products_ai AFTER INSERT ON products BEGIN
  INSERT INTO products_fts (sku, name, description, tenant_id, product_id)
  VALUES (new.sku, new.name, new.description, new.tenant_id, new.id);
END;
CREATE TRIGGER products_ad AFTER DELETE ON products BEGIN
  DELETE FROM products_fts WHERE product_id = old.id;
END;
CREATE TRIGGER products_au AFTER UPDATE ON products BEGIN
  DELETE FROM products_fts WHERE product_id = old.id;
  INSERT INTO products_fts (sku, name, description, tenant_id, product_id)
  VALUES (new.sku, new.name, new.description, new.tenant_id, new.id);
END;

CREATE TABLE price_list_items (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  price_list_id TEXT NOT NULL REFERENCES price_lists(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  unit_price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  PRIMARY KEY (price_list_id, product_id)
);

CREATE TABLE stock (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_available REAL NOT NULL,
  PRIMARY KEY (tenant_id, product_id)
);

CREATE TABLE inbound_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  source TEXT NOT NULL CHECK (source IN ('email', 'upload', 'sample')),
  from_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL,
  message_id_header TEXT,
  sample_id TEXT,
  purpose TEXT NOT NULL DEFAULT 'prod' CHECK (purpose IN ('prod', 'eval')),
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  UNIQUE (tenant_id, message_id_header)
);
CREATE INDEX inbound_tenant_received ON inbound_messages(tenant_id, received_at);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  message_id TEXT NOT NULL REFERENCES inbound_messages(id),
  purpose TEXT NOT NULL DEFAULT 'prod' CHECK (purpose IN ('prod', 'eval')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  tokens_cached INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX runs_tenant_message ON runs(tenant_id, message_id);

CREATE TABLE run_steps (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  run_id TEXT NOT NULL REFERENCES runs(id),
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('model_call', 'tool_call', 'validation', 'gate')),
  name TEXT NOT NULL,
  input TEXT,
  output TEXT,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  tokens_cached INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX run_steps_run ON run_steps(run_id, seq);

CREATE TABLE draft_orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  message_id TEXT NOT NULL REFERENCES inbound_messages(id),
  run_id TEXT NOT NULL REFERENCES runs(id),
  customer_id TEXT,
  lines TEXT NOT NULL DEFAULT '[]',
  flags TEXT NOT NULL DEFAULT '[]',
  extracted TEXT,
  total_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'EUR',
  status TEXT NOT NULL,
  failure_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX drafts_tenant_message ON draft_orders(tenant_id, message_id);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  number TEXT NOT NULL,
  draft_id TEXT NOT NULL UNIQUE REFERENCES draft_orders(id),
  customer_id TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  lines TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  UNIQUE (tenant_id, number)
);

CREATE TABLE outbound_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
  sent_at TEXT
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  draft_id TEXT NOT NULL REFERENCES draft_orders(id),
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX approvals_draft ON approvals(draft_id);

CREATE TABLE llm_spend (
  day TEXT PRIMARY KEY,
  cost_usd REAL NOT NULL
);
