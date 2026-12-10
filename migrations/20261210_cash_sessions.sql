-- Arqueo de caja: turnos con fondo inicial, retiros/ingresos y cierres sellados.
-- Es idempotente: el worker también crea estas tablas de forma perezosa en
-- ensureDbReady(), así que sólo hace falta aplicarla en bases ya existentes.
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

CREATE TRIGGER IF NOT EXISTS trg_cash_sessions_sealed BEFORE UPDATE ON cash_sessions WHEN OLD.status = 'closed' BEGIN SELECT RAISE(ABORT, 'cash_session_sealed'); END;
