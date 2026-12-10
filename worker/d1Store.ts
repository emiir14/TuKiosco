/// <reference types="@cloudflare/workers-types" />

import type {
  AppNotification,
  ArcaWaitlistEntry,
  AssumablePaymentMethod,
  BillingCycle,
  BotChatMessage,
  CashMovement,
  CashMovementType,
  CashSession,
  CashSessionSummary,
  KioscoVoiceConfig,
  NotificationCategory,
  NotificationTargetTab,
  ParsedSaleDraft,
  PaymentMethod,
  PlanTier,
  ProductCategory,
  ReferralRecord,
  SaleEntryType,
  SaleItem,
  SaleSource,
  StockDeductionSummary,
  StockItem,
  StockMovement,
  StockMovementReason,
  StockUnit,
  SubscriptionStatus,
  SupportTicket,
  TenantProfile,
  UserRole,
  VoiceOperationType,
  VoiceUsageSummary,
} from '../src/types';
import {
  hasPlanCapability,
  normalizeBillingCycle,
  normalizePlanTier,
} from '../src/lib/plans';
import { computeStockDeltaForSale, findBestStockMatch } from '../src/lib/stockMatcher';
import {
  DEFAULT_KIOSCO_VOICE_CONFIG,
  normalizeClientDictated,
  normalizeClientKey,
} from '../src/lib/voicePostprocess';
import {
  formatEnvaseReturnedNotification,
  formatFiadoSettledNotification,
  formatSaleNotification,
  validateOwnerUserMutation,
  type OwnerUserMutationPatch,
} from '../src/lib/notifications';
import {
  normalizePhoneDigits,
  phonesMatch,
  resolveWhatsappSender,
} from '../src/lib/whatsappRouting';
import {
  CASH_DIFFERENCE_ALERT_THRESHOLD_ARS,
  computeCashDifference,
  computeCashExpected,
} from '../src/lib/cash';
import {
  checkRateLimitRow,
  computeNextFailureState,
  type RateLimitRule,
  type StoredRateLimitRow,
} from './authSecurity';
import { hashPassword, randomHex } from './crypto';
import {
  buildDemoSeedData,
  DEMO_TENANT_ID,
  type StoredProfile,
  type StoredTenant,
} from './demoSeed';

export { DEMO_OPERATOR_ID, DEMO_OWNER_ID, DEMO_TENANT_ID, TEST_USER_ID, type StoredProfile, type StoredTenant } from './demoSeed';

export type PasswordHashFn = (password: string) => Promise<string>;

const BASE_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS tenants (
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
  )`,
  `CREATE TABLE IF NOT EXISTS profiles (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles (lower(email))`,
  `CREATE INDEX IF NOT EXISTS idx_profiles_tenant ON profiles (tenant_id)`,
  `CREATE TABLE IF NOT EXISTS sales_items (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sales_tenant_created ON sales_items (tenant_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_tenant_customer ON sales_items (tenant_id, customer_key)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('sale', 'supplier', 'fiado', 'team', 'alert')),
    read INTEGER NOT NULL DEFAULT 0,
    target_tab TEXT NOT NULL,
    amount_label TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_tenant_created ON notifications (tenant_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS referrals (
    id TEXT PRIMARY KEY,
    referrer_tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    referred_tenant_id TEXT NOT NULL,
    referred_kiosco_name TEXT NOT NULL,
    referred_whatsapp_phone TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending_whatsapp', 'rewarded')),
    created_at TEXT NOT NULL,
    rewarded_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_tenant_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS arca_waitlist (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    cuit TEXT NOT NULL,
    condicion_iva TEXT NOT NULL,
    punto_venta INTEGER NOT NULL,
    contact_email TEXT NOT NULL,
    submitted_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tenant_name TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tenant_voice_configs (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tenant_voice_usages (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    usage_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS processed_idempotency (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    sale_ids_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, idempotency_key)
  )`,
  `CREATE TABLE IF NOT EXISTS usage_daily (
    day TEXT NOT NULL,
    provider TEXT NOT NULL,
    metric TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (day, provider, metric)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_usage_daily_provider_day ON usage_daily (provider, day)`,
  `CREATE TABLE IF NOT EXISTS whatsapp_senders (
    month TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    message_count INTEGER NOT NULL DEFAULT 0,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (month, sender_id)
  )`,
  `CREATE TABLE IF NOT EXISTS usage_state (
    provider TEXT NOT NULL,
    metric TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider, metric)
  )`,
  `CREATE TABLE IF NOT EXISTS provider_credentials (
    provider TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_rate_limits (
    rate_key TEXT PRIMARY KEY,
    failures INTEGER NOT NULL DEFAULT 0,
    first_failure_at TEXT NOT NULL,
    locked_until TEXT,
    updated_at TEXT NOT NULL
  )`,
];

// Tablas propias de los módulos Stock y Bot. Se mantienen en una lista
// separada para que el bootstrap pueda crearlas explícitamente en bases que
// ya existían antes de estos módulos.
const STOCK_BOT_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS stock_items (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_tenant_name ON stock_items (tenant_id, name)`,
  `CREATE TABLE IF NOT EXISTS stock_movements (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_stock_movements_tenant_created ON stock_movements (tenant_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_movements_sale ON stock_movements (sale_item_id)`,
  `CREATE TABLE IF NOT EXISTS bot_messages (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'whatsapp')),
    content TEXT NOT NULL,
    created_by_name TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bot_messages_tenant_created ON bot_messages (tenant_id, created_at ASC)`,
];

// Arqueo de caja: una sesión (turno) abierta por vez y movimientos manuales
// (retiros/ingresos de cambio). Los cierres quedan sellados.
const CASH_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS cash_sessions (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cash_sessions_tenant_opened ON cash_sessions (tenant_id, opened_at DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_sessions_one_open ON cash_sessions (tenant_id) WHERE status = 'open'`,
  `CREATE TABLE IF NOT EXISTS cash_movements (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('withdrawal', 'deposit')),
    amount REAL NOT NULL CHECK (amount > 0),
    note TEXT,
    created_by_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements (session_id, created_at ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_cash_movements_tenant_created ON cash_movements (tenant_id, created_at DESC)`,
  // Un cierre no se puede modificar (sellado). La apertura sí pasa a cerrada.
  `CREATE TRIGGER IF NOT EXISTS trg_cash_sessions_sealed BEFORE UPDATE ON cash_sessions WHEN OLD.status = 'closed' BEGIN SELECT RAISE(ABORT, 'cash_session_sealed'); END`,
];

const SCHEMA_STATEMENTS = [
  ...BASE_SCHEMA_STATEMENTS,
  ...STOCK_BOT_SCHEMA_STATEMENTS,
  ...CASH_SCHEMA_STATEMENTS,
];

// Bump tenants.data_version on every dashboard-visible mutation so the
// foreground sync can cheaply detect changes without scanning whole tables.
// Single-line bodies: D1's remote SQL parser is sensitive to newlines inside
// trigger definitions.
const SYNC_TRIGGER_STATEMENTS = [
  `CREATE TRIGGER IF NOT EXISTS trg_sales_items_ai AFTER INSERT ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_sales_items_au AFTER UPDATE ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_sales_items_ad AFTER DELETE ON sales_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_notifications_ai AFTER INSERT ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_notifications_au AFTER UPDATE ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_notifications_ad AFTER DELETE ON notifications BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_stock_items_ai AFTER INSERT ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_stock_items_au AFTER UPDATE ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_stock_items_ad AFTER DELETE ON stock_items BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_bot_messages_ai AFTER INSERT ON bot_messages BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = NEW.tenant_id; END`,
  `CREATE TRIGGER IF NOT EXISTS trg_bot_messages_ad AFTER DELETE ON bot_messages BEGIN UPDATE tenants SET data_version = data_version + 1 WHERE id = OLD.tenant_id; END`,
];

const bootstrappedDbs = new WeakSet<object>();

async function ensureDbReady(db: D1Database): Promise<void> {
  if (bootstrappedDbs.has(db)) return;

  let existingDemo: { id: string } | null = null;
  try {
    existingDemo = await db
      .prepare('SELECT id FROM tenants WHERE id = ?')
      .bind(DEMO_TENANT_ID)
      .first<{ id: string }>();
  } catch {
    await db.batch([
      ...SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)),
      ...SYNC_TRIGGER_STATEMENTS.map((sql) => db.prepare(sql)),
    ]);
    existingDemo = await db
      .prepare('SELECT id FROM tenants WHERE id = ?')
      .bind(DEMO_TENANT_ID)
      .first<{ id: string }>();
  }

  if (!existingDemo) {
    await seedDemoIntoDb(db);
  }

  // Existing databases created before data_version existed need a one-time
  // migration; fresh databases already include the column and triggers.
  const tenantColumns = await db
    .prepare('PRAGMA table_info(tenants)')
    .all<{ name?: string }>();
  const hasDataVersion = (tenantColumns.results || []).some(
    (column) => column.name === 'data_version'
  );
  if (!hasDataVersion) {
    await db.batch([
      db.prepare(
        'ALTER TABLE tenants ADD COLUMN data_version INTEGER NOT NULL DEFAULT 0'
      ),
      ...SYNC_TRIGGER_STATEMENTS.map((sql) => db.prepare(sql)),
    ]);
  }

  const hasPlanTier = (tenantColumns.results || []).some(
    (column) => column.name === 'plan_tier'
  );
  if (!hasPlanTier) {
    await db.batch([
      db.prepare(
        "ALTER TABLE tenants ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'base'"
      ),
      db
        .prepare("UPDATE tenants SET plan_tier = 'stock' WHERE id = ?")
        .bind(DEMO_TENANT_ID),
    ]);
  }

  const hasBillingCycle = (tenantColumns.results || []).some(
    (column) => column.name === 'billing_cycle'
  );
  if (!hasBillingCycle) {
    await db
      .prepare(
        "ALTER TABLE tenants ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly'"
      )
      .run();
  }

  // Existing databases created before payment_method_inferred existed need a
  // one-time migration; fresh databases already include the column.
  const saleColumns = await db
    .prepare('PRAGMA table_info(sales_items)')
    .all<{ name?: string }>();
  const hasPaymentMethodInferred = (saleColumns.results || []).some(
    (column) => column.name === 'payment_method_inferred'
  );
  if (!hasPaymentMethodInferred) {
    await db
      .prepare(
        'ALTER TABLE sales_items ADD COLUMN payment_method_inferred INTEGER NOT NULL DEFAULT 0'
      )
      .run();
  }

  // Ensure newer tables & triggers exist on pre-existing D1/SQLite files.
  await db.batch([
    ...STOCK_BOT_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)),
    ...CASH_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)),
    ...SYNC_TRIGGER_STATEMENTS.map((sql) => db.prepare(sql)),
  ]);

  // Ensure demo tenant has its seeded stock catalog even on upgraded databases.
  const demoStockCount = await db
    .prepare('SELECT COUNT(*) as cnt FROM stock_items WHERE tenant_id = ?')
    .bind(DEMO_TENANT_ID)
    .first<{ cnt: number }>();
  if ((demoStockCount?.cnt || 0) === 0) {
    const seed = await buildDemoSeedData();
    const demoUpgradeStmts: D1PreparedStatement[] = [];
    for (const st of seed.stockItems) {
      demoUpgradeStmts.push(buildInsertStockItemStatement(db, st));
    }
    const demoBotCount = await db
      .prepare('SELECT COUNT(*) as cnt FROM bot_messages WHERE tenant_id = ?')
      .bind(DEMO_TENANT_ID)
      .first<{ cnt: number }>();
    if ((demoBotCount?.cnt || 0) === 0) {
      for (const bm of seed.botMessages) {
        demoUpgradeStmts.push(buildInsertBotMessageStatement(db, bm));
      }
    }
    if (demoUpgradeStmts.length > 0) {
      await db.batch(demoUpgradeStmts);
    }
  }

  bootstrappedDbs.add(db);
}

async function seedDemoIntoDb(db: D1Database): Promise<void> {
  const seed = await buildDemoSeedData();
  const stmts: D1PreparedStatement[] = [];

  stmts.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO tenants (
          id, name, owner_email, whatsapp_phone, webhook_token, is_demo,
          plan_tier, billing_cycle, subscription_status, paused_at, referral_code, referred_by_tenant_id,
          referral_bonus_months, whatsapp_activated, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        seed.tenant.id,
        seed.tenant.name,
        seed.tenant.ownerEmail,
        seed.tenant.whatsappPhone,
        seed.tenant.webhookToken,
        1,
        seed.tenant.planTier || 'stock',
        seed.tenant.billingCycle || 'monthly',
        seed.tenant.subscriptionStatus || 'active',
        seed.tenant.pausedAt || null,
        seed.tenant.referralCode || 'ELSOL-1MES',
        seed.tenant.referredByTenantId || null,
        seed.tenant.referralBonusMonths || 1,
        seed.tenant.whatsappActivated ? 1 : 0,
        seed.tenant.createdAt
      )
  );

  for (const p of seed.profiles) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO profiles (
            id, tenant_id, full_name, email, password_hash, role, active,
            whatsapp_phone, shift_start, shift_end, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          p.id,
          p.tenantId,
          p.fullName,
          p.email,
          p.passwordHash,
          p.role,
          p.active ? 1 : 0,
          p.whatsappPhone || null,
          p.shiftStart || null,
          p.shiftEnd || null,
          p.createdAt
        )
    );
  }

  for (const s of seed.sales) {
    stmts.push(buildInsertSaleStatement(db, s));
  }

  for (const n of seed.notifications) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO notifications (
            id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          n.id,
          n.tenantId,
          n.title,
          n.body,
          n.category,
          n.read ? 1 : 0,
          n.targetTab,
          n.amountLabel || null,
          n.createdAt
        )
    );
  }

  for (const r of seed.referrals) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO referrals (
            id, referrer_tenant_id, referred_tenant_id, referred_kiosco_name,
            referred_whatsapp_phone, status, created_at, rewarded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          r.id,
          r.referrerTenantId,
          r.referredTenantId,
          r.referredKioscoName,
          r.referredWhatsappPhone,
          r.status,
          r.createdAt,
          r.rewardedAt || null
        )
    );
  }

  for (const st of seed.stockItems) {
    stmts.push(buildInsertStockItemStatement(db, st));
  }

  for (const bm of seed.botMessages) {
    stmts.push(buildInsertBotMessageStatement(db, bm));
  }

  await db.batch(stmts);
}

export async function ensureDemoDatesFresh(db: D1Database): Promise<void> {
  await ensureDbReady(db);
  const nowCheck = new Date();
  const rows = await db
    .prepare(
      `SELECT created_at FROM sales_items WHERE tenant_id = ? AND id LIKE 'sale-demo-%'`
    )
    .bind(DEMO_TENANT_ID)
    .all<{ created_at: string }>();

  const hasTodayDemoSale = (rows.results || []).some((row) => {
    const d = new Date(row.created_at);
    return (
      d.getFullYear() === nowCheck.getFullYear() &&
      d.getMonth() === nowCheck.getMonth() &&
      d.getDate() === nowCheck.getDate()
    );
  });
  if (hasTodayDemoSale) return;

  const seed = await buildDemoSeedData();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`DELETE FROM sales_items WHERE tenant_id = ? AND id LIKE 'sale-demo-%'`)
      .bind(DEMO_TENANT_ID),
    db
      .prepare(`DELETE FROM notifications WHERE tenant_id = ? AND id LIKE 'notif-demo-%'`)
      .bind(DEMO_TENANT_ID),
  ];
  for (const s of seed.sales) {
    stmts.push(buildInsertSaleStatement(db, s));
  }
  for (const n of seed.notifications) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO notifications (
            id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          n.id,
          n.tenantId,
          n.title,
          n.body,
          n.category,
          n.read ? 1 : 0,
          n.targetTab,
          n.amountLabel || null,
          n.createdAt
        )
    );
  }
  await db.batch(stmts);
}

function mapTenantRow(row: Record<string, unknown>): StoredTenant {
  return {
    id: String(row.id),
    name: String(row.name),
    ownerEmail: String(row.owner_email),
    whatsappPhone: String(row.whatsapp_phone || '+54 9 11 0000-0000'),
    webhookToken: String(row.webhook_token),
    isDemo: Boolean(row.is_demo),
    planTier: normalizePlanTier(
      row.plan_tier !== undefined && row.plan_tier !== null
        ? String(row.plan_tier)
        : row.is_demo
        ? 'stock'
        : 'base'
    ),
    billingCycle: normalizeBillingCycle(
      row.billing_cycle !== undefined && row.billing_cycle !== null
        ? String(row.billing_cycle)
        : 'monthly'
    ),
    subscriptionStatus: (row.subscription_status as SubscriptionStatus) || 'active',
    ...(row.paused_at ? { pausedAt: String(row.paused_at) } : {}),
    ...(row.referral_code ? { referralCode: String(row.referral_code) } : {}),
    ...(row.referred_by_tenant_id
      ? { referredByTenantId: String(row.referred_by_tenant_id) }
      : {}),
    referralBonusMonths: Number(row.referral_bonus_months || 0),
    whatsappActivated: Boolean(row.whatsapp_activated),
    createdAt: String(row.created_at),
  };
}

function mapProfileRow(row: Record<string, unknown>): StoredProfile {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    fullName: String(row.full_name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    role: row.role as UserRole,
    active: Boolean(row.active),
    ...(row.whatsapp_phone ? { whatsappPhone: String(row.whatsapp_phone) } : {}),
    ...(row.shift_start ? { shiftStart: String(row.shift_start) } : {}),
    ...(row.shift_end ? { shiftEnd: String(row.shift_end) } : {}),
    createdAt: String(row.created_at),
  };
}

function mapSaleRow(row: Record<string, unknown>): SaleItem {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    createdByProfileId: String(row.created_by_profile_id || ''),
    createdByName: String(row.created_by_name),
    productName: String(row.product_name),
    category: (row.category as ProductCategory) || 'Varios',
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    totalPrice: Number(row.total_price),
    paymentMethod: (row.payment_method as PaymentMethod) || 'Efectivo',
    ...(row.payment_method_inferred ? { paymentMethodInferred: true } : {}),
    source: row.source as SaleSource,
    entryType: (row.entry_type as SaleEntryType) || 'sale',
    ...(row.operation_type
      ? { operationType: row.operation_type as VoiceOperationType }
      : {}),
    ...(row.customer_name ? { customerName: String(row.customer_name) } : {}),
    ...(row.customer_key ? { customerKey: String(row.customer_key) } : {}),
    ...(row.supplier_name ? { supplierName: String(row.supplier_name) } : {}),
    ...(row.comprobante ? { comprobante: String(row.comprobante) } : {}),
    ...(row.envase_tipo ? { envaseTipo: String(row.envase_tipo) } : {}),
    ...(row.fiado_paid ? { fiadoPaid: true } : {}),
    ...(row.fiado_paid_method
      ? {
          fiadoPaidMethod: row.fiado_paid_method as Exclude<PaymentMethod, 'Fiado'>,
        }
      : {}),
    ...(row.fiado_settled_at ? { fiadoSettledAt: String(row.fiado_settled_at) } : {}),
    ...(row.envase_returned ? { envaseReturned: true } : {}),
    ...(row.envase_returned_at
      ? { envaseReturnedAt: String(row.envase_returned_at) }
      : {}),
    ...(Number(row.edit_count || 0) > 0 ? { editCount: Number(row.edit_count) } : {}),
    ...(row.previous_total_price !== null && row.previous_total_price !== undefined
      ? { previousTotalPrice: Number(row.previous_total_price) }
      : {}),
    ...(row.last_edited_by_name
      ? { lastEditedByName: String(row.last_edited_by_name) }
      : {}),
    ...(row.last_edited_by_role
      ? { lastEditedByRole: row.last_edited_by_role as UserRole }
      : {}),
    ...(row.raw_transcript ? { rawTranscript: String(row.raw_transcript) } : {}),
    ...(row.voice_model ? { voiceModel: String(row.voice_model) } : {}),
    ...(row.voice_audio_seconds !== null && row.voice_audio_seconds !== undefined
      ? { voiceAudioSeconds: Number(row.voice_audio_seconds) }
      : {}),
    ...(row.voice_latency_ms !== null && row.voice_latency_ms !== undefined
      ? { voiceLatencyMs: Number(row.voice_latency_ms) }
      : {}),
    ...(row.voice_estimated_cost_usd !== null &&
    row.voice_estimated_cost_usd !== undefined
      ? { voiceEstimatedCostUsd: Number(row.voice_estimated_cost_usd) }
      : {}),
    ...(row.idempotency_key ? { idempotencyKey: String(row.idempotency_key) } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    title: String(row.title),
    body: String(row.body),
    category: row.category as NotificationCategory,
    read: Boolean(row.read),
    targetTab: row.target_tab as NotificationTargetTab,
    ...(row.amount_label ? { amountLabel: String(row.amount_label) } : {}),
    createdAt: String(row.created_at),
  };
}

function buildInsertSaleStatement(db: D1Database, item: SaleItem): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO sales_items (
        id, tenant_id, created_by_profile_id, created_by_name, product_name, category,
        quantity, unit_price, total_price, payment_method, payment_method_inferred,
        source, entry_type,
        operation_type, customer_name, customer_key, supplier_name, comprobante,
        envase_tipo, fiado_paid, fiado_paid_method, fiado_settled_at,
        envase_returned, envase_returned_at, edit_count, previous_total_price,
        last_edited_by_name, last_edited_by_role, raw_transcript, voice_model,
        voice_audio_seconds, voice_latency_ms, voice_estimated_cost_usd,
        idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      item.id,
      item.tenantId,
      item.createdByProfileId || null,
      item.createdByName,
      item.productName,
      item.category,
      item.quantity,
      item.unitPrice,
      item.totalPrice,
      item.paymentMethod,
      item.paymentMethodInferred ? 1 : 0,
      item.source,
      item.entryType || 'sale',
      item.operationType || null,
      item.customerName || null,
      item.customerKey || null,
      item.supplierName || null,
      item.comprobante || null,
      item.envaseTipo || null,
      item.fiadoPaid ? 1 : 0,
      item.fiadoPaidMethod || null,
      item.fiadoSettledAt || null,
      item.envaseReturned ? 1 : 0,
      item.envaseReturnedAt || null,
      item.editCount || 0,
      item.previousTotalPrice ?? null,
      item.lastEditedByName || null,
      item.lastEditedByRole || null,
      item.rawTranscript || null,
      item.voiceModel || null,
      item.voiceAudioSeconds ?? null,
      item.voiceLatencyMs ?? null,
      item.voiceEstimatedCostUsd ?? null,
      item.idempotencyKey || null,
      item.createdAt,
      item.updatedAt
    );
}

function mapStockItemRow(row: Record<string, unknown>): StockItem {
  let aliases: string[] = [];
  if (typeof row.aliases_json === 'string') {
    try {
      const parsed = JSON.parse(row.aliases_json);
      if (Array.isArray(parsed)) {
        aliases = parsed.map((a) => String(a).trim()).filter(Boolean);
      }
    } catch {
      aliases = [];
    }
  }
  const rawUnit = String(row.unit || 'unidad');
  const unit: StockUnit =
    rawUnit === 'kg' || rawUnit === 'g' || rawUnit === 'litro' ? rawUnit : 'unidad';

  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    category: (row.category as ProductCategory) || 'Varios',
    unit,
    quantity: Number(row.quantity || 0),
    minQuantity: Number(row.min_quantity ?? 5),
    ...(row.sale_price !== null && row.sale_price !== undefined
      ? { salePrice: Number(row.sale_price) }
      : {}),
    ...(row.cost_price !== null && row.cost_price !== undefined
      ? { costPrice: Number(row.cost_price) }
      : {}),
    aliases,
    updatedAt: String(row.updated_at),
    createdAt: String(row.created_at),
  };
}

function mapStockMovementRow(row: Record<string, unknown>): StockMovement {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    stockItemId: String(row.stock_item_id),
    stockItemName: String(row.stock_item_name),
    ...(row.sale_item_id ? { saleItemId: String(row.sale_item_id) } : {}),
    delta: Number(row.delta || 0),
    previousQuantity: Number(row.previous_quantity || 0),
    newQuantity: Number(row.new_quantity || 0),
    reason: (row.reason as StockMovementReason) || 'manual_adjustment',
    ...(row.note ? { note: String(row.note) } : {}),
    createdByName: String(row.created_by_name),
    createdAt: String(row.created_at),
  };
}

function mapBotMessageRow(row: Record<string, unknown>): BotChatMessage {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    role: row.role === 'assistant' ? 'assistant' : 'user',
    channel: row.channel === 'whatsapp' ? 'whatsapp' : 'web',
    content: String(row.content),
    ...(row.created_by_name ? { createdByName: String(row.created_by_name) } : {}),
    createdAt: String(row.created_at),
  };
}

function buildInsertStockItemStatement(db: D1Database, item: StockItem): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO stock_items (
        id, tenant_id, name, category, unit, quantity, min_quantity,
        sale_price, cost_price, aliases_json, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      item.id,
      item.tenantId,
      item.name,
      item.category,
      item.unit,
      item.quantity,
      item.minQuantity,
      item.salePrice ?? null,
      item.costPrice ?? null,
      JSON.stringify(item.aliases || []),
      item.updatedAt,
      item.createdAt
    );
}

function buildInsertBotMessageStatement(
  db: D1Database,
  msg: BotChatMessage
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO bot_messages (
        id, tenant_id, role, channel, content, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      msg.id,
      msg.tenantId,
      msg.role,
      msg.channel,
      msg.content,
      msg.createdByName || null,
      msg.createdAt
    );
}

function generateReferralCode(kioscoName: string): string {
  const clean = kioscoName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6);
  const suffix = randomHex(2).toUpperCase();
  return `${clean || 'KIOSCO'}-${suffix}`;
}

export function sanitizeProfile(profile: StoredProfile): TenantProfile {
  const { passwordHash: _ph, ...rest } = profile;
  return rest;
}

export async function getTenantById(
  db: D1Database,
  tenantId: string
): Promise<StoredTenant | undefined> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT * FROM tenants WHERE id = ?')
    .bind(tenantId)
    .first<Record<string, unknown>>();
  return row ? mapTenantRow(row) : undefined;
}

export async function getActiveAuthContext(
  db: D1Database,
  profileId: string,
  tenantId: string
): Promise<{ profile: StoredProfile; tenant: StoredTenant } | null> {
  await ensureDbReady(db);
  const row = await db
    .prepare(
      `SELECT
        p.id AS p_id,
        p.tenant_id AS p_tenant_id,
        p.full_name AS p_full_name,
        p.email AS p_email,
        p.password_hash AS p_password_hash,
        p.role AS p_role,
        p.active AS p_active,
        p.whatsapp_phone AS p_whatsapp_phone,
        p.shift_start AS p_shift_start,
        p.shift_end AS p_shift_end,
        p.created_at AS p_created_at,
        t.id AS t_id,
        t.name AS t_name,
        t.owner_email AS t_owner_email,
        t.whatsapp_phone AS t_whatsapp_phone,
        t.webhook_token AS t_webhook_token,
        t.is_demo AS t_is_demo,
        t.plan_tier AS t_plan_tier,
        t.billing_cycle AS t_billing_cycle,
        t.subscription_status AS t_subscription_status,
        t.paused_at AS t_paused_at,
        t.referral_code AS t_referral_code,
        t.referred_by_tenant_id AS t_referred_by_tenant_id,
        t.referral_bonus_months AS t_referral_bonus_months,
        t.whatsapp_activated AS t_whatsapp_activated,
        t.created_at AS t_created_at
      FROM profiles p
      INNER JOIN tenants t ON t.id = p.tenant_id
      WHERE p.id = ? AND p.tenant_id = ? AND p.active = 1
      LIMIT 1`
    )
    .bind(profileId, tenantId)
    .first<Record<string, unknown>>();

  if (!row) return null;

  return {
    profile: mapProfileRow({
      id: row.p_id,
      tenant_id: row.p_tenant_id,
      full_name: row.p_full_name,
      email: row.p_email,
      password_hash: row.p_password_hash,
      role: row.p_role,
      active: row.p_active,
      whatsapp_phone: row.p_whatsapp_phone,
      shift_start: row.p_shift_start,
      shift_end: row.p_shift_end,
      created_at: row.p_created_at,
    }),
    tenant: mapTenantRow({
      id: row.t_id,
      name: row.t_name,
      owner_email: row.t_owner_email,
      whatsapp_phone: row.t_whatsapp_phone,
      webhook_token: row.t_webhook_token,
      is_demo: row.t_is_demo,
      plan_tier: row.t_plan_tier,
      billing_cycle: row.t_billing_cycle,
      subscription_status: row.t_subscription_status,
      paused_at: row.t_paused_at,
      referral_code: row.t_referral_code,
      referred_by_tenant_id: row.t_referred_by_tenant_id,
      referral_bonus_months: row.t_referral_bonus_months,
      whatsapp_activated: row.t_whatsapp_activated,
      created_at: row.t_created_at,
    }),
  };
}

export async function getProfilesForTenant(
  db: D1Database,
  tenantId: string
): Promise<TenantProfile[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare('SELECT * FROM profiles WHERE tenant_id = ? ORDER BY created_at ASC')
    .bind(tenantId)
    .all<Record<string, unknown>>();
  return (res.results || []).map((row) => sanitizeProfile(mapProfileRow(row)));
}

export async function findProfileByEmail(
  db: D1Database,
  email: string
): Promise<StoredProfile | undefined> {
  await ensureDbReady(db);
  const normalized = email.trim().toLowerCase();
  const row = await db
    .prepare('SELECT * FROM profiles WHERE lower(email) = ? LIMIT 1')
    .bind(normalized)
    .first<Record<string, unknown>>();
  return row ? mapProfileRow(row) : undefined;
}

async function getTenantByReferralCode(
  db: D1Database,
  code: string
): Promise<StoredTenant | undefined> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return undefined;
  const row = await db
    .prepare('SELECT * FROM tenants WHERE upper(referral_code) = ? LIMIT 1')
    .bind(normalized)
    .first<Record<string, unknown>>();
  return row ? mapTenantRow(row) : undefined;
}

async function isWhatsappPhoneTaken(
  db: D1Database,
  phone: string,
  excludeProfileId?: string,
  allowOwnTenantId?: string
): Promise<boolean> {
  if (normalizePhoneDigits(phone).length < 7) return false;
  const [profilesRes, tenantsRes] = await db.batch([
    db.prepare(
      'SELECT id, whatsapp_phone FROM profiles WHERE active = 1 AND whatsapp_phone IS NOT NULL'
    ),
    db.prepare('SELECT id, whatsapp_phone FROM tenants'),
  ]);

  const takenByProfile = ((profilesRes.results || []) as Array<Record<string, unknown>>).some(
    (p) =>
      String(p.id) !== excludeProfileId &&
      Boolean(p.whatsapp_phone) &&
      phonesMatch(String(p.whatsapp_phone), phone)
  );
  if (takenByProfile) return true;

  return ((tenantsRes.results || []) as Array<Record<string, unknown>>).some(
    (t) =>
      String(t.id) !== allowOwnTenantId &&
      phonesMatch(String(t.whatsapp_phone || ''), phone)
  );
}

export async function resolveWhatsappSenderForWebhook(
  db: D1Database,
  fromPhone?: string,
  tokenHeader?: string,
  allowUnscopedPhoneLookup: boolean = true
): Promise<{
  tenant: StoredTenant;
  profile: TenantProfile;
  matchedBy: 'profile_phone' | 'tenant_phone' | 'webhook_token';
} | null> {
  await ensureDbReady(db);
  const cleanToken = (tokenHeader || '').trim();
  if (!allowUnscopedPhoneLookup && !cleanToken) {
    return null;
  }

  if (cleanToken) {
    const tokenRow = await db
      .prepare('SELECT * FROM tenants WHERE webhook_token = ? LIMIT 1')
      .bind(cleanToken)
      .first<Record<string, unknown>>();
    if (tokenRow) {
      const tokenTenant = mapTenantRow(tokenRow);
      const profilesRes = await db
        .prepare('SELECT * FROM profiles WHERE tenant_id = ? AND active = 1')
        .bind(tokenTenant.id)
        .all<Record<string, unknown>>();
      const scopedProfiles = (profilesRes.results || []).map(mapProfileRow);
      const resolved = resolveWhatsappSender({
        fromPhone,
        tokenTenant,
        tenants: [tokenTenant],
        profiles: scopedProfiles,
      });
      if (!resolved) return null;
      return {
        tenant: resolved.tenant,
        profile: sanitizeProfile(resolved.profile),
        matchedBy: resolved.matchedBy,
      };
    }
    if (!allowUnscopedPhoneLookup) {
      return null;
    }
  }

  const [tenantsRes, profilesRes] = await db.batch([
    db.prepare('SELECT * FROM tenants'),
    db.prepare('SELECT * FROM profiles WHERE active = 1'),
  ]);
  const tenants = ((tenantsRes.results || []) as Array<Record<string, unknown>>).map(
    mapTenantRow
  );
  const profiles = ((profilesRes.results || []) as Array<Record<string, unknown>>).map(
    mapProfileRow
  );

  const resolved = resolveWhatsappSender({
    fromPhone,
    tokenTenant: undefined,
    tenants,
    profiles,
  });
  if (!resolved) return null;
  return {
    tenant: resolved.tenant,
    profile: sanitizeProfile(resolved.profile),
    matchedBy: resolved.matchedBy,
  };
}

export async function createTenantAndOwner(
  db: D1Database,
  input: {
    kioscoName: string;
    ownerName: string;
    email: string;
    password: string;
    whatsappPhone: string;
    referralCode?: string;
    planTier?: PlanTier;
    billingCycle?: BillingCycle;
  },
  hashPasswordFn: PasswordHashFn = hashPassword
): Promise<{ tenant: StoredTenant; profile: TenantProfile }> {
  await ensureDbReady(db);
  const normalizedEmail = input.email.trim().toLowerCase();
  if (await findProfileByEmail(db, normalizedEmail)) {
    throw new Error('EMAIL_EXISTS');
  }

  const tenantId = crypto.randomUUID();
  const profileId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const referrer = input.referralCode
    ? await getTenantByReferralCode(db, input.referralCode)
    : undefined;
  const planTier = normalizePlanTier(input.planTier);
  const billingCycle = normalizeBillingCycle(input.billingCycle);

  const tenant: StoredTenant = {
    id: tenantId,
    name: input.kioscoName.trim(),
    ownerEmail: normalizedEmail,
    whatsappPhone: input.whatsappPhone.trim() || '+54 9 11 0000-0000',
    webhookToken: `kv_${randomHex(6)}`,
    isDemo: false,
    planTier,
    billingCycle,
    subscriptionStatus: 'active',
    referralCode: generateReferralCode(input.kioscoName),
    ...(referrer ? { referredByTenantId: referrer.id } : {}),
    referralBonusMonths: 0,
    whatsappActivated: false,
    createdAt: nowIso,
  };

  const passwordHash = await hashPasswordFn(input.password);
  const profile: StoredProfile = {
    id: profileId,
    tenantId,
    fullName: input.ownerName.trim(),
    email: normalizedEmail,
    passwordHash,
    role: 'owner',
    active: true,
    whatsappPhone: tenant.whatsappPhone,
    createdAt: nowIso,
  };

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO tenants (
          id, name, owner_email, whatsapp_phone, webhook_token, is_demo,
          plan_tier, billing_cycle, subscription_status, paused_at, referral_code, referred_by_tenant_id,
          referral_bonus_months, whatsapp_activated, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        tenant.id,
        tenant.name,
        tenant.ownerEmail,
        tenant.whatsappPhone,
        tenant.webhookToken,
        0,
        planTier,
        billingCycle,
        'active',
        null,
        tenant.referralCode || null,
        tenant.referredByTenantId || null,
        0,
        0,
        nowIso
      ),
    db
      .prepare(
        `INSERT INTO profiles (
          id, tenant_id, full_name, email, password_hash, role, active,
          whatsapp_phone, shift_start, shift_end, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        profile.id,
        profile.tenantId,
        profile.fullName,
        profile.email,
        profile.passwordHash,
        profile.role,
        1,
        profile.whatsappPhone || null,
        null,
        null,
        nowIso
      ),
  ];

  if (referrer) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO referrals (
            id, referrer_tenant_id, referred_tenant_id, referred_kiosco_name,
            referred_whatsapp_phone, status, created_at, rewarded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `ref_${crypto.randomUUID().slice(0, 8)}`,
          referrer.id,
          tenantId,
          tenant.name,
          tenant.whatsappPhone,
          'pending_whatsapp',
          nowIso,
          null
        )
    );
  }

  await db.batch(stmts);
  return { tenant, profile: sanitizeProfile(profile) };
}

export async function createSubProfile(
  db: D1Database,
  input: {
    tenantId: string;
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    whatsappPhone?: string;
    shiftStart?: string;
    shiftEnd?: string;
  },
  hashPasswordFn: PasswordHashFn = hashPassword
): Promise<TenantProfile> {
  await ensureDbReady(db);
  const normalizedEmail = input.email.trim().toLowerCase();
  if (await findProfileByEmail(db, normalizedEmail)) {
    throw new Error('EMAIL_EXISTS');
  }

  const cleanPhone = input.whatsappPhone?.trim() || '';
  if (
    cleanPhone &&
    (await isWhatsappPhoneTaken(
      db,
      cleanPhone,
      undefined,
      input.role === 'owner' ? input.tenantId : undefined
    ))
  ) {
    throw new Error('PHONE_EXISTS');
  }

  const profileId = crypto.randomUUID();
  const passwordHash = await hashPasswordFn(input.password);
  const nowIso = new Date().toISOString();

  const profile: StoredProfile = {
    id: profileId,
    tenantId: input.tenantId,
    fullName: input.fullName.trim(),
    email: normalizedEmail,
    passwordHash,
    role: input.role,
    active: true,
    ...(cleanPhone ? { whatsappPhone: cleanPhone } : {}),
    ...(input.shiftStart?.trim() ? { shiftStart: input.shiftStart.trim() } : {}),
    ...(input.shiftEnd?.trim() ? { shiftEnd: input.shiftEnd.trim() } : {}),
    createdAt: nowIso,
  };

  await db
    .prepare(
      `INSERT INTO profiles (
        id, tenant_id, full_name, email, password_hash, role, active,
        whatsapp_phone, shift_start, shift_end, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      profile.id,
      profile.tenantId,
      profile.fullName,
      profile.email,
      profile.passwordHash,
      profile.role,
      1,
      profile.whatsappPhone || null,
      profile.shiftStart || null,
      profile.shiftEnd || null,
      profile.createdAt
    )
    .run();

  return sanitizeProfile(profile);
}

export async function updateProfileByOwner(
  db: D1Database,
  actorId: string,
  actorRole: UserRole,
  profileId: string,
  tenantId: string,
  patch: OwnerUserMutationPatch
): Promise<TenantProfile | null> {
  await ensureDbReady(db);
  const tenantProfilesRows = await db
    .prepare('SELECT * FROM profiles WHERE tenant_id = ?')
    .bind(tenantId)
    .all<Record<string, unknown>>();
  const storedList = (tenantProfilesRows.results || []).map(mapProfileRow);
  const existing = storedList.find((p) => p.id === profileId);
  if (!existing) return null;

  const validation = validateOwnerUserMutation({
    actorId,
    actorRole,
    targetProfile: sanitizeProfile(existing),
    allProfiles: storedList.map(sanitizeProfile),
    patch,
  });
  if (!validation.ok) {
    const err = new Error(validation.message);
    err.name = validation.code;
    throw err;
  }

  let nextPhone = existing.whatsappPhone;
  const stmts: D1PreparedStatement[] = [];
  if (patch.whatsappPhone !== undefined) {
    const cleanPhone = patch.whatsappPhone.trim();
    if (
      cleanPhone &&
      (await isWhatsappPhoneTaken(
        db,
        cleanPhone,
        profileId,
        (patch.role || existing.role) === 'owner' ? tenantId : undefined
      ))
    ) {
      throw new Error('PHONE_EXISTS');
    }
    nextPhone = cleanPhone || undefined;
    if ((patch.role || existing.role) === 'owner' && cleanPhone) {
      const tenant = await getTenantById(db, tenantId);
      if (tenant && !tenant.isDemo) {
        stmts.push(
          db
            .prepare('UPDATE tenants SET whatsapp_phone = ? WHERE id = ?')
            .bind(cleanPhone, tenantId)
        );
      }
    }
  }

  const updated: StoredProfile = {
    ...existing,
    fullName:
      patch.fullName !== undefined && patch.fullName.trim()
        ? patch.fullName.trim()
        : existing.fullName,
    role:
      patch.role === 'owner' || patch.role === 'operador'
        ? patch.role
        : existing.role,
    active:
      typeof patch.active === 'boolean' ? patch.active : existing.active,
    whatsappPhone: nextPhone,
    shiftStart:
      patch.shiftStart !== undefined
        ? patch.shiftStart.trim() || undefined
        : existing.shiftStart,
    shiftEnd:
      patch.shiftEnd !== undefined
        ? patch.shiftEnd.trim() || undefined
        : existing.shiftEnd,
  };

  stmts.push(
    db
      .prepare(
        `UPDATE profiles SET
          full_name = ?, role = ?, active = ?, whatsapp_phone = ?, shift_start = ?, shift_end = ?
        WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        updated.fullName,
        updated.role,
        updated.active ? 1 : 0,
        updated.whatsappPhone || null,
        updated.shiftStart || null,
        updated.shiftEnd || null,
        profileId,
        tenantId
      )
  );

  await db.batch(stmts);
  return sanitizeProfile(updated);
}

export async function deleteProfileByOwner(
  db: D1Database,
  actorId: string,
  actorRole: UserRole,
  profileId: string,
  tenantId: string
): Promise<boolean> {
  await ensureDbReady(db);
  const tenantProfilesRows = await db
    .prepare('SELECT * FROM profiles WHERE tenant_id = ?')
    .bind(tenantId)
    .all<Record<string, unknown>>();
  const storedList = (tenantProfilesRows.results || []).map(mapProfileRow);
  const existing = storedList.find((p) => p.id === profileId);
  if (!existing) return false;

  const validation = validateOwnerUserMutation({
    actorId,
    actorRole,
    targetProfile: sanitizeProfile(existing),
    allProfiles: storedList.map(sanitizeProfile),
    patch: { deleteRequested: true },
  });
  if (!validation.ok) {
    const err = new Error(validation.message);
    err.name = validation.code;
    throw err;
  }

  await db
    .prepare('DELETE FROM profiles WHERE id = ? AND tenant_id = ?')
    .bind(profileId, tenantId)
    .run();
  return true;
}

export async function listNotificationsForTenant(
  db: D1Database,
  tenantId: string
): Promise<AppNotification[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare(
      'SELECT * FROM notifications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100'
    )
    .bind(tenantId)
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapNotificationRow);
}

export async function createNotification(
  db: D1Database,
  input: {
    tenantId: string;
    title: string;
    body: string;
    category: NotificationCategory;
    targetTab: NotificationTargetTab;
    amountLabel?: string;
  }
): Promise<AppNotification> {
  await ensureDbReady(db);
  const note: AppNotification = {
    id: `notif_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: input.tenantId,
    title: input.title,
    body: input.body,
    category: input.category,
    read: false,
    targetTab: input.targetTab,
    ...(input.amountLabel ? { amountLabel: input.amountLabel } : {}),
    createdAt: new Date().toISOString(),
  };

  await db.batch([
    db
      .prepare(
        `INSERT INTO notifications (
          id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        note.id,
        note.tenantId,
        note.title,
        note.body,
        note.category,
        0,
        note.targetTab,
        note.amountLabel || null,
        note.createdAt
      ),
    db
      .prepare(
        `DELETE FROM notifications WHERE tenant_id = ? AND id NOT IN (
          SELECT id FROM notifications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100
        )`
      )
      .bind(input.tenantId, input.tenantId),
  ]);

  return note;
}

export async function markNotificationRead(
  db: D1Database,
  notificationId: string,
  tenantId: string
): Promise<AppNotification | null> {
  await ensureDbReady(db);
  await db
    .prepare('UPDATE notifications SET read = 1 WHERE id = ? AND tenant_id = ?')
    .bind(notificationId, tenantId)
    .run();
  const row = await db
    .prepare('SELECT * FROM notifications WHERE id = ? AND tenant_id = ?')
    .bind(notificationId, tenantId)
    .first<Record<string, unknown>>();
  return row ? mapNotificationRow(row) : null;
}

export async function markAllNotificationsRead(
  db: D1Database,
  tenantId: string
): Promise<number> {
  await ensureDbReady(db);
  const res = await db
    .prepare('UPDATE notifications SET read = 1 WHERE tenant_id = ? AND read = 0')
    .bind(tenantId)
    .run();
  return Number(res.meta?.changes || 0);
}

export async function listSalesForTenant(
  db: D1Database,
  tenantId: string
): Promise<SaleItem[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare('SELECT * FROM sales_items WHERE tenant_id = ? ORDER BY created_at DESC')
    .bind(tenantId)
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapSaleRow);
}

export async function getSaleById(
  db: D1Database,
  saleId: string,
  tenantId: string
): Promise<SaleItem | undefined> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT * FROM sales_items WHERE id = ? AND tenant_id = ?')
    .bind(saleId, tenantId)
    .first<Record<string, unknown>>();
  return row ? mapSaleRow(row) : undefined;
}

export async function insertSalesItems(
  db: D1Database,
  input: {
    tenantId: string;
    profileId: string;
    profileName: string;
    drafts: ParsedSaleDraft[];
    source: SaleSource;
    rawTranscript?: string;
    idempotencyKey?: string;
    voiceMeta?: {
      model?: string;
      audioSeconds?: number;
      latencyMs?: number;
      estimatedCostUsd?: number;
    };
  }
): Promise<{ items: SaleItem[]; stockUpdates: StockDeductionSummary[] }> {
  await ensureDbReady(db);

  if (input.idempotencyKey) {
    const existingIdem = await db
      .prepare(
        'SELECT sale_ids_json FROM processed_idempotency WHERE tenant_id = ? AND idempotency_key = ?'
      )
      .bind(input.tenantId, input.idempotencyKey)
      .first<{ sale_ids_json: string }>();
    if (existingIdem) {
      try {
        const ids = JSON.parse(existingIdem.sale_ids_json) as string[];
        if (ids.length > 0) {
          const allSales = await listSalesForTenant(db, input.tenantId);
          return {
            items: allSales.filter((s) => ids.includes(s.id)),
            stockUpdates: [],
          };
        }
      } catch {
        // Ignore corrupt JSON
      }
    }
  }

  const nowIso = new Date().toISOString();
  const created: SaleItem[] = input.drafts.map((d) => {
    const cleanCustomer = d.customerName
      ? normalizeClientDictated(d.customerName)
      : undefined;
    const customerKey = cleanCustomer
      ? d.customerKey || normalizeClientKey(cleanCustomer)
      : undefined;

    return {
      id: `sale_${crypto.randomUUID().slice(0, 10)}`,
      tenantId: input.tenantId,
      createdByProfileId: input.profileId,
      createdByName: input.profileName,
      productName: d.productName,
      category: d.category,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      totalPrice: Math.round(d.quantity * d.unitPrice * 100) / 100,
      paymentMethod: d.paymentMethod,
      ...(d.paymentMethodInferred ? { paymentMethodInferred: true } : {}),
      source: input.source,
      entryType: d.entryType || 'sale',
      ...(d.operationType ? { operationType: d.operationType } : {}),
      ...(cleanCustomer ? { customerName: cleanCustomer, customerKey } : {}),
      ...(d.supplierName ? { supplierName: d.supplierName } : {}),
      ...(d.comprobante ? { comprobante: d.comprobante } : {}),
      ...(d.envaseTipo ? { envaseTipo: d.envaseTipo } : {}),
      rawTranscript: d.rawTranscript || input.rawTranscript,
      ...(input.voiceMeta?.model ? { voiceModel: input.voiceMeta.model } : {}),
      ...(typeof input.voiceMeta?.audioSeconds === 'number'
        ? { voiceAudioSeconds: input.voiceMeta.audioSeconds }
        : {}),
      ...(typeof input.voiceMeta?.latencyMs === 'number'
        ? { voiceLatencyMs: input.voiceMeta.latencyMs }
        : {}),
      ...(typeof input.voiceMeta?.estimatedCostUsd === 'number'
        ? { voiceEstimatedCostUsd: input.voiceMeta.estimatedCostUsd }
        : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  const stmts: D1PreparedStatement[] = [];

  // Settle open client envase loans FIFO for any devolucion_envases rows
  const hasReturn = created.some(
    (item) => item.entryType === 'devolucion_envases' && item.quantity > 0
  );
  if (hasReturn) {
    const openRowsRes = await db
      .prepare(
        `SELECT * FROM sales_items
         WHERE tenant_id = ? AND entry_type = 'envase_cliente' AND envase_returned = 0
         ORDER BY created_at ASC`
      )
      .bind(input.tenantId)
      .all<Record<string, unknown>>();
    const openLoans = (openRowsRes.results || []).map(mapSaleRow);

    for (const item of created) {
      if (item.entryType !== 'devolucion_envases' || item.quantity <= 0) continue;
      let remaining = item.quantity;
      const targetKey = item.customerKey;
      for (const loan of openLoans) {
        if (remaining <= 0) break;
        if (loan.envaseReturned || loan.quantity <= 0) continue;
        const loanKey =
          loan.customerKey || normalizeClientKey(loan.customerName || '');
        if (targetKey && loanKey !== targetKey) continue;

        if (loan.quantity <= remaining) {
          remaining -= loan.quantity;
          loan.envaseReturned = true;
          stmts.push(
            db
              .prepare(
                'UPDATE sales_items SET envase_returned = 1, envase_returned_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?'
              )
              .bind(nowIso, nowIso, loan.id, input.tenantId)
          );
        } else {
          loan.quantity -= remaining;
          remaining = 0;
          stmts.push(
            db
              .prepare(
                'UPDATE sales_items SET quantity = ?, updated_at = ? WHERE id = ? AND tenant_id = ?'
              )
              .bind(loan.quantity, nowIso, loan.id, input.tenantId)
          );
        }
      }
    }
  }

  for (const item of created) {
    stmts.push(buildInsertSaleStatement(db, item));
  }

  if (input.idempotencyKey) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO processed_idempotency (
            tenant_id, idempotency_key, sale_ids_json, created_at
          ) VALUES (?, ?, ?, ?)`
        )
        .bind(
          input.tenantId,
          input.idempotencyKey,
          JSON.stringify(created.map((c) => c.id)),
          nowIso
        )
    );
  }

  for (const item of created) {
    const draft = formatSaleNotification(item);
    stmts.push(
      db
        .prepare(
          `INSERT INTO notifications (
            id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `notif_${crypto.randomUUID().slice(0, 10)}`,
          input.tenantId,
          draft.title,
          draft.body,
          draft.category,
          0,
          draft.targetTab,
          draft.amountLabel || null,
          nowIso
        )
    );
  }

  if (created.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM notifications WHERE tenant_id = ? AND id NOT IN (
            SELECT id FROM notifications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100
          )`
        )
        .bind(input.tenantId, input.tenantId)
    );
  }

  await db.batch(stmts);
  const stockUpdates = await applyStockSyncForSales(
    db,
    input.tenantId,
    created,
    input.profileName
  );
  return { items: created, stockUpdates };
}

export async function updateSaleItem(
  db: D1Database,
  saleId: string,
  tenantId: string,
  patch: Partial<{
    productName: string;
    category: ProductCategory;
    quantity: number;
    unitPrice: number;
    paymentMethod: PaymentMethod;
    customerName: string;
  }>,
  editor?: { name: string; role: UserRole }
): Promise<SaleItem | null> {
  const existing = await getSaleById(db, saleId, tenantId);
  if (!existing) return null;

  const quantity =
    typeof patch.quantity === 'number' && patch.quantity > 0
      ? Math.round(patch.quantity * 1000) / 1000
      : existing.quantity;
  const unitPrice =
    typeof patch.unitPrice === 'number' && patch.unitPrice >= 0
      ? patch.unitPrice
      : existing.unitPrice;
  const nextPayment = patch.paymentMethod || existing.paymentMethod;
  const nextCustomerName =
    patch.customerName !== undefined
      ? patch.customerName.trim()
        ? normalizeClientDictated(patch.customerName)
        : undefined
      : existing.customerName;

  const updated: SaleItem = {
    ...existing,
    productName: patch.productName?.trim() || existing.productName,
    category: patch.category || existing.category,
    quantity,
    unitPrice,
    totalPrice: Math.round(quantity * unitPrice * 100) / 100,
    paymentMethod: nextPayment,
    ...(patch.paymentMethod ? { paymentMethodInferred: false } : {}),
    customerName: nextCustomerName,
    customerKey: nextCustomerName ? normalizeClientKey(nextCustomerName) : undefined,
    editCount: (existing.editCount || 0) + 1,
    previousTotalPrice: existing.totalPrice,
    ...(editor ? { lastEditedByName: editor.name, lastEditedByRole: editor.role } : {}),
    updatedAt: new Date().toISOString(),
  };

  await db
    .prepare(
      `UPDATE sales_items SET
        product_name = ?, category = ?, quantity = ?, unit_price = ?, total_price = ?,
        payment_method = ?, payment_method_inferred = ?,
        customer_name = ?, customer_key = ?, edit_count = ?,
        previous_total_price = ?, last_edited_by_name = ?, last_edited_by_role = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`
    )
    .bind(
      updated.productName,
      updated.category,
      updated.quantity,
      updated.unitPrice,
      updated.totalPrice,
      updated.paymentMethod,
      updated.paymentMethodInferred ? 1 : 0,
      updated.customerName || null,
      updated.customerKey || null,
      updated.editCount || 1,
      updated.previousTotalPrice ?? null,
      updated.lastEditedByName || null,
      updated.lastEditedByRole || null,
      updated.updatedAt,
      saleId,
      tenantId
    )
    .run();

  if (
    existing.productName !== updated.productName ||
    existing.quantity !== updated.quantity
  ) {
    await adjustStockForEditedSale(
      db,
      tenantId,
      existing,
      updated,
      editor?.name || existing.createdByName
    );
  }

  return updated;
}

export async function settleFiadoItem(
  db: D1Database,
  saleId: string,
  tenantId: string,
  paidMethod: Exclude<PaymentMethod, 'Fiado'>
): Promise<SaleItem | null> {
  const existing = await getSaleById(db, saleId, tenantId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const updated: SaleItem = {
    ...existing,
    paymentMethod: paidMethod,
    paymentMethodInferred: false,
    fiadoPaid: true,
    fiadoPaidMethod: paidMethod,
    fiadoSettledAt: nowIso,
    updatedAt: nowIso,
  };

  await db
    .prepare(
      `UPDATE sales_items SET
        payment_method = ?, payment_method_inferred = 0, fiado_paid = 1,
        fiado_paid_method = ?, fiado_settled_at = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`
    )
    .bind(paidMethod, paidMethod, nowIso, nowIso, saleId, tenantId)
    .run();

  const draft = formatFiadoSettledNotification(updated, paidMethod);
  await createNotification(db, { tenantId, ...draft });

  return updated;
}

export async function returnEnvaseItem(
  db: D1Database,
  saleId: string,
  tenantId: string
): Promise<SaleItem | null> {
  const existing = await getSaleById(db, saleId, tenantId);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const updated: SaleItem = {
    ...existing,
    envaseReturned: true,
    envaseReturnedAt: nowIso,
    updatedAt: nowIso,
  };

  await db
    .prepare(
      `UPDATE sales_items SET envase_returned = 1, envase_returned_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`
    )
    .bind(nowIso, nowIso, saleId, tenantId)
    .run();

  const draft = formatEnvaseReturnedNotification(updated);
  await createNotification(db, { tenantId, ...draft });

  return updated;
}

export async function deleteSaleItem(
  db: D1Database,
  saleId: string,
  tenantId: string,
  actorName: string = 'Sistema'
): Promise<boolean> {
  await ensureDbReady(db);
  await reverseStockMovementsForSale(db, tenantId, saleId, actorName);
  const res = await db
    .prepare('DELETE FROM sales_items WHERE id = ? AND tenant_id = ?')
    .bind(saleId, tenantId)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function undoConfirmedSaleWithinWindow(
  db: D1Database,
  saleId: string,
  tenantId: string,
  actorProfileId: string,
  actorRole: UserRole
): Promise<boolean> {
  const item = await getSaleById(db, saleId, tenantId);
  if (!item) return false;
  const ageMs = Date.now() - Date.parse(item.createdAt);
  const canUndo =
    actorRole === 'owner' ||
    (item.createdByProfileId === actorProfileId && ageMs <= 20_000);
  if (!canUndo) return false;
  return deleteSaleItem(db, saleId, tenantId);
}

export async function renameOrMergeFiadoCustomer(
  db: D1Database,
  tenantId: string,
  oldCustomerKey: string,
  targetDisplayName: string
): Promise<number> {
  const cleanTarget = normalizeClientDictated(targetDisplayName);
  const nextKey = normalizeClientKey(cleanTarget);
  const normalizedOldKey = normalizeClientKey(oldCustomerKey);
  if (!cleanTarget || !nextKey || !normalizedOldKey) return 0;

  const sales = await listSalesForTenant(db, tenantId);
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const item of sales) {
    const currentKey =
      item.customerKey || (item.customerName ? normalizeClientKey(item.customerName) : '');
    if (currentKey && currentKey === normalizedOldKey) {
      stmts.push(
        db
          .prepare(
            'UPDATE sales_items SET customer_name = ?, customer_key = ?, updated_at = ? WHERE id = ? AND tenant_id = ?'
          )
          .bind(cleanTarget, nextKey, nowIso, item.id, tenantId)
      );
    }
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return stmts.length;
}

export async function exportOrDeleteCustomerData(
  db: D1Database,
  tenantId: string,
  customerKey: string,
  deleteAfterExport: boolean
): Promise<{ customerKey: string; records: SaleItem[]; deletedCount: number }> {
  const targetKey = normalizeClientKey(customerKey);
  const allSales = await listSalesForTenant(db, tenantId);
  const records = allSales.filter((s) => {
    const k = s.customerKey || (s.customerName ? normalizeClientKey(s.customerName) : '');
    return k === targetKey;
  });

  let deletedCount = 0;
  if (deleteAfterExport && records.length > 0) {
    await db.batch(
      records.map((r) =>
        db
          .prepare('DELETE FROM sales_items WHERE id = ? AND tenant_id = ?')
          .bind(r.id, tenantId)
      )
    );
    deletedCount = records.length;
  }
  return { customerKey: targetKey, records, deletedCount };
}

export async function saveArcaWaitlist(
  db: D1Database,
  tenantId: string,
  entry: Omit<ArcaWaitlistEntry, 'submittedAt'>
): Promise<ArcaWaitlistEntry> {
  await ensureDbReady(db);
  const record: ArcaWaitlistEntry = {
    ...entry,
    submittedAt: new Date().toISOString(),
  };
  await db
    .prepare(
      `INSERT INTO arca_waitlist (
        id, tenant_id, cuit, condicion_iva, punto_venta, contact_email, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `arca_${crypto.randomUUID().slice(0, 8)}`,
      tenantId,
      record.cuit,
      record.condicionIva,
      record.puntoVenta,
      record.contactEmail,
      record.submittedAt
    )
    .run();
  return record;
}

export async function getReferralsSummary(
  db: D1Database,
  tenantId: string
): Promise<{
  referralCode: string;
  bonusMonths: number;
  whatsappActivated: boolean;
  wasReferred: boolean;
  referrals: ReferralRecord[];
}> {
  const tenant = await getTenantById(db, tenantId);
  const res = await db
    .prepare(
      'SELECT * FROM referrals WHERE referrer_tenant_id = ? ORDER BY created_at DESC'
    )
    .bind(tenantId)
    .all<Record<string, unknown>>();
  const referrals: ReferralRecord[] = (res.results || []).map((r) => ({
    id: String(r.id),
    referrerTenantId: String(r.referrer_tenant_id),
    referredTenantId: String(r.referred_tenant_id),
    referredKioscoName: String(r.referred_kiosco_name),
    referredWhatsappPhone: String(r.referred_whatsapp_phone),
    status: r.status as 'pending_whatsapp' | 'rewarded',
    createdAt: String(r.created_at),
    ...(r.rewarded_at ? { rewardedAt: String(r.rewarded_at) } : {}),
  }));

  return {
    referralCode: tenant?.referralCode || '',
    bonusMonths: tenant?.referralBonusMonths || 0,
    whatsappActivated: Boolean(tenant?.whatsappActivated),
    wasReferred: Boolean(tenant?.referredByTenantId),
    referrals,
  };
}

export async function activateTenantWhatsappAndReward(
  db: D1Database,
  tenantId: string,
  whatsappPhone?: string
): Promise<{
  tenant: StoredTenant | undefined;
  rewardGranted: boolean;
}> {
  const tenant = await getTenantById(db, tenantId);
  if (!tenant) return { tenant: undefined, rewardGranted: false };

  const wasAlreadyActive = Boolean(tenant.whatsappActivated);
  const nextPhone =
    whatsappPhone && whatsappPhone.trim() ? whatsappPhone.trim() : tenant.whatsappPhone;

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        'UPDATE tenants SET whatsapp_activated = 1, whatsapp_phone = ? WHERE id = ?'
      )
      .bind(nextPhone, tenantId),
  ];

  let rewardGranted = false;
  if (!wasAlreadyActive && tenant.referredByTenantId) {
    const nowIso = new Date().toISOString();
    const pendingRef = await db
      .prepare(
        `SELECT id FROM referrals WHERE referred_tenant_id = ? AND status = 'pending_whatsapp' LIMIT 1`
      )
      .bind(tenant.id)
      .first<{ id: string }>();
    if (pendingRef) {
      stmts.push(
        db
          .prepare(
            `UPDATE referrals SET status = 'rewarded', rewarded_at = ? WHERE id = ?`
          )
          .bind(nowIso, pendingRef.id)
      );
    }
    stmts.push(
      db
        .prepare(
          'UPDATE tenants SET referral_bonus_months = referral_bonus_months + 1 WHERE id = ?'
        )
        .bind(tenant.referredByTenantId),
      db
        .prepare(
          'UPDATE tenants SET referral_bonus_months = referral_bonus_months + 1 WHERE id = ?'
        )
        .bind(tenantId)
    );
    rewardGranted = true;
  }

  await db.batch(stmts);
  const updatedTenant = await getTenantById(db, tenantId);
  return { tenant: updatedTenant, rewardGranted };
}

export async function createSupportTicket(
  db: D1Database,
  input: {
    tenantId: string;
    tenantName: string;
    senderName: string;
    senderEmail: string;
    subject: string;
    message: string;
  }
): Promise<SupportTicket> {
  await ensureDbReady(db);
  const ticket: SupportTicket = {
    id: `sup_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: input.tenantId,
    tenantName: input.tenantName,
    senderName: input.senderName,
    senderEmail: input.senderEmail,
    subject: input.subject.trim() || 'Consulta de soporte TuKiosco',
    message: input.message.trim(),
    createdAt: new Date().toISOString(),
  };

  await db
    .prepare(
      `INSERT INTO support_tickets (
        id, tenant_id, tenant_name, sender_name, sender_email, subject, message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      ticket.id,
      ticket.tenantId,
      ticket.tenantName,
      ticket.senderName,
      ticket.senderEmail,
      ticket.subject,
      ticket.message,
      ticket.createdAt
    )
    .run();

  return ticket;
}

export async function updateTenantSubscription(
  db: D1Database,
  tenantId: string,
  status: SubscriptionStatus
): Promise<StoredTenant | null> {
  const existing = await getTenantById(db, tenantId);
  if (!existing) return null;

  const pausedAt = status === 'paused' ? new Date().toISOString() : null;
  await db
    .prepare(
      'UPDATE tenants SET subscription_status = ?, paused_at = ? WHERE id = ?'
    )
    .bind(status, pausedAt, tenantId)
    .run();

  return (await getTenantById(db, tenantId)) || null;
}

export async function updateTenantPlanTier(
  db: D1Database,
  tenantId: string,
  planTier: PlanTier,
  billingCycle?: BillingCycle
): Promise<StoredTenant | null> {
  const existing = await getTenantById(db, tenantId);
  if (!existing) return null;
  const normalizedTier = normalizePlanTier(planTier);
  const normalizedCycle = billingCycle
    ? normalizeBillingCycle(billingCycle)
    : existing.billingCycle || 'monthly';
  await db
    .prepare('UPDATE tenants SET plan_tier = ?, billing_cycle = ? WHERE id = ?')
    .bind(normalizedTier, normalizedCycle, tenantId)
    .run();
  return (await getTenantById(db, tenantId)) || null;
}

async function applyStockSyncForSales(
  db: D1Database,
  tenantId: string,
  sales: SaleItem[],
  actorName: string
): Promise<StockDeductionSummary[]> {
  if (sales.length === 0) return [];
  const tenant = await getTenantById(db, tenantId);
  if (!tenant || !hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return [];
  }

  const stockRowsRes = await db
    .prepare('SELECT * FROM stock_items WHERE tenant_id = ?')
    .bind(tenantId)
    .all<Record<string, unknown>>();
  const stockItems = (stockRowsRes.results || []).map(mapStockItemRow);
  if (stockItems.length === 0) return [];

  const summaries: StockDeductionSummary[] = [];
  const stmts: D1PreparedStatement[] = [];
  const nowIso = new Date().toISOString();

  for (const sale of sales) {
    const match = findBestStockMatch(sale.productName, stockItems);
    if (!match) continue;
    const stockItem = match.item;
    const delta = computeStockDeltaForSale(sale, stockItem);
    if (delta === 0) continue;

    const prevQty = stockItem.quantity;
    const nextQty = Math.max(0, Math.round((prevQty + delta) * 1000) / 1000);
    stockItem.quantity = nextQty;

    const reason: StockMovementReason =
      delta < 0 ? 'sale_deduction' : 'compra_addition';
    const note =
      delta < 0
        ? `Venta ${sale.productName} (${sale.quantity})`
        : `Compra ${sale.productName} (${sale.quantity})`;

    stmts.push(
      db
        .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND tenant_id = ?')
        .bind(nextQty, nowIso, stockItem.id, tenantId),
      db
        .prepare(
          `INSERT INTO stock_movements (
            id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
            delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `stkmov_${crypto.randomUUID().slice(0, 10)}`,
          tenantId,
          stockItem.id,
          stockItem.name,
          sale.id,
          delta,
          prevQty,
          nextQty,
          reason,
          note,
          actorName,
          nowIso
        )
    );

    const crossedIntoLow = nextQty <= stockItem.minQuantity && prevQty > stockItem.minQuantity;
    if (crossedIntoLow) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO notifications (
              id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            `notif_${crypto.randomUUID().slice(0, 10)}`,
            tenantId,
            'Stock bajo para reponer',
            `${stockItem.name} quedó en ${nextQty} ${stockItem.unit} (mínimo ${stockItem.minQuantity}).`,
            'alert',
            0,
            'stock',
            `${nextQty} ${stockItem.unit}`,
            nowIso
          )
      );
    }

    summaries.push({
      stockItemId: stockItem.id,
      stockItemName: stockItem.name,
      unit: stockItem.unit,
      delta,
      previousQuantity: prevQty,
      newQuantity: nextQty,
      lowStock: nextQty <= stockItem.minQuantity,
      saleProductName: sale.productName,
    });
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return summaries;
}

async function reverseStockMovementsForSale(
  db: D1Database,
  tenantId: string,
  saleId: string,
  actorName: string
): Promise<void> {
  const movRes = await db
    .prepare(
      'SELECT * FROM stock_movements WHERE tenant_id = ? AND sale_item_id = ? ORDER BY created_at DESC'
    )
    .bind(tenantId, saleId)
    .all<Record<string, unknown>>();
  const movements = (movRes.results || []).map(mapStockMovementRow);
  if (movements.length === 0) return;

  // Calculamos el delta neto ya aplicado a cada producto para este saleId
  const netByStock = new Map<string, number>();
  for (const m of movements) {
    netByStock.set(m.stockItemId, (netByStock.get(m.stockItemId) || 0) + m.delta);
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const [stockItemId, appliedDelta] of netByStock.entries()) {
    const reverseDelta = Math.round(-appliedDelta * 1000) / 1000;
    if (reverseDelta === 0) continue;
    const row = await db
      .prepare('SELECT * FROM stock_items WHERE id = ? AND tenant_id = ?')
      .bind(stockItemId, tenantId)
      .first<Record<string, unknown>>();
    if (!row) continue;
    const item = mapStockItemRow(row);
    const prevQty = item.quantity;
    const nextQty = Math.max(0, Math.round((prevQty + reverseDelta) * 1000) / 1000);
    stmts.push(
      db
        .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND tenant_id = ?')
        .bind(nextQty, nowIso, item.id, tenantId),
      db
        .prepare(
          `INSERT INTO stock_movements (
            id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
            delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `stkmov_${crypto.randomUUID().slice(0, 10)}`,
          tenantId,
          item.id,
          item.name,
          null,
          reverseDelta,
          prevQty,
          nextQty,
          'sale_reversal',
          'Reversa por anulación o borrado de venta',
          actorName,
          nowIso
        )
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

async function adjustStockForEditedSale(
  db: D1Database,
  tenantId: string,
  prevSale: SaleItem,
  nextSale: SaleItem,
  actorName: string
): Promise<void> {
  const tenant = await getTenantById(db, tenantId);
  if (!tenant || !hasPlanCapability(tenant.planTier, 'stock_sync')) return;

  const existingMov = await db
    .prepare('SELECT stock_item_id FROM stock_movements WHERE tenant_id = ? AND sale_item_id = ? LIMIT 1')
    .bind(tenantId, prevSale.id)
    .first<{ stock_item_id: string }>();
  if (!existingMov) return;

  const stockRow = await db
    .prepare('SELECT * FROM stock_items WHERE id = ? AND tenant_id = ?')
    .bind(existingMov.stock_item_id, tenantId)
    .first<Record<string, unknown>>();
  if (!stockRow) return;

  const stockItem = mapStockItemRow(stockRow);
  const oldDelta = computeStockDeltaForSale(prevSale, stockItem);
  const newDelta = computeStockDeltaForSale(nextSale, stockItem);
  const diff = Math.round((newDelta - oldDelta) * 1000) / 1000;
  if (diff === 0) return;

  const prevQty = stockItem.quantity;
  const nextQty = Math.max(0, Math.round((prevQty + diff) * 1000) / 1000);
  const nowIso = new Date().toISOString();

  await db.batch([
    db
      .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND tenant_id = ?')
      .bind(nextQty, nowIso, stockItem.id, tenantId),
    db
      .prepare(
        `INSERT INTO stock_movements (
          id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
          delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        `stkmov_${crypto.randomUUID().slice(0, 10)}`,
        tenantId,
        stockItem.id,
        stockItem.name,
        nextSale.id,
        diff,
        prevQty,
        nextQty,
        'sale_edit_adjustment',
        `Ajuste edición (${prevSale.quantity} → ${nextSale.quantity})`,
        actorName,
        nowIso
      ),
  ]);
}

export async function listStockForTenant(
  db: D1Database,
  tenantId: string
): Promise<{ items: StockItem[]; movements: StockMovement[] }> {
  await ensureDbReady(db);
  const [itemsRes, movRes] = await db.batch([
    db
      .prepare('SELECT * FROM stock_items WHERE tenant_id = ? ORDER BY name ASC')
      .bind(tenantId),
    db
      .prepare('SELECT * FROM stock_movements WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 120')
      .bind(tenantId),
  ]);

  return {
    items: ((itemsRes.results || []) as Array<Record<string, unknown>>).map(mapStockItemRow),
    movements: ((movRes.results || []) as Array<Record<string, unknown>>).map(
      mapStockMovementRow
    ),
  };
}

export async function createStockItem(
  db: D1Database,
  input: {
    tenantId: string;
    name: string;
    category: ProductCategory;
    unit: StockUnit;
    quantity: number;
    minQuantity: number;
    salePrice?: number;
    costPrice?: number;
    aliases?: string[];
    actorName: string;
  }
): Promise<StockItem> {
  await ensureDbReady(db);
  const nowIso = new Date().toISOString();
  const qty = Math.max(0, Math.round(input.quantity * 1000) / 1000);
  const item: StockItem = {
    id: `stk_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: input.tenantId,
    name: input.name.trim(),
    category: input.category || 'Varios',
    unit: input.unit || 'unidad',
    quantity: qty,
    minQuantity: Math.max(0, Math.round(input.minQuantity * 1000) / 1000),
    ...(typeof input.salePrice === 'number' && input.salePrice >= 0
      ? { salePrice: input.salePrice }
      : {}),
    ...(typeof input.costPrice === 'number' && input.costPrice >= 0
      ? { costPrice: input.costPrice }
      : {}),
    aliases: (input.aliases || []).map((a) => a.trim()).filter(Boolean),
    updatedAt: nowIso,
    createdAt: nowIso,
  };

  const stmts: D1PreparedStatement[] = [buildInsertStockItemStatement(db, item)];
  if (qty > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO stock_movements (
            id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
            delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `stkmov_${crypto.randomUUID().slice(0, 10)}`,
          input.tenantId,
          item.id,
          item.name,
          null,
          qty,
          0,
          qty,
          'initial_stock',
          'Stock inicial',
          input.actorName,
          nowIso
        )
    );
  }
  if (qty <= item.minQuantity) {
    stmts.push(buildLowStockNotificationStatement(db, input.tenantId, item, nowIso));
  }
  await db.batch(stmts);
  return item;
}

function buildLowStockNotificationStatement(
  db: D1Database,
  tenantId: string,
  item: Pick<StockItem, 'name' | 'quantity' | 'minQuantity' | 'unit'>,
  nowIso: string
): D1PreparedStatement {
  const unitSuffix = item.unit === 'unidad' ? 'u.' : item.unit;
  return db
    .prepare(
      `INSERT INTO notifications (
        id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      `notif_${crypto.randomUUID().slice(0, 10)}`,
      tenantId,
      'Stock bajo para reponer',
      `${item.name} quedó en ${item.quantity} ${unitSuffix} (mínimo ${item.minQuantity}).`,
      'alert',
      0,
      'stock',
      `${item.quantity} ${unitSuffix}`,
      nowIso
    );
}

export async function updateStockItem(
  db: D1Database,
  itemId: string,
  tenantId: string,
  patch: Partial<{
    name: string;
    category: ProductCategory;
    unit: StockUnit;
    quantity: number;
    minQuantity: number;
    salePrice: number | null;
    costPrice: number | null;
    aliases: string[];
  }>,
  actorName: string = 'Dueño'
): Promise<StockItem | null> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT * FROM stock_items WHERE id = ? AND tenant_id = ?')
    .bind(itemId, tenantId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const existing = mapStockItemRow(row);
  const nowIso = new Date().toISOString();
  const nextQty =
    typeof patch.quantity === 'number' && Number.isFinite(patch.quantity)
      ? Math.max(0, Math.round(patch.quantity * 1000) / 1000)
      : existing.quantity;

  const updated: StockItem = {
    ...existing,
    name: patch.name?.trim() || existing.name,
    category: patch.category || existing.category,
    unit: patch.unit || existing.unit,
    quantity: nextQty,
    minQuantity:
      typeof patch.minQuantity === 'number' && Number.isFinite(patch.minQuantity)
        ? Math.max(0, Math.round(patch.minQuantity * 1000) / 1000)
        : existing.minQuantity,
    salePrice:
      patch.salePrice === null
        ? undefined
        : typeof patch.salePrice === 'number' && patch.salePrice >= 0
        ? patch.salePrice
        : existing.salePrice,
    costPrice:
      patch.costPrice === null
        ? undefined
        : typeof patch.costPrice === 'number' && patch.costPrice >= 0
        ? patch.costPrice
        : existing.costPrice,
    aliases: Array.isArray(patch.aliases)
      ? patch.aliases.map((a) => a.trim()).filter(Boolean)
      : existing.aliases,
    updatedAt: nowIso,
  };

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE stock_items SET
          name = ?, category = ?, unit = ?, quantity = ?, min_quantity = ?,
          sale_price = ?, cost_price = ?, aliases_json = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`
      )
      .bind(
        updated.name,
        updated.category,
        updated.unit,
        updated.quantity,
        updated.minQuantity,
        updated.salePrice ?? null,
        updated.costPrice ?? null,
        JSON.stringify(updated.aliases),
        nowIso,
        itemId,
        tenantId
      ),
  ];

  const diff = Math.round((nextQty - existing.quantity) * 1000) / 1000;
  if (diff !== 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO stock_movements (
            id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
            delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `stkmov_${crypto.randomUUID().slice(0, 10)}`,
          tenantId,
          updated.id,
          updated.name,
          null,
          diff,
          existing.quantity,
          updated.quantity,
          'manual_adjustment',
          'Edición manual de stock',
          actorName,
          nowIso
        )
    );
  }

  const crossedLowStock =
    updated.quantity <= updated.minQuantity &&
    (existing.quantity > existing.minQuantity || updated.minQuantity > existing.minQuantity);
  if (crossedLowStock) {
    stmts.push(buildLowStockNotificationStatement(db, tenantId, updated, nowIso));
  }

  await db.batch(stmts);
  return updated;
}

export async function adjustStockItem(
  db: D1Database,
  itemId: string,
  tenantId: string,
  delta: number,
  note: string,
  actorName: string
): Promise<StockItem | null> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT * FROM stock_items WHERE id = ? AND tenant_id = ?')
    .bind(itemId, tenantId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const existing = mapStockItemRow(row);
  const nextQty = Math.max(0, Math.round((existing.quantity + delta) * 1000) / 1000);
  const actualDelta = Math.round((nextQty - existing.quantity) * 1000) / 1000;
  const nowIso = new Date().toISOString();

  const stmts: D1PreparedStatement[] = [
    db
      .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND tenant_id = ?')
      .bind(nextQty, nowIso, itemId, tenantId),
    db
      .prepare(
        `INSERT INTO stock_movements (
          id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
          delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        `stkmov_${crypto.randomUUID().slice(0, 10)}`,
        tenantId,
        existing.id,
        existing.name,
        null,
        actualDelta,
        existing.quantity,
        nextQty,
        'manual_adjustment',
        note.trim() || (delta >= 0 ? 'Reposición manual' : 'Ajuste manual'),
        actorName,
        nowIso
      ),
  ];

  const updatedItem: StockItem = {
    ...existing,
    quantity: nextQty,
    updatedAt: nowIso,
  };

  if (nextQty <= existing.minQuantity && existing.quantity > existing.minQuantity) {
    stmts.push(buildLowStockNotificationStatement(db, tenantId, updatedItem, nowIso));
  }

  await db.batch(stmts);

  return updatedItem;
}

export async function bulkImportStockItems(
  db: D1Database,
  input: {
    tenantId: string;
    actorName: string;
    mode: 'upsert' | 'skip_existing';
    rows: Array<{
      name: string;
      category: ProductCategory;
      unit: StockUnit;
      quantity: number;
      minQuantity: number;
      salePrice?: number;
      costPrice?: number;
      aliases?: string[];
    }>;
  }
): Promise<{
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  lowStockItems: Array<{ name: string; quantity: number; minQuantity: number; unit: StockUnit }>;
}> {
  await ensureDbReady(db);
  const nowIso = new Date().toISOString();

  const existingRes = await db
    .prepare('SELECT * FROM stock_items WHERE tenant_id = ?')
    .bind(input.tenantId)
    .all<Record<string, unknown>>();
  const existingMap = new Map<string, StockItem>();
  for (const r of existingRes.results || []) {
    const mapped = mapStockItemRow(r);
    existingMap.set(mapped.name.trim().toLowerCase(), mapped);
  }

  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const lowStockItems: Array<{
    name: string;
    quantity: number;
    minQuantity: number;
    unit: StockUnit;
  }> = [];
  const stmts: D1PreparedStatement[] = [];

  for (const raw of input.rows) {
    const cleanName = raw.name.trim();
    if (!cleanName) {
      skippedCount += 1;
      continue;
    }
    const key = cleanName.toLowerCase();
    const qty = Math.max(0, Math.round((Number(raw.quantity) || 0) * 1000) / 1000);
    const minQty = Math.max(0, Math.round((Number(raw.minQuantity) || 0) * 1000) / 1000);
    const cleanAliases = (raw.aliases || []).map((a) => a.trim()).filter(Boolean).slice(0, 15);
    const existing = existingMap.get(key);

    if (existing) {
      if (input.mode === 'skip_existing') {
        skippedCount += 1;
        continue;
      }

      const nextAliases = Array.from(new Set([...existing.aliases, ...cleanAliases])).slice(0, 15);
      const nextSalePrice =
        typeof raw.salePrice === 'number' && raw.salePrice >= 0 ? raw.salePrice : existing.salePrice;
      const nextCostPrice =
        typeof raw.costPrice === 'number' && raw.costPrice >= 0 ? raw.costPrice : existing.costPrice;
      const nextCategory = raw.category || existing.category;
      const nextUnit = raw.unit || existing.unit;

      stmts.push(
        db
          .prepare(
            `UPDATE stock_items SET
              category = ?, unit = ?, quantity = ?, min_quantity = ?,
              sale_price = ?, cost_price = ?, aliases_json = ?, updated_at = ?
             WHERE id = ? AND tenant_id = ?`
          )
          .bind(
            nextCategory,
            nextUnit,
            qty,
            minQty,
            nextSalePrice ?? null,
            nextCostPrice ?? null,
            JSON.stringify(nextAliases),
            nowIso,
            existing.id,
            input.tenantId
          )
      );

      const delta = Math.round((qty - existing.quantity) * 1000) / 1000;
      if (delta !== 0) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO stock_movements (
                id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
                delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              `stkmov_${crypto.randomUUID().slice(0, 10)}`,
              input.tenantId,
              existing.id,
              existing.name,
              null,
              delta,
              existing.quantity,
              qty,
              'manual_adjustment',
              'Actualizado desde documento importado',
              input.actorName,
              nowIso
            )
        );
      }

      if (qty <= minQty) {
        lowStockItems.push({ name: existing.name, quantity: qty, minQuantity: minQty, unit: nextUnit });
      }
      updatedCount += 1;
      continue;
    }

    const newItem: StockItem = {
      id: `stk_${crypto.randomUUID().slice(0, 10)}`,
      tenantId: input.tenantId,
      name: cleanName,
      category: raw.category || 'Varios',
      unit: raw.unit || 'unidad',
      quantity: qty,
      minQuantity: minQty,
      ...(typeof raw.salePrice === 'number' && raw.salePrice >= 0
        ? { salePrice: raw.salePrice }
        : {}),
      ...(typeof raw.costPrice === 'number' && raw.costPrice >= 0
        ? { costPrice: raw.costPrice }
        : {}),
      aliases: cleanAliases,
      updatedAt: nowIso,
      createdAt: nowIso,
    };

    existingMap.set(key, newItem);
    stmts.push(buildInsertStockItemStatement(db, newItem));
    if (qty > 0) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO stock_movements (
              id, tenant_id, stock_item_id, stock_item_name, sale_item_id,
              delta, previous_quantity, new_quantity, reason, note, created_by_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            `stkmov_${crypto.randomUUID().slice(0, 10)}`,
            input.tenantId,
            newItem.id,
            newItem.name,
            null,
            qty,
            0,
            qty,
            'initial_stock',
            'Importado desde documento',
            input.actorName,
            nowIso
          )
      );
    }
    if (qty <= minQty) {
      lowStockItems.push({ name: newItem.name, quantity: qty, minQuantity: minQty, unit: newItem.unit });
    }
    importedCount += 1;
  }

  if (lowStockItems.length > 0 && lowStockItems.length <= 3) {
    for (const low of lowStockItems) {
      stmts.push(buildLowStockNotificationStatement(db, input.tenantId, low, nowIso));
    }
  } else if (lowStockItems.length > 3) {
    const sampleNames = lowStockItems
      .slice(0, 3)
      .map((l) => l.name)
      .join(', ');
    stmts.push(
      db
        .prepare(
          `INSERT INTO notifications (
            id, tenant_id, title, body, category, read, target_tab, amount_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          `notif_${crypto.randomUUID().slice(0, 10)}`,
          input.tenantId,
          'Stock bajo en productos importados',
          `${lowStockItems.length} productos ingresaron por debajo del mínimo (${sampleNames} y más).`,
          'alert',
          0,
          'stock',
          `${lowStockItems.length} ítems`,
          nowIso
        )
    );
  }

  // Ejecutamos en bloques de 75 sentencias para respetar límites de batch en D1
  for (let i = 0; i < stmts.length; i += 75) {
    await db.batch(stmts.slice(i, i + 75));
  }

  return {
    importedCount,
    updatedCount,
    skippedCount,
    lowStockItems,
  };
}

export async function deleteStockItem(
  db: D1Database,
  itemId: string,
  tenantId: string
): Promise<boolean> {
  await ensureDbReady(db);
  const res = await db
    .prepare('DELETE FROM stock_items WHERE id = ? AND tenant_id = ?')
    .bind(itemId, tenantId)
    .run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function listBotMessages(
  db: D1Database,
  tenantId: string,
  limit: number = 60
): Promise<BotChatMessage[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare(
      'SELECT * FROM bot_messages WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .bind(tenantId, Math.min(Math.max(limit, 1), 150))
    .all<Record<string, unknown>>();
  return ((res.results || []) as Array<Record<string, unknown>>)
    .map(mapBotMessageRow)
    .reverse();
}

export async function appendBotMessages(
  db: D1Database,
  tenantId: string,
  messages: Array<Omit<BotChatMessage, 'id' | 'tenantId' | 'createdAt'> & { createdAt?: string }>
): Promise<BotChatMessage[]> {
  await ensureDbReady(db);
  const baseMs = Date.now();
  const built: BotChatMessage[] = messages.map((m, idx) => ({
    id: `bot_${crypto.randomUUID().slice(0, 10)}`,
    tenantId,
    role: m.role,
    channel: m.channel,
    content: m.content,
    ...(m.createdByName ? { createdByName: m.createdByName } : {}),
    createdAt: m.createdAt || new Date(baseMs + idx).toISOString(),
  }));

  await db.batch([
    ...built.map((m) => buildInsertBotMessageStatement(db, m)),
    db
      .prepare(
        `DELETE FROM bot_messages WHERE tenant_id = ? AND id NOT IN (
          SELECT id FROM bot_messages WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 120
        )`
      )
      .bind(tenantId, tenantId),
  ]);

  return built;
}

export async function clearBotMessages(
  db: D1Database,
  tenantId: string
): Promise<void> {
  await ensureDbReady(db);
  await db
    .prepare('DELETE FROM bot_messages WHERE tenant_id = ?')
    .bind(tenantId)
    .run();
}

function parseJsonObject<T>(raw: unknown): T | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : undefined;
  } catch {
    return undefined;
  }
}

function mapCashSessionRow(row: Record<string, unknown>): CashSession {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    status: row.status === 'closed' ? 'closed' : 'open',
    ...(row.opened_by_profile_id
      ? { openedByProfileId: String(row.opened_by_profile_id) }
      : {}),
    openedByName: String(row.opened_by_name || ''),
    openedAt: String(row.opened_at),
    openingCash: Number(row.opening_cash) || 0,
    ...(row.closed_by_profile_id
      ? { closedByProfileId: String(row.closed_by_profile_id) }
      : {}),
    ...(row.closed_by_name ? { closedByName: String(row.closed_by_name) } : {}),
    ...(row.closed_at ? { closedAt: String(row.closed_at) } : {}),
    ...(row.expected_cash !== null && row.expected_cash !== undefined
      ? { expectedCash: Number(row.expected_cash) || 0 }
      : {}),
    ...(row.counted_cash !== null && row.counted_cash !== undefined
      ? { countedCash: Number(row.counted_cash) || 0 }
      : {}),
    ...(row.difference !== null && row.difference !== undefined
      ? { difference: Number(row.difference) || 0 }
      : {}),
    ...(parseJsonObject<Record<string, number>>(row.bill_breakdown_json)
      ? {
          billBreakdown: parseJsonObject<Record<string, number>>(
            row.bill_breakdown_json
          ),
        }
      : {}),
    ...(parseJsonObject<CashSessionSummary>(row.summary_json)
      ? {
          summary: parseJsonObject<CashSessionSummary>(row.summary_json),
        }
      : {}),
    ...(row.note ? { note: String(row.note) } : {}),
    createdAt: String(row.created_at),
  };
}

function mapCashMovementRow(row: Record<string, unknown>): CashMovement {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    sessionId: String(row.session_id),
    type: row.type === 'deposit' ? 'deposit' : 'withdrawal',
    amount: Number(row.amount) || 0,
    ...(row.note ? { note: String(row.note) } : {}),
    ...(row.created_by_profile_id
      ? { createdByProfileId: String(row.created_by_profile_id) }
      : {}),
    createdByName: String(row.created_by_name || ''),
    createdAt: String(row.created_at),
  };
}

export async function getOpenCashSession(
  db: D1Database,
  tenantId: string
): Promise<CashSession | null> {
  await ensureDbReady(db);
  const row = await db
    .prepare(
      `SELECT * FROM cash_sessions
       WHERE tenant_id = ? AND status = 'open'
       ORDER BY opened_at DESC LIMIT 1`
    )
    .bind(tenantId)
    .first<Record<string, unknown>>();
  return row ? mapCashSessionRow(row) : null;
}

export async function listCashSessions(
  db: D1Database,
  tenantId: string,
  limit = 60
): Promise<CashSession[]> {
  await ensureDbReady(db);
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const res = await db
    .prepare(
      `SELECT * FROM cash_sessions
       WHERE tenant_id = ?
       ORDER BY opened_at DESC LIMIT ?`
    )
    .bind(tenantId, safeLimit)
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapCashSessionRow);
}

export async function listCashMovementsForSession(
  db: D1Database,
  tenantId: string,
  sessionId: string
): Promise<CashMovement[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare(
      `SELECT * FROM cash_movements
       WHERE tenant_id = ? AND session_id = ?
       ORDER BY created_at ASC`
    )
    .bind(tenantId, sessionId)
    .all<Record<string, unknown>>();
  return (res.results || []).map(mapCashMovementRow);
}

export async function getCashSalesAggregate(
  db: D1Database,
  tenantId: string,
  fromIso: string,
  toIso: string
): Promise<{
  cashSales: number;
  fiadoSettlements: number;
  fiadoCollections: number;
  cashExpenses: number;
  cashPurchases: number;
}> {
  await ensureDbReady(db);
  const row = await db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN entry_type = 'sale' AND payment_method = 'Efectivo'
          AND fiado_settled_at IS NULL AND created_at >= ? AND created_at < ?
          THEN total_price ELSE 0 END), 0) AS cash_sales,
        COALESCE(SUM(CASE WHEN entry_type = 'sale' AND fiado_paid = 1
          AND fiado_paid_method = 'Efectivo'
          AND fiado_settled_at >= ? AND fiado_settled_at < ?
          THEN total_price ELSE 0 END), 0) AS fiado_settlements,
        COALESCE(SUM(CASE WHEN entry_type = 'cobro_fiado' AND payment_method = 'Efectivo'
          AND created_at >= ? AND created_at < ?
          THEN total_price ELSE 0 END), 0) AS fiado_collections,
        COALESCE(SUM(CASE WHEN entry_type = 'expense' AND payment_method = 'Efectivo'
          AND created_at >= ? AND created_at < ?
          THEN total_price ELSE 0 END), 0) AS cash_expenses,
        COALESCE(SUM(CASE WHEN entry_type = 'compra' AND payment_method = 'Efectivo'
          AND created_at >= ? AND created_at < ?
          THEN total_price ELSE 0 END), 0) AS cash_purchases
       FROM sales_items
       WHERE tenant_id = ?`
    )
    .bind(fromIso, toIso, fromIso, toIso, fromIso, toIso, fromIso, toIso, fromIso, toIso, tenantId)
    .first<Record<string, unknown>>();

  return {
    cashSales: Number(row?.cash_sales) || 0,
    fiadoSettlements: Number(row?.fiado_settlements) || 0,
    fiadoCollections: Number(row?.fiado_collections) || 0,
    cashExpenses: Number(row?.cash_expenses) || 0,
    cashPurchases: Number(row?.cash_purchases) || 0,
  };
}

export async function getCashMovementTotals(
  db: D1Database,
  tenantId: string,
  sessionId: string
): Promise<{ withdrawals: number; deposits: number }> {
  await ensureDbReady(db);
  const row = await db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'withdrawal' THEN amount ELSE 0 END), 0) AS withdrawals,
        COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount ELSE 0 END), 0) AS deposits
       FROM cash_movements
       WHERE tenant_id = ? AND session_id = ?`
    )
    .bind(tenantId, sessionId)
    .first<Record<string, unknown>>();
  return {
    withdrawals: Number(row?.withdrawals) || 0,
    deposits: Number(row?.deposits) || 0,
  };
}

export async function computeCashSessionExpected(
  db: D1Database,
  session: CashSession,
  untilIso: string = new Date().toISOString()
): Promise<CashSessionSummary> {
  const [sales, movementTotals] = await Promise.all([
    getCashSalesAggregate(db, session.tenantId, session.openedAt, untilIso),
    getCashMovementTotals(db, session.tenantId, session.id),
  ]);
  return computeCashExpected({
    openingCash: session.openingCash,
    ...sales,
    ...movementTotals,
  });
}

export class CashSessionError extends Error {
  code: 'CASH_SESSION_OPEN' | 'NO_OPEN_CASH_SESSION' | 'CASH_SESSION_CLOSED';

  constructor(
    code: 'CASH_SESSION_OPEN' | 'NO_OPEN_CASH_SESSION' | 'CASH_SESSION_CLOSED',
    message: string
  ) {
    super(message);
    this.name = 'CashSessionError';
    this.code = code;
  }
}

export async function openCashSession(
  db: D1Database,
  input: {
    tenantId: string;
    profileId: string;
    profileName: string;
    openingCash: number;
  }
): Promise<CashSession> {
  await ensureDbReady(db);
  const existing = await getOpenCashSession(db, input.tenantId);
  if (existing) {
    throw new CashSessionError(
      'CASH_SESSION_OPEN',
      'Ya hay un turno de caja abierto.'
    );
  }

  const nowIso = new Date().toISOString();
  const id = `cash_${crypto.randomUUID().slice(0, 10)}`;
  try {
    await db
      .prepare(
        `INSERT INTO cash_sessions (
          id, tenant_id, status, opened_by_profile_id, opened_by_name,
          opened_at, opening_cash, created_at
        ) VALUES (?, ?, 'open', ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        input.tenantId,
        input.profileId,
        input.profileName,
        nowIso,
        Math.max(0, Math.round(input.openingCash * 100) / 100),
        nowIso
      )
      .run();
  } catch {
    // La unique partial index evita dos aperturas simultáneas.
    throw new CashSessionError(
      'CASH_SESSION_OPEN',
      'Ya hay un turno de caja abierto.'
    );
  }

  const created = await db
    .prepare('SELECT * FROM cash_sessions WHERE id = ? AND tenant_id = ?')
    .bind(id, input.tenantId)
    .first<Record<string, unknown>>();
  if (!created) {
    throw new CashSessionError('NO_OPEN_CASH_SESSION', 'No se pudo abrir la caja.');
  }
  return mapCashSessionRow(created);
}

export async function addCashMovement(
  db: D1Database,
  input: {
    tenantId: string;
    profileId: string;
    profileName: string;
    type: CashMovementType;
    amount: number;
    note?: string;
  }
): Promise<CashMovement> {
  await ensureDbReady(db);
  const session = await getOpenCashSession(db, input.tenantId);
  if (!session) {
    throw new CashSessionError(
      'NO_OPEN_CASH_SESSION',
      'Abrí un turno de caja antes de registrar movimientos.'
    );
  }

  const id = `cashmov_${crypto.randomUUID().slice(0, 10)}`;
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO cash_movements (
        id, tenant_id, session_id, type, amount, note,
        created_by_profile_id, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.tenantId,
      session.id,
      input.type,
      Math.round(input.amount * 100) / 100,
      input.note || null,
      input.profileId,
      input.profileName,
      nowIso
    )
    .run();

  const created = await db
    .prepare('SELECT * FROM cash_movements WHERE id = ? AND tenant_id = ?')
    .bind(id, input.tenantId)
    .first<Record<string, unknown>>();
  if (!created) {
    throw new CashSessionError(
      'NO_OPEN_CASH_SESSION',
      'No se pudo registrar el movimiento.'
    );
  }
  return mapCashMovementRow(created);
}

export async function closeCashSession(
  db: D1Database,
  input: {
    tenantId: string;
    profileId: string;
    profileName: string;
    sessionId: string;
    countedCash: number;
    billBreakdown?: Record<string, number>;
    note?: string;
  }
): Promise<{ session: CashSession; summary: CashSessionSummary }> {
  await ensureDbReady(db);
  const session = await getOpenCashSession(db, input.tenantId);
  if (!session || session.id !== input.sessionId) {
    throw new CashSessionError(
      'NO_OPEN_CASH_SESSION',
      'No hay un turno abierto para cerrar.'
    );
  }

  const nowIso = new Date().toISOString();
  const summary = await computeCashSessionExpected(db, session, nowIso);
  const countedCash = Math.max(0, Math.round(input.countedCash * 100) / 100);
  const difference = computeCashDifference(countedCash, summary.expectedCash);

  const result = await db
    .prepare(
      `UPDATE cash_sessions SET
        status = 'closed', closed_by_profile_id = ?, closed_by_name = ?,
        closed_at = ?, expected_cash = ?, counted_cash = ?, difference = ?,
        bill_breakdown_json = ?, summary_json = ?, note = ?
       WHERE id = ? AND tenant_id = ? AND status = 'open'`
    )
    .bind(
      input.profileId,
      input.profileName,
      nowIso,
      summary.expectedCash,
      countedCash,
      difference,
      input.billBreakdown ? JSON.stringify(input.billBreakdown) : null,
      JSON.stringify(summary),
      input.note || null,
      session.id,
      input.tenantId
    )
    .run();

  if (!result.meta || result.meta.changes === 0) {
    throw new CashSessionError(
      'NO_OPEN_CASH_SESSION',
      'El turno ya estaba cerrado.'
    );
  }

  const closedRow = await db
    .prepare('SELECT * FROM cash_sessions WHERE id = ? AND tenant_id = ?')
    .bind(session.id, input.tenantId)
    .first<Record<string, unknown>>();
  if (!closedRow) {
    throw new CashSessionError(
      'CASH_SESSION_CLOSED',
      'No se pudo leer el cierre.'
    );
  }

  if (Math.abs(difference) >= CASH_DIFFERENCE_ALERT_THRESHOLD_ARS) {
    const kind = difference > 0 ? 'sobrante' : 'faltante';
    const amount = `$ ${Math.round(Math.abs(difference)).toLocaleString('es-AR')}`;
    await createNotification(db, {
      tenantId: input.tenantId,
      title: `Arqueo de caja con ${kind}`,
      body: `${input.profileName} cerró el turno con un ${kind} de ${amount}. Esperado: $ ${Math.round(summary.expectedCash).toLocaleString('es-AR')} · Contado: $ ${Math.round(countedCash).toLocaleString('es-AR')}.`,
      category: 'alert',
      targetTab: 'cash',
      amountLabel: `${difference > 0 ? '+' : '-'}${amount}`,
    });
  }

  return { session: mapCashSessionRow(closedRow), summary };
}

export async function getCashAssistantSnapshot(
  db: D1Database,
  tenantId: string
): Promise<{
  openSession: {
    openedAt: string;
    openedByName: string;
    openingCash: number;
    expectedCash: number;
  } | null;
  lastClosed: {
    closedAt: string;
    closedByName: string;
    expectedCash: number;
    countedCash: number;
    difference: number;
    note?: string;
  } | null;
}> {
  await ensureDbReady(db);
  const openSession = await getOpenCashSession(db, tenantId);
  const closedRes = await db
    .prepare(
      `SELECT * FROM cash_sessions
       WHERE tenant_id = ? AND status = 'closed'
       ORDER BY closed_at DESC LIMIT 1`
    )
    .bind(tenantId)
    .first<Record<string, unknown>>();

  let open: {
    openedAt: string;
    openedByName: string;
    openingCash: number;
    expectedCash: number;
  } | null = null;
  if (openSession) {
    const summary = await computeCashSessionExpected(db, openSession);
    open = {
      openedAt: openSession.openedAt,
      openedByName: openSession.openedByName,
      openingCash: openSession.openingCash,
      expectedCash: summary.expectedCash,
    };
  }

  const closed = closedRes ? mapCashSessionRow(closedRes) : null;
  return {
    openSession: open,
    lastClosed:
      closed && closed.closedAt
        ? {
            closedAt: closed.closedAt,
            closedByName: closed.closedByName || closed.openedByName,
            expectedCash: closed.expectedCash || 0,
            countedCash: closed.countedCash || 0,
            difference: closed.difference || 0,
            ...(closed.note ? { note: closed.note } : {}),
          }
        : null,
  };
}

export async function getFullTenantExportData(
  db: D1Database,
  tenantId: string
): Promise<{
  tenant: StoredTenant | undefined;
  sales: SaleItem[];
  profiles: TenantProfile[];
  cashSessions: CashSession[];
  cashMovements: CashMovement[];
  exportedAt: string;
}> {
  const [tenant, sales, profiles, cashSessions] = await Promise.all([
    getTenantById(db, tenantId),
    listSalesForTenant(db, tenantId),
    getProfilesForTenant(db, tenantId),
    listCashSessions(db, tenantId, 500),
  ]);
  const sessionIds = cashSessions.map((s) => s.id);
  let cashMovements: CashMovement[] = [];
  if (sessionIds.length > 0) {
    const placeholders = sessionIds.map(() => '?').join(',');
    const movementsRes = await db
      .prepare(
        `SELECT * FROM cash_movements
         WHERE tenant_id = ? AND session_id IN (${placeholders})
         ORDER BY created_at ASC`
      )
      .bind(tenantId, ...sessionIds)
      .all<Record<string, unknown>>();
    cashMovements = (movementsRes.results || []).map(mapCashMovementRow);
  }
  return {
    tenant,
    sales,
    profiles,
    cashSessions,
    cashMovements,
    exportedAt: new Date().toISOString(),
  };
}

export async function getKioscoVoiceConfig(
  db: D1Database,
  tenantId: string
): Promise<KioscoVoiceConfig> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT config_json FROM tenant_voice_configs WHERE tenant_id = ?')
    .bind(tenantId)
    .first<{ config_json: string }>();
  if (!row) {
    return {
      ...DEFAULT_KIOSCO_VOICE_CONFIG,
      envaseRatios: { ...DEFAULT_KIOSCO_VOICE_CONFIG.envaseRatios },
      glossary: DEFAULT_KIOSCO_VOICE_CONFIG.glossary.map((g) => ({ ...g })),
    };
  }
  try {
    const existing = JSON.parse(row.config_json) as Partial<KioscoVoiceConfig>;
    const rawDefault = existing.defaultPaymentMethod;
    const defaultPaymentMethod: AssumablePaymentMethod =
      rawDefault === 'Mercado Pago' ||
      rawDefault === 'Transferencia' ||
      rawDefault === 'Tarjeta'
        ? rawDefault
        : 'Efectivo';
    return {
      ...DEFAULT_KIOSCO_VOICE_CONFIG,
      ...existing,
      defaultPaymentMethod,
      envaseRatios: {
        ...DEFAULT_KIOSCO_VOICE_CONFIG.envaseRatios,
        ...(existing.envaseRatios || {}),
      },
      glossary: Array.isArray(existing.glossary)
        ? existing.glossary
        : [...DEFAULT_KIOSCO_VOICE_CONFIG.glossary],
    };
  } catch {
    return {
      ...DEFAULT_KIOSCO_VOICE_CONFIG,
      envaseRatios: { ...DEFAULT_KIOSCO_VOICE_CONFIG.envaseRatios },
      glossary: DEFAULT_KIOSCO_VOICE_CONFIG.glossary.map((g) => ({ ...g })),
    };
  }
}

export async function updateKioscoVoiceConfig(
  db: D1Database,
  tenantId: string,
  patch: Partial<KioscoVoiceConfig>
): Promise<KioscoVoiceConfig> {
  const curr = await getKioscoVoiceConfig(db, tenantId);
  const next: KioscoVoiceConfig = {
    ...curr,
    ...(patch.currency === 'ARS' || patch.currency === 'USD' || patch.currency === 'UYU'
      ? { currency: patch.currency }
      : {}),
    ...(typeof patch.audioRetentionDays === 'number' && patch.audioRetentionDays >= 1
      ? { audioRetentionDays: Math.min(365, Math.round(patch.audioRetentionDays)) }
      : {}),
    ...(typeof patch.dailyBudgetUsd === 'number' && patch.dailyBudgetUsd > 0
      ? { dailyBudgetUsd: Math.round(patch.dailyBudgetUsd * 100) / 100 }
      : {}),
    ...(typeof patch.monthlyBudgetUsd === 'number' && patch.monthlyBudgetUsd > 0
      ? { monthlyBudgetUsd: Math.round(patch.monthlyBudgetUsd * 100) / 100 }
      : {}),
    ...(patch.defaultPaymentMethod === 'Efectivo' ||
    patch.defaultPaymentMethod === 'Mercado Pago' ||
    patch.defaultPaymentMethod === 'Transferencia' ||
    patch.defaultPaymentMethod === 'Tarjeta'
      ? { defaultPaymentMethod: patch.defaultPaymentMethod }
      : {}),
    envaseRatios: patch.envaseRatios
      ? {
          ...curr.envaseRatios,
          ...patch.envaseRatios,
        }
      : curr.envaseRatios,
    glossary: Array.isArray(patch.glossary)
      ? patch.glossary
          .filter((g) => g.heard?.trim() && g.normalized?.trim())
          .map((g) => ({
            id: g.id || `gl_${crypto.randomUUID().slice(0, 6)}`,
            heard: g.heard.trim(),
            normalized: g.normalized.trim(),
          }))
      : curr.glossary,
  };

  await db
    .prepare(
      `INSERT OR REPLACE INTO tenant_voice_configs (tenant_id, config_json, updated_at) VALUES (?, ?, ?)`
    )
    .bind(tenantId, JSON.stringify(next), new Date().toISOString())
    .run();

  return next;
}

function summarizeVoiceUsage(stored?: Partial<VoiceUsageSummary>): VoiceUsageSummary {
  const now = new Date();
  const startTodayMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startMonthMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  const logs = (stored?.recentLogs || []).slice(0, 60);
  let todayAudioSeconds = 0;
  let estimatedCostTodayUsd = 0;
  let estimatedCostMonthUsd = 0;

  for (const log of logs) {
    const ts = Date.parse(log.createdAt);
    if (ts >= startMonthMs) {
      estimatedCostMonthUsd += log.estimatedCostUsd;
    }
    if (ts >= startTodayMs) {
      todayAudioSeconds += log.audioSeconds;
      estimatedCostTodayUsd += log.estimatedCostUsd;
    }
  }

  return {
    totalOps: stored?.totalOps || 0,
    correctedOps: stored?.correctedOps || 0,
    totalAudioSeconds: stored?.totalAudioSeconds || 0,
    todayAudioSeconds: Math.round(todayAudioSeconds * 10) / 10,
    estimatedCostMonthUsd: Math.round(estimatedCostMonthUsd * 10000) / 10000,
    estimatedCostTodayUsd: Math.round(estimatedCostTodayUsd * 10000) / 10000,
    rateLimitRemainingRequests: stored?.rateLimitRemainingRequests ?? null,
    rateLimitRemainingAudioSec: stored?.rateLimitRemainingAudioSec ?? null,
    rateLimitResetAt: stored?.rateLimitResetAt ?? null,
    recentLogs: logs.slice(0, 15),
  };
}

async function readRawVoiceUsage(
  db: D1Database,
  tenantId: string
): Promise<VoiceUsageSummary> {
  await ensureDbReady(db);
  const row = await db
    .prepare('SELECT usage_json FROM tenant_voice_usages WHERE tenant_id = ?')
    .bind(tenantId)
    .first<{ usage_json: string }>();
  if (!row) {
    return {
      totalOps: 0,
      correctedOps: 0,
      totalAudioSeconds: 0,
      todayAudioSeconds: 0,
      estimatedCostMonthUsd: 0,
      estimatedCostTodayUsd: 0,
      recentLogs: [],
    };
  }
  try {
    return JSON.parse(row.usage_json) as VoiceUsageSummary;
  } catch {
    return {
      totalOps: 0,
      correctedOps: 0,
      totalAudioSeconds: 0,
      todayAudioSeconds: 0,
      estimatedCostMonthUsd: 0,
      estimatedCostTodayUsd: 0,
      recentLogs: [],
    };
  }
}

export async function getVoiceUsageSummary(
  db: D1Database,
  tenantId: string
): Promise<VoiceUsageSummary> {
  const raw = await readRawVoiceUsage(db, tenantId);
  return summarizeVoiceUsage(raw);
}

export async function recordVoiceTelemetry(
  db: D1Database,
  tenantId: string,
  entry: {
    model: string;
    audioSeconds: number;
    latencyMs: number;
    estimatedCostUsd: number;
    correctedByUser?: boolean;
    rawTranscript?: string;
    rateLimitRemainingRequests?: number | null;
    rateLimitRemainingAudioSec?: number | null;
    rateLimitResetAt?: string | null;
    opConfirmed?: boolean;
  }
): Promise<VoiceUsageSummary> {
  const prev = await readRawVoiceUsage(db, tenantId);

  const nextLogs =
    entry.rawTranscript !== undefined
      ? [
          {
            id: `v_${crypto.randomUUID().slice(0, 8)}`,
            model: entry.model,
            audioSeconds: Math.round(entry.audioSeconds * 10) / 10,
            latencyMs: Math.round(entry.latencyMs),
            estimatedCostUsd: Math.round(entry.estimatedCostUsd * 100000) / 100000,
            correctedByUser: Boolean(entry.correctedByUser),
            rawTranscript: entry.rawTranscript,
            createdAt: new Date().toISOString(),
          },
          ...(prev.recentLogs || []),
        ].slice(0, 100)
      : prev.recentLogs || [];

  const nextRaw: VoiceUsageSummary = {
    ...prev,
    totalOps: prev.totalOps + (entry.opConfirmed ? 1 : 0),
    correctedOps: prev.correctedOps + (entry.correctedByUser ? 1 : 0),
    totalAudioSeconds: Math.round((prev.totalAudioSeconds + entry.audioSeconds) * 10) / 10,
    ...(entry.rateLimitRemainingRequests !== undefined
      ? { rateLimitRemainingRequests: entry.rateLimitRemainingRequests }
      : {}),
    ...(entry.rateLimitRemainingAudioSec !== undefined
      ? { rateLimitRemainingAudioSec: entry.rateLimitRemainingAudioSec }
      : {}),
    ...(entry.rateLimitResetAt !== undefined
      ? { rateLimitResetAt: entry.rateLimitResetAt }
      : {}),
    recentLogs: nextLogs,
  };

  await db
    .prepare(
      `INSERT OR REPLACE INTO tenant_voice_usages (tenant_id, usage_json, updated_at) VALUES (?, ?, ?)`
    )
    .bind(tenantId, JSON.stringify(nextRaw), new Date().toISOString())
    .run();

  return summarizeVoiceUsage(nextRaw);
}

export async function getTopProductNamesForTenant(
  db: D1Database,
  tenantId: string,
  limit: number = 40
): Promise<string[]> {
  await ensureDbReady(db);
  const res = await db
    .prepare(
      `SELECT product_name, SUM(quantity) as total_qty
       FROM sales_items
       WHERE tenant_id = ?
         AND entry_type NOT IN ('expense', 'envase_cliente', 'cobro_fiado')
         AND trim(product_name) != ''
       GROUP BY lower(trim(product_name))
       ORDER BY total_qty DESC
       LIMIT ?`
    )
    .bind(tenantId, limit)
    .all<{ product_name: string }>();

  return (res.results || []).map((r) => String(r.product_name).trim()).filter(Boolean);
}

// Foreground sync only needs recent history plus anything still open. Sending
// the whole sales_items table on every change would grow without bound and
// burn D1 rows-read on the Free plan, so the window below is the default.
export const DEFAULT_SALES_WINDOW_DAYS = 120;
export const DEFAULT_SALES_WINDOW_LIMIT = 2000;
const MAX_SALES_WINDOW_DAYS = 3650;
const MAX_SALES_WINDOW_LIMIT = 5000;

function clampWindowDays(value?: number): number {
  if (!value || !Number.isFinite(value)) return DEFAULT_SALES_WINDOW_DAYS;
  return Math.min(Math.max(Math.floor(value), 1), MAX_SALES_WINDOW_DAYS);
}

function clampSalesLimit(value?: number): number {
  if (!value || !Number.isFinite(value)) return DEFAULT_SALES_WINDOW_LIMIT;
  return Math.min(Math.max(Math.floor(value), 1), MAX_SALES_WINDOW_LIMIT);
}

/**
 * Recent sales window + all still-open records (unsettled fiado / pending
 * envases), so fiado and envase balances never lose old pending items while
 * the bulk of the table stays out of the hot path.
 */
export async function listSalesForSync(
  db: D1Database,
  tenantId: string,
  opts: { windowDays?: number; limit?: number } = {}
): Promise<{ sales: SaleItem[]; windowStart: string; truncated: boolean }> {
  await ensureDbReady(db);
  const windowDays = clampWindowDays(opts.windowDays);
  const limit = clampSalesLimit(opts.limit);
  const windowStart = new Date(Date.now() - windowDays * 86_400_000).toISOString();

  const [recentRes, openRes] = await db.batch([
    db
      .prepare(
        `SELECT * FROM sales_items
         WHERE tenant_id = ? AND created_at >= ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .bind(tenantId, windowStart, limit),
    db
      .prepare(
        `SELECT * FROM sales_items
         WHERE tenant_id = ? AND created_at < ?
           AND (
             (payment_method = 'Fiado' AND fiado_paid = 0)
             OR (entry_type = 'envase_cliente' AND envase_returned = 0)
           )
         ORDER BY created_at DESC`
      )
      .bind(tenantId, windowStart),
  ]);

  const recentRows = (recentRes.results || []) as Array<Record<string, unknown>>;
  const openRows = (openRes.results || []) as Array<Record<string, unknown>>;
  const sales = [...recentRows, ...openRows].map(mapSaleRow);
  return {
    sales,
    windowStart,
    truncated: recentRows.length >= limit,
  };
}

/**
 * Keyset-free paged history for explicit "load full history" actions and
 * exports. Never called by the polling loop.
 */
export async function listSalesPage(
  db: D1Database,
  tenantId: string,
  opts: { from?: string; to?: string; limit?: number; offset?: number } = {}
): Promise<{ items: SaleItem[]; hasMore: boolean; nextOffset: number | null }> {
  await ensureDbReady(db);
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? 500), 1), 1000);
  const offset = Math.max(Math.floor(opts.offset ?? 0), 0);
  const clauses = ['tenant_id = ?'];
  const binds: Array<string | number> = [tenantId];
  if (opts.from) {
    clauses.push('created_at >= ?');
    binds.push(opts.from);
  }
  if (opts.to) {
    clauses.push('created_at <= ?');
    binds.push(opts.to);
  }

  const res = await db
    .prepare(
      `SELECT * FROM sales_items
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit + 1, offset)
    .all<Record<string, unknown>>();

  const rows = (res.results || []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: pageRows.map(mapSaleRow),
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
  };
}

export async function getSyncSnapshot(
  db: D1Database,
  tenantId: string,
  clientVersion?: string,
  opts: { windowDays?: number; limit?: number } = {}
): Promise<{
  unchanged: boolean;
  version: string;
  tenant?: StoredTenant;
  sales?: SaleItem[];
  notifications?: AppNotification[];
  windowStart?: string;
  truncated?: boolean;
}> {
  await ensureDbReady(db);

  // The foreground sync polls every 45 s. Reading the tenant row (1 row) is
  // enough to detect changes because sales/notification triggers bump
  // data_version. This avoids COUNT(*)/MAX() table scans on every poll, which
  // would otherwise burn the D1 Free 5M rows-read/day budget.
  const rawTenant = await db
    .prepare('SELECT * FROM tenants WHERE id = ?')
    .bind(tenantId)
    .first<Record<string, unknown>>();

  if (!rawTenant) {
    return { unchanged: false, version: '' };
  }
  const tenant = mapTenantRow(rawTenant);

  const version = [
    Number(rawTenant.data_version || 0),
    tenant.planTier || 'base',
    tenant.subscriptionStatus,
    tenant.whatsappActivated ? 1 : 0,
    tenant.referralBonusMonths,
    tenant.whatsappPhone,
  ].join('|');

  if (clientVersion && clientVersion === version) {
    return { unchanged: true, version };
  }

  const [windowed, notifsRes] = await Promise.all([
    listSalesForSync(db, tenantId, opts),
    db
      .prepare('SELECT * FROM notifications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(tenantId)
      .all<Record<string, unknown>>(),
  ]);

  return {
    unchanged: false,
    version,
    tenant,
    sales: windowed.sales,
    notifications: ((notifsRes.results || []) as Array<Record<string, unknown>>).map(mapNotificationRow),
    windowStart: windowed.windowStart,
    truncated: windowed.truncated,
  };
}

export async function checkLoginRateLimit(
  db: D1Database,
  rules: RateLimitRule[],
  nowMs: number = Date.now()
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  if (rules.length === 0) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  await ensureDbReady(db);
  // Batch the per-rule lookups into a single D1 round trip (login is a hot
  // path and avoids one network hop per rule).
  const results = await db.batch<StoredRateLimitRow>(
    rules.map((rule) =>
      db
        .prepare(
          'SELECT rate_key, failures, first_failure_at, locked_until FROM login_rate_limits WHERE rate_key = ?'
        )
        .bind(rule.key)
    )
  );
  let maxRetryAfter = 0;
  for (const result of results) {
    const row = (result.results?.[0] as StoredRateLimitRow | undefined) || null;
    const status = checkRateLimitRow(row, nowMs);
    if (status.blocked && status.retryAfterSeconds > maxRetryAfter) {
      maxRetryAfter = status.retryAfterSeconds;
    }
  }
  return {
    blocked: maxRetryAfter > 0,
    retryAfterSeconds: maxRetryAfter,
  };
}

export async function recordFailedLoginAttempt(
  db: D1Database,
  rules: RateLimitRule[],
  nowMs: number = Date.now()
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  if (rules.length === 0) {
    return { locked: false, retryAfterSeconds: 0 };
  }
  await ensureDbReady(db);
  const updatedAt = new Date(nowMs).toISOString();
  let maxRetryAfter = 0;

  for (const rule of rules) {
    const row = await db
      .prepare(
        'SELECT rate_key, failures, first_failure_at, locked_until FROM login_rate_limits WHERE rate_key = ?'
      )
      .bind(rule.key)
      .first<StoredRateLimitRow>();
    const next = computeNextFailureState(row, rule.maxFailures, nowMs);
    await db
      .prepare(
        `INSERT INTO login_rate_limits (rate_key, failures, first_failure_at, locked_until, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(rate_key) DO UPDATE SET
           failures = excluded.failures,
           first_failure_at = excluded.first_failure_at,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`
      )
      .bind(rule.key, next.failures, next.firstFailureAt, next.lockedUntil, updatedAt)
      .run();

    if (next.isLocked && next.retryAfterSeconds > maxRetryAfter) {
      maxRetryAfter = next.retryAfterSeconds;
    }
  }

  return {
    locked: maxRetryAfter > 0,
    retryAfterSeconds: maxRetryAfter,
  };
}

export async function clearLoginRateLimit(
  db: D1Database,
  rules: RateLimitRule[]
): Promise<void> {
  if (rules.length === 0) return;
  await ensureDbReady(db);
  await db.batch(
    rules.map((rule) =>
      db.prepare('DELETE FROM login_rate_limits WHERE rate_key = ?').bind(rule.key)
    )
  );
}
