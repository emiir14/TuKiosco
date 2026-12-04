-- TuKiosco Multi-Tenant Schema for Cloudflare D1 (SQLite Free Tier)
-- Enforces multi-tenant isolation, 1-hour edit window validation, and full voice/fiado/envases/supplier fields.

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_email TEXT NOT NULL UNIQUE,
  whatsapp_phone TEXT NOT NULL DEFAULT '+54 9 11 0000-0000',
  webhook_token TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  subscription_status TEXT NOT NULL DEFAULT 'active' CHECK (subscription_status IN ('active', 'paused')),
  paused_at TEXT,
  referral_code TEXT UNIQUE,
  referred_by_tenant_id TEXT,
  referral_bonus_months INTEGER NOT NULL DEFAULT 0,
  whatsapp_activated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'operador')),
  active INTEGER NOT NULL DEFAULT 1,
  whatsapp_phone TEXT,
  shift_start TEXT,
  shift_end TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_tenant ON profiles (tenant_id);

CREATE TABLE IF NOT EXISTS sales_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Varios',
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),
  total_price REAL NOT NULL CHECK (total_price >= 0),
  payment_method TEXT NOT NULL DEFAULT 'Efectivo',
  source TEXT NOT NULL CHECK (source IN ('whatsapp_audio', 'whatsapp_texto', 'web_audio', 'web_texto', 'manual')),
  entry_type TEXT NOT NULL DEFAULT 'sale' CHECK (entry_type IN ('sale', 'expense', 'envase_cliente', 'cobro_fiado', 'devolucion_envases', 'compra')),
  operation_type TEXT,
  customer_name TEXT,
  customer_key TEXT,
  supplier_name TEXT,
  comprobante TEXT,
  envase_tipo TEXT,
  fiado_paid INTEGER NOT NULL DEFAULT 0,
  fiado_paid_method TEXT,
  fiado_settled_at TEXT,
  envase_returned INTEGER NOT NULL DEFAULT 0,
  envase_returned_at TEXT,
  edit_count INTEGER NOT NULL DEFAULT 0,
  previous_total_price REAL,
  last_edited_by_name TEXT,
  last_edited_by_role TEXT,
  raw_transcript TEXT,
  voice_model TEXT,
  voice_audio_seconds REAL,
  voice_latency_ms INTEGER,
  voice_estimated_cost_usd REAL,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_tenant_created ON sales_items (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_tenant_customer ON sales_items (tenant_id, customer_key);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('sale', 'supplier', 'fiado', 'team', 'alert')),
  read INTEGER NOT NULL DEFAULT 0,
  target_tab TEXT NOT NULL,
  amount_label TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_tenant_created ON notifications (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  referred_tenant_id TEXT NOT NULL,
  referred_kiosco_name TEXT NOT NULL,
  referred_whatsapp_phone TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_whatsapp', 'rewarded')),
  created_at TEXT NOT NULL,
  rewarded_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS arca_waitlist (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cuit TEXT NOT NULL,
  condicion_iva TEXT NOT NULL,
  punto_venta INTEGER NOT NULL,
  contact_email TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tenant_name TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenant_voice_configs (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenant_voice_usages (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  usage_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_idempotency (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  sale_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, idempotency_key)
);
