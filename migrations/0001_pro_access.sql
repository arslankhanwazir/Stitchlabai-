CREATE TABLE IF NOT EXISTS pro_access_codes (
  id TEXT PRIMARY KEY NOT NULL,
  code_hash TEXT NOT NULL UNIQUE CHECK (length(code_hash) = 64),
  plan TEXT NOT NULL DEFAULT 'pro_studio_pass' CHECK (plan = 'pro_studio_pass'),
  created_at INTEGER NOT NULL,
  activation_expires_at INTEGER NOT NULL,
  redeemed_at INTEGER,
  entitlement_expires_at INTEGER,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_pro_access_codes_active
  ON pro_access_codes (id, revoked_at, entitlement_expires_at);

CREATE TABLE IF NOT EXISTS pro_access_attempts (
  client_hash TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
