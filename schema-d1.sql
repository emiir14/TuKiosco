-- TuKiosco Multi-Tenant Schema for Cloudflare D1 (SQLite Free Tier)
-- Enforces multi-tenant isolation, 1-hour edit window validation, and full voice/fiado/envases/supplier fields.

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_email TEXT NOT NULL UNIQUE,
  whatsapp_phone TEXT NOT NULL DEFAULT '+54 9 11 0000-0000',
  webhook_token TEXT NOT NULL UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  plan_tier TEXT NOT NULL DEFAULT 'base' CHECK (plan_tier IN ('base', 'asistente', 'stock')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'semiannual', 'annual')),
  subscription_status TEXT NOT NULL DEFAULT 'active' CHECK (subscription_status IN ('active', 'paused')),
  paused_at TEXT,
  referral_code TEXT UNIQUE,
  referred_by_tenant_id TEXT,
  referral_bonus_months INTEGER NOT NULL DEFAULT 0,
  whatsapp_activated INTEGER NOT NULL DEFAULT 0,
  data_version INTEGER NOT NULL DEFAULT 0,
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
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),
  total_price REAL NOT NULL CHECK (total_price >= 0),
  payment_method TEXT NOT NULL DEFAULT 'Efectivo',
  payment_method_inferred INTEGER NOT NULL DEFAULT 0,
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

-- Daily usage counters for the private /consumos panel.
CREATE TABLE IF NOT EXISTS usage_daily (
  day TEXT NOT NULL,
  provider TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day, provider, metric)
);

CREATE INDEX IF NOT EXISTS idx_usage_daily_provider_day ON usage_daily (provider, day);

-- Monthly unique WhatsApp senders (used to estimate service conversations).
CREATE TABLE IF NOT EXISTS whatsapp_senders (
  month TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (month, sender_id)
);

-- Last rate-limit snapshot reported by external providers.
CREATE TABLE IF NOT EXISTS usage_state (
  provider TEXT NOT NULL,
  metric TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider, metric)
);

-- Rotating provider credentials (for example Cloudflare OAuth refresh token).
CREATE TABLE IF NOT EXISTS provider_credentials (
  provider TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Brute-force protection counters for user and usage logins.
CREATE TABLE IF NOT EXISTS login_rate_limits (
  rate_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  first_failure_at TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Varios',
  unit TEXT NOT NULL DEFAULT 'unidad' CHECK (unit IN ('unidad', 'kg', 'g', 'litro')),
  quantity REAL NOT NULL DEFAULT 0,
  min_quantity REAL NOT NULL DEFAULT 5,
  sale_price REAL,
  cost_price REAL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stock_tenant_name ON stock_items (tenant_id, name);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  stock_item_id TEXT NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  stock_item_name TEXT NOT NULL,
  sale_item_id TEXT,
  delta REAL NOT NULL,
  previous_quantity REAL NOT NULL,
  new_quantity REAL NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_tenant_created ON stock_movements (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_sale ON stock_movements (sale_item_id);

CREATE TABLE IF NOT EXISTS bot_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'whatsapp')),
  content TEXT NOT NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bot_messages_tenant_created ON bot_messages (tenant_id, created_at ASC);

-- Arqueo de caja: un turno abierto por comercio y cierres sellados.
CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  opened_by_name TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  opening_cash REAL NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  closed_by_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  closed_by_name TEXT,
  closed_at TEXT,
  expected_cash REAL,
  counted_cash REAL,
  difference REAL,
  bill_breakdown_json TEXT,
  summary_json TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cash_sessions_tenant_opened ON cash_sessions (tenant_id, opened_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_sessions_one_open ON cash_sessions (tenant_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('withdrawal', 'deposit')),
  amount REAL NOT NULL CHECK (amount > 0),
  note TEXT,
  created_by_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements (session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_tenant_created ON cash_movements (tenant_id, created_at DESC);

-- Un cierre no se puede modificar (sellado).
CREATE TRIGGER IF NOT EXISTS trg_cash_sessions_sealed BEFORE UPDATE ON cash_sessions WHEN OLD.status = 'closed' BEGIN SELECT RAISE(ABORT, 'cash_session_sealed'); END;

-- Cheap change detection for the foreground dashboard sync.
-- Single-line bodies: D1's remote SQL parser is sensitive to newlines inside
-- trigger definitions.
CREATE TRIGGER IF NOT EXISTS trg_sales_items_ai AFTER INSERT ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_sales_items_au AFTER UPDATE ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_sales_items_ad AFTER DELETE ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_notifications_ai AFTER INSERT ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_notifications_au AFTER UPDATE ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_notifications_ad AFTER DELETE ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_stock_items_ai AFTER INSERT ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_stock_items_au AFTER UPDATE ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_stock_items_ad AFTER DELETE ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_bot_messages_ai AFTER INSERT ON bot_messages BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END;
CREATE TRIGGER IF NOT EXISTS trg_bot_messages_ad AFTER DELETE ON bot_messages BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END;

