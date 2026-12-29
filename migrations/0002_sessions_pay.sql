-- Sign-in sessions (shared with lib/shipsite-auth.mjs) and Stripe orders,
-- entitlements, refund records and processed event ids for this site.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsitesessions_token_hash ON shipsite_sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_shipsitesessions_sub ON shipsite_sessions (user_sub);

CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
  sub TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shipsite_pay_orders (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'stripe',
  mode TEXT NOT NULL,
  project_id TEXT,
  user_sub TEXT,
  user_email TEXT,
  plan TEXT,
  tier_id TEXT,
  price_id TEXT,
  currency TEXT,
  amount_minor INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_status TEXT,
  session_id TEXT,
  client_reference_id TEXT,
  payment_id TEXT,
  subscription_id TEXT,
  livemode INTEGER,
  refund_id TEXT,
  refunded_amount_minor INTEGER DEFAULT 0,
  refunded_at TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_orders_session
  ON shipsite_pay_orders (mode, session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_orders_payment
  ON shipsite_pay_orders (mode, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_orders_subscription
  ON shipsite_pay_orders (mode, subscription_id) WHERE subscription_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS shipsite_entitlements (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  user_sub TEXT,
  order_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'stripe',
  mode TEXT NOT NULL,
  plan_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  subscription_id TEXT,
  current_period_end TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_unique
  ON shipsite_entitlements (subject, mode, plan_key);
CREATE INDEX IF NOT EXISTS idx_entitlements_user
  ON shipsite_entitlements (user_sub, mode, status);
CREATE INDEX IF NOT EXISTS idx_entitlements_subscription
  ON shipsite_entitlements (subscription_id, mode);

CREATE TABLE IF NOT EXISTS shipsite_stripe_events (
  event_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  type TEXT NOT NULL,
  business_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stripe_events_business ON shipsite_stripe_events (business_key);

CREATE TABLE IF NOT EXISTS shipsite_stripe_refunds (
  refund_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  order_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
