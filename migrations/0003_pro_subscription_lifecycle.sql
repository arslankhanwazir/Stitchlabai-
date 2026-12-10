-- Pro lifecycle notifications and Architect + Audit client portal access.
ALTER TABLE pro_access_codes ADD COLUMN expiry_reminder_status TEXT NOT NULL DEFAULT 'not_sent';
ALTER TABLE pro_access_codes ADD COLUMN expiry_reminder_sent_at INTEGER;
ALTER TABLE pro_access_codes ADD COLUMN expiry_reminder_attempted_at INTEGER;
ALTER TABLE pro_access_codes ADD COLUMN expiry_reminder_error TEXT;
ALTER TABLE pro_access_codes ADD COLUMN expiry_email_status TEXT NOT NULL DEFAULT 'not_sent';
ALTER TABLE pro_access_codes ADD COLUMN expiry_email_sent_at INTEGER;
ALTER TABLE pro_access_codes ADD COLUMN expiry_email_attempted_at INTEGER;
ALTER TABLE pro_access_codes ADD COLUMN expiry_email_error TEXT;

ALTER TABLE payment_orders ADD COLUMN activation_email_status TEXT NOT NULL DEFAULT 'not_sent';
ALTER TABLE payment_orders ADD COLUMN activation_email_sent_at INTEGER;
ALTER TABLE payment_orders ADD COLUMN activation_email_error TEXT;

ALTER TABLE payment_orders ADD COLUMN service_access_token_hash TEXT;
ALTER TABLE payment_orders ADD COLUMN service_access_token_expires_at INTEGER;
ALTER TABLE payment_orders ADD COLUMN service_access_token_used_at INTEGER;
ALTER TABLE payment_orders ADD COLUMN service_session_token_hash TEXT;
ALTER TABLE payment_orders ADD COLUMN service_session_expires_at INTEGER;
ALTER TABLE payment_orders ADD COLUMN service_email_status TEXT NOT NULL DEFAULT 'not_sent';
ALTER TABLE payment_orders ADD COLUMN service_email_sent_at INTEGER;
ALTER TABLE payment_orders ADD COLUMN service_email_error TEXT;

CREATE INDEX IF NOT EXISTS idx_pro_access_codes_expiry_reminder
  ON pro_access_codes (plan, entitlement_expires_at, expiry_reminder_status);
CREATE INDEX IF NOT EXISTS idx_pro_access_codes_expiry_email
  ON pro_access_codes (plan, entitlement_expires_at, expiry_email_status);
CREATE INDEX IF NOT EXISTS idx_payment_orders_activation_email
  ON payment_orders (activation_email_status, updated_at);
CREATE INDEX IF NOT EXISTS idx_payment_orders_service_token
  ON payment_orders (service_access_token_hash, service_access_token_expires_at);
CREATE INDEX IF NOT EXISTS idx_payment_orders_service_session
  ON payment_orders (service_session_token_hash, service_session_expires_at);
