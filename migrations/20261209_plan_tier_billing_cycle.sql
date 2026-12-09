-- Adds the subscription tier columns to the existing remote tenants table.
-- Fresh databases get these columns from schema-d1.sql; existing ones need
-- an ALTER TABLE (SQLite has no ADD COLUMN IF NOT EXISTS). The worker's
-- ensureDbReady() also performs this lazily, so this migration is idempotent
-- with the runtime check: it only needs to run once on an older database.
ALTER TABLE tenants ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'base';
ALTER TABLE tenants ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly';
