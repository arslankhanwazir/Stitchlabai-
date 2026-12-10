CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_whatsapp TEXT,
  plan_key TEXT NOT NULL CHECK (plan_key IN ('pro_studio_pass', 'architect_audit')),
  plan_label TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('jazzcash_upaisa', 'payoneer')),
  transaction_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  delivery_status TEXT NOT NULL DEFAULT 'not_issued' CHECK (delivery_status IN ('not_issued', 'not_required', 'pending', 'sending', 'sent', 'failed')),
  pro_code_id TEXT,
  encrypted_access_code TEXT,
  email_provider_id TEXT,
  email_attempt_id TEXT,
  email_error TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_status_created
  ON payment_orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_email
  ON payment_orders (customer_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_transaction_ref
  ON payment_orders (payment_method, transaction_ref);

CREATE TABLE IF NOT EXISTS payment_order_events (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_order_events_order
  ON payment_order_events (order_id, created_at DESC);
