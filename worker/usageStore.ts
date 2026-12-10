/// <reference types="@cloudflare/workers-types" />

/**
 * Self-metering for free-tier providers that do not expose a simple usage
 * endpoint (Groq and Meta). Cloudflare usage is queried through GraphQL in
 * cloudflareUsage.ts.
 *
 * The tables are created here (not only in the main bootstrap) so existing
 * databases also get them without a manual migration.
 */

const USAGE_SCHEMA_STATEMENTS = [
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
];

const usageSchemaReady = new WeakSet<object>();

export async function ensureUsageSchema(db: D1Database): Promise<void> {
  if (usageSchemaReady.has(db)) return;
  await db.batch(USAGE_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  usageSchemaReady.add(db);
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function utcMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function nextUtcMidnight(date = new Date()): string {
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
  );
  return next.toISOString();
}

export function nextUtcMonthStart(date = new Date()): string {
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return next.toISOString();
}

export async function recordUsage(
  db: D1Database,
  provider: 'groq' | 'meta' | 'cloudflare',
  metric: string,
  amount = 1,
  day = utcDay()
): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) return;
  await ensureUsageSchema(db);
  await db
    .prepare(
      `INSERT INTO usage_daily (day, provider, metric, value, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(day, provider, metric) DO UPDATE SET
         value = usage_daily.value + excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(day, provider, metric, amount, new Date().toISOString())
    .run();
}

export async function getDailyUsage(
  db: D1Database,
  provider: 'groq' | 'meta' | 'cloudflare',
  day = utcDay()
): Promise<Record<string, number>> {
  await ensureUsageSchema(db);
  const res = await db
    .prepare('SELECT metric, value FROM usage_daily WHERE day = ? AND provider = ?')
    .bind(day, provider)
    .all<{ metric: string; value: number }>();
  const usage: Record<string, number> = {};
  for (const row of res.results || []) {
    usage[row.metric] = Number(row.value) || 0;
  }
  return usage;
}

export async function recordWhatsappInbound(
  db: D1Database,
  senderId: string,
  month = utcMonth()
): Promise<void> {
  if (!senderId) return;
  await ensureUsageSchema(db);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO whatsapp_senders (month, sender_id, message_count, first_seen_at, last_seen_at)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(month, sender_id) DO UPDATE SET
           message_count = whatsapp_senders.message_count + 1,
           last_seen_at = excluded.last_seen_at`
      )
      .bind(month, senderId, now, now),
    db
      .prepare(
        `INSERT INTO usage_daily (day, provider, metric, value, updated_at)
         VALUES (?, 'meta', 'inbound_messages', 1, ?)
         ON CONFLICT(day, provider, metric) DO UPDATE SET
           value = usage_daily.value + 1,
           updated_at = excluded.updated_at`
      )
      .bind(utcDay(), now),
  ]);
}

/**
 * Cuenta las respuestas de servicio que enviamos por WhatsApp. Meta no expone
 * el saldo restante del cupo gratuito en la Cloud API, así que aproximamos el
 * consumo localmente: cada envío exitoso (respuesta del bot o confirmación de
 * operación) suma 1.
 */
export async function recordWhatsappOutbound(
  db: D1Database,
  amount = 1,
  day = utcDay()
): Promise<void> {
  await recordUsage(db, 'meta', 'outbound_service_messages', amount, day);
}

/**
 * Suma una métrica diaria a lo largo de un mes UTC. Se usa para reconstruir el
 * consumo mensual de Meta (el cupo gratuito es mensual), ya que usage_daily
 * guarda por día.
 */
export async function getUsageMonthTotal(
  db: D1Database,
  provider: 'groq' | 'meta' | 'cloudflare',
  metric: string,
  month = utcMonth()
): Promise<number> {
  await ensureUsageSchema(db);
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(value), 0) AS total
       FROM usage_daily
       WHERE provider = ? AND metric = ? AND substr(day, 1, 7) = ?`
    )
    .bind(provider, metric, month)
    .first<{ total: number }>();
  return Number(row?.total) || 0;
}

export async function getWhatsappMonthStats(
  db: D1Database,
  month = utcMonth()
): Promise<{ senders: number; messages: number }> {
  await ensureUsageSchema(db);
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS senders, COALESCE(SUM(message_count), 0) AS messages
       FROM whatsapp_senders WHERE month = ?`
    )
    .bind(month)
    .first<{ senders: number; messages: number }>();
  return {
    senders: Number(row?.senders) || 0,
    messages: Number(row?.messages) || 0,
  };
}

/**
 * Marca un estado de uso una sola vez por valor (por ejemplo, un aviso por
 * mes). Devuelve true si fue la primera vez en este período.
 */
export async function markUsageStateOnce(
  db: D1Database,
  provider: string,
  metric: string,
  value: string
): Promise<boolean> {
  await ensureUsageSchema(db);
  const existing = await db
    .prepare('SELECT value FROM usage_state WHERE provider = ? AND metric = ?')
    .bind(provider, metric)
    .first<{ value: string }>();
  if (existing?.value === value) return false;
  await db
    .prepare(
      `INSERT INTO usage_state (provider, metric, value, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(provider, metric) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(provider, metric, value, new Date().toISOString())
    .run();
  return true;
}

export async function getProviderCredential(
  db: D1Database,
  provider: string
): Promise<string | null> {
  await ensureUsageSchema(db);
  const row = await db
    .prepare('SELECT value FROM provider_credentials WHERE provider = ?')
    .bind(provider)
    .first<{ value: string }>();
  return row?.value || null;
}

export async function setProviderCredential(
  db: D1Database,
  provider: string,
  value: string
): Promise<void> {
  await ensureUsageSchema(db);
  await db
    .prepare(
      `INSERT INTO provider_credentials (provider, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(provider, value, new Date().toISOString())
    .run();
}

/**
 * Rough token estimate for the Groq text model when the provider response is
 * not available at the call site. Groq's TPD limit is 200k, so this is only a
 * guardrail; request counts are the primary metric.
 */
export function estimateTextTokens(promptChars: number, outputChars = 900): number {
  return Math.max(1, Math.ceil((Math.max(0, promptChars) + outputChars) / 4));
}
