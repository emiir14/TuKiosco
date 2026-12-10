/// <reference types="@cloudflare/workers-types" />

import { Hono, type Context, type Next } from 'hono';
import type { WorkerEnv } from './env';
import {
  bytesToBase64,
  signSessionToken,
  verifySessionToken,
  verifyWhatsappSignature,
  type TokenPayload,
} from './crypto';
import {
  hashPasswordWithEnv,
  verifyPasswordWithEnv,
} from './passwordHasher';
import {
  buildAuthLoginRateRules,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  buildUsageLoginRateRules,
  formatLockoutMessage,
  getClientIp,
  parseCookieValue,
  SESSION_COOKIE_NAME,
} from './authSecurity';
import {
  activateTenantWhatsappAndReward,
  adjustStockItem,
  appendBotMessages,
  checkLoginRateLimit,
  clearBotMessages,
  clearLoginRateLimit,
  createNotification,
  createStockItem,
  bulkImportStockItems,
  createSubProfile,
  createSupportTicket,
  createTenantAndOwner,
  deleteProfileByOwner,
  deleteSaleItem,
  deleteStockItem,
  DEMO_OPERATOR_ID,
  DEMO_OWNER_ID,
  DEMO_TENANT_ID,
  ensureDemoDatesFresh,
  exportOrDeleteCustomerData,
  findProfileByEmail,
  getActiveAuthContext,
  getFullTenantExportData,
  getKioscoVoiceConfig,
  getProfilesForTenant,
  getReferralsSummary,
  getSaleById,
  getSyncSnapshot,
  getTenantById,
  getTopProductNamesForTenant,
  getVoiceUsageSummary,
  insertSalesItems,
  listBotMessages,
  addCashMovement,
  closeCashSession,
  CashSessionError,
  computeCashSessionExpected,
  getCashAssistantSnapshot,
  getOpenCashSession,
  listCashMovementsForSession,
  listCashSessions,
  openCashSession,
  listNotificationsForTenant,
  listSalesForSync,
  listSalesPage,
  listSalesForTenant,
  listStockForTenant,
  markAllNotificationsRead,
  markNotificationRead,
  recordFailedLoginAttempt,
  recordVoiceTelemetry,
  renameOrMergeFiadoCustomer,
  resolveWhatsappSenderForWebhook,
  returnEnvaseItem,
  sanitizeProfile,
  saveArcaWaitlist,
  settleFiadoItem,
  undoConfirmedSaleWithinWindow,
  updateKioscoVoiceConfig,
  updateProfileByOwner,
  updateSaleItem,
  updateStockItem,
  updateTenantPlanTier,
  updateTenantSubscription,
  type StoredProfile,
  type StoredTenant,
} from './d1Store';
import {
  extractStructuredOperations,
  generateBusinessAssistantReply,
  GroqApiError,
  isGroqConfigured,
  isShortClipPromptEcho,
  parseSalesWithGroqOrLocal,
  transcribeAudioChunkWithGroq,
  transcribeAudioWithGroq,
} from './groq';
import {
  applyDomainGlossary,
  buildWhisperPrompt,
  filterWhisperHallucinations,
  normalizeArgentineNumbersAndUnits,
} from '../src/lib/voicePostprocess';
import { fetchCloudflareUsage } from './cloudflareUsage';
import {
  estimateTextTokens,
  getDailyUsage,
  getUsageMonthTotal,
  getWhatsappMonthStats,
  markUsageStateOnce,
  nextUtcMidnight,
  nextUtcMonthStart,
  recordUsage,
  recordWhatsappInbound,
  recordWhatsappOutbound,
  utcDay,
  utcMonth,
} from './usageStore';
import {
  canDeleteSaleItem,
  canEditSaleItem,
  isTenantSubscriptionPaused,
} from '../src/lib/permissions';
import {
  BILLING_CYCLES,
  calculatePlanPricing,
  formatPlanPriceArs,
  getBillingCycleOption,
  getPlanDefinition,
  hasPlanCapability,
  normalizeBillingCycle,
  normalizePlanTier,
  PLAN_CATALOG,
} from '../src/lib/plans';
import {
  buildBusinessAssistantContext,
  formatWhatsappOperationReply,
  isBusinessQuestion,
} from '../src/lib/botAssistant';
import type {
  BankTransferConfig,
  BillingCycle,
  ParsedSaleDraft,
  PaymentMethod,
  PlanCapability,
  PlanTier,
  ProductCategory,
  SaleEntryType,
  SaleSource,
  StockUnit,
  SubscriptionStatus,
  UsageMetricView,
  UsageOverview,
  UsageProviderView,
  UserRole,
} from '../src/types';

type AppVariables = {
  auth: TokenPayload;
  authToken: string;
  authProfile: StoredProfile;
  authTenant: StoredTenant;
};

type AppContext = Context<{ Bindings: WorkerEnv; Variables: AppVariables }>;

const VALID_CATEGORIES = new Set<ProductCategory>([
  'Bebidas',
  'Golosinas',
  'Cigarrillos',
  'Snacks',
  'Almacén',
  'Varios',
]);

const VALID_PAYMENTS = new Set<PaymentMethod>([
  'Efectivo',
  'Mercado Pago',
  'Transferencia',
  'Tarjeta',
  'Fiado',
]);

const VALID_ENTRY_TYPES = new Set<SaleEntryType>([
  'sale',
  'expense',
  'envase_cliente',
  'cobro_fiado',
  'devolucion_envases',
  'compra',
]);

function clampText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

const LLM_TXT_FALLBACK = `# TuKiosco

> Sistema argentino de registro de ventas por voz y WhatsApp para kioscos, maxikioscos y almacenes de barrio, sin control de stock obligatorio.

## Qué resuelve TuKiosco
TuKiosco reemplaza el cuaderno de papel del mostrador. En lugar de cargar miles de códigos de barras o frenar cuando hay fila, el dueño o los empleados envían un audio corto por WhatsApp (o graban/escriben directo en la web) diciendo qué vendieron, a qué precio y con qué medio de pago (Efectivo, Mercado Pago, Transferencia, Tarjeta o Fiado).

## Funcionalidades principales
- **Carga por voz o texto en tiempo real**: Transcribe pedidos naturales en español argentino y suma los ítems al tablero al instante.
- **Sin control de stock**: Pensado para arrancar en 1 minuto sin cargar listas previas.
- **WhatsApp silencioso**: El comercio envía audios al número vinculado y el sistema registra la venta sin responder mensajes en el chat.
- **Modo Mostrador con caja rápida**: Botones rápidos personalizables con productos frecuentes y cambio en vivo.
- **Perfiles Dueño y Cajero (Operador) con candado de 1 hora**: El dueño crea cuentas para sus empleados desde su panel.
- **Cierre de caja y descarga en Excel (.xlsx)**: Totales del día, desglose por medio de pago y planilla descargable.
- **Arqueo de caja por turno**: Fondo inicial, retiros de efectivo, conteo por total o por billete, diferencia contra lo esperado, alerta al dueño si supera $ 5.000 y cierres sellados en el historial.

## URLs públicas
- Inicio (Kioscos): /
- Sistema sin stock para maxikioscos: /maxikioscos
- Control de caja para despensas de barrio: /despensas
- Anotar ventas por voz para polirrubros: /polirrubros
- Demo interactiva en vivo: /demo
- Términos y Condiciones: /terminos
- Política de Privacidad: /privacidad
`;

const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

function getBaseUrl(c: AppContext): string {
  const envUrl = c.env.APP_URL?.trim();
  if (envUrl && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/$/, '');
  }
  const reqUrl = new URL(c.req.url);
  const proto = c.req.header('x-forwarded-proto') || reqUrl.protocol.replace(':', '') || 'https';
  const host = c.req.header('host') || reqUrl.host || 'localhost:3000';
  return `${proto}://${host}`;
}

async function readJsonBody(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isHttpsRequest(c: AppContext): boolean {
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) return forwardedProto === 'https';
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function setSessionCookie(c: AppContext, token: string): void {
  c.header('Set-Cookie', buildSessionCookieHeader(token, isHttpsRequest(c)));
}

function clearSessionCookie(c: AppContext): void {
  c.header('Set-Cookie', buildClearSessionCookieHeader(isHttpsRequest(c)));
}

function getRequestClientIp(c: AppContext): string {
  return getClientIp(c.req.header('cf-connecting-ip'), c.req.header('x-forwarded-for'));
}

async function requireAuth(c: AppContext, next: Next): Promise<Response | void> {
  const header = c.req.header('authorization');
  const bearerToken =
    header && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const rawToken =
    bearerToken ||
    parseCookieValue(c.req.header('cookie'), SESSION_COOKIE_NAME);

  if (!rawToken) {
    return c.json({ error: 'Sesión no iniciada' }, 401);
  }

  const decoded = await verifySessionToken(rawToken, c.env.SESSION_SECRET);
  if (!decoded) {
    return c.json({ error: 'Sesión inválida o expirada' }, 401);
  }

  const ctx = await getActiveAuthContext(c.env.DB, decoded.profileId, decoded.tenantId);
  if (!ctx) {
    return c.json({ error: 'Perfil o kiosco inactivo' }, 401);
  }

  c.set('auth', decoded);
  c.set('authToken', rawToken);
  c.set('authProfile', ctx.profile);
  c.set('authTenant', ctx.tenant);
  await next();
}

const USAGE_ADMIN_PROFILE_ID = 'usage_admin';

function usageTokenSecret(env: WorkerEnv): string {
  return `${env.SESSION_SECRET?.trim() || ''}::usage-admin`;
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function isUsagePanelConfigured(env: WorkerEnv): boolean {
  return Boolean(
    env.USAGE_ADMIN_USER?.trim() &&
      env.USAGE_ADMIN_PASSWORD?.trim() &&
      env.SESSION_SECRET?.trim()
  );
}

async function requireUsageAuth(c: AppContext, next: Next): Promise<Response | void> {
  if (!isUsagePanelConfigured(c.env)) {
    return c.json({ error: 'Panel de consumos no configurado.' }, 503);
  }
  const header = c.req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return c.json({ error: 'Sesión no iniciada' }, 401);
  }
  const decoded = await verifySessionToken(token, usageTokenSecret(c.env));
  if (!decoded || decoded.profileId !== USAGE_ADMIN_PROFILE_ID) {
    return c.json({ error: 'Sesión inválida o expirada' }, 401);
  }
  await next();
}

async function enforceSameOrigin(c: AppContext, next: Next): Promise<Response | void> {
  const origin = c.req.header('origin');
  const host =
    c.req.header('x-forwarded-host') ||
    c.req.header('host') ||
    new URL(c.req.url).host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return c.json({ error: 'Origen no permitido.' }, 403);
      }
    } catch {
      return c.json({ error: 'Origen inválido.' }, 403);
    }
  }
  await next();
}

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
});

// --- ROBOTS / SITEMAP / LLM ---
app.get('/robots.txt', (c) => {
  const baseUrl = getBaseUrl(c);
  return c.text(
    [
      'User-agent: *',
      'Allow: /',
      'Allow: /maxikioscos',
      'Allow: /despensas',
      'Allow: /polirrubros',
      'Allow: /demo',
      'Allow: /terminos',
      'Allow: /privacidad',
      'Disallow: /api/',
      'Disallow: /panel',
      'Disallow: /consumos',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n'),
    200,
    { 'Content-Type': 'text/plain; charset=utf-8' }
  );
});

app.get('/sitemap.xml', (c) => {
  const baseUrl = getBaseUrl(c);
  const urls = [
    { loc: `${baseUrl}/`, priority: '1.0', changefreq: 'weekly' },
    { loc: `${baseUrl}/maxikioscos`, priority: '0.9', changefreq: 'weekly' },
    { loc: `${baseUrl}/despensas`, priority: '0.9', changefreq: 'weekly' },
    { loc: `${baseUrl}/polirrubros`, priority: '0.9', changefreq: 'weekly' },
    { loc: `${baseUrl}/demo`, priority: '0.9', changefreq: 'weekly' },
    { loc: `${baseUrl}/terminos`, priority: '0.4', changefreq: 'monthly' },
    { loc: `${baseUrl}/privacidad`, priority: '0.4', changefreq: 'monthly' },
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;
  return c.text(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8' });
});

app.get('/llm.txt', async (c) => {
  if (c.env.ASSETS) {
    const assetRes = await c.env.ASSETS.fetch(c.req.raw);
    if (assetRes.ok) return assetRes;
  }
  return c.text(LLM_TXT_FALLBACK, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
});

app.get('/llms.txt', async (c) => {
  if (c.env.ASSETS) {
    const url = new URL('/llm.txt', c.req.url);
    const assetRes = await c.env.ASSETS.fetch(new Request(url.toString()));
    if (assetRes.ok) return assetRes;
  }
  return c.text(LLM_TXT_FALLBACK, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
});

// --- HEALTH ---
app.get('/api/health', async (c) => {
  let d1Connected = false;
  try {
    await c.env.DB.prepare('SELECT 1').first();
    d1Connected = true;
  } catch {
    d1Connected = false;
  }
  return c.json({
    ok: true,
    groqConfigured: isGroqConfigured(c.env.GROQ_API_KEY),
    d1Connected,
    runtime: 'cloudflare-workers-free',
  });
});

// --- PRIVATE USAGE PANEL (/consumos) ---
const USAGE_LIMITS = {
  workersRequestsPerDay: 100_000,
  workersCpuMsPerRequest: 10,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
  d1StorageBytes: 5 * 1024 * 1024 * 1024,
  d1Databases: 10,
  doRequestsPerDay: 100_000,
  doDurationGbSecondsPerDay: 13_000,
  groqWhisperRequestsPerDay: 2_000,
  groqWhisperAudioSecondsPerDay: 28_800,
  groqTextRequestsPerDay: 1_000,
  groqTextTokensPerDay: 200_000,
  metaFreeServiceMessagesPerMonth: 1_000,
};

function usageMetric(input: {
  id: string;
  label: string;
  used: number;
  limit: number | null;
  unit: string;
  resetAt: string | null;
  resetLabel: string;
  approximate?: boolean;
  perInvocation?: boolean;
  detail?: string;
  note?: string;
}): UsageMetricView {
  const used = Number.isFinite(input.used) && input.used > 0 ? input.used : 0;
  return {
    id: input.id,
    label: input.label,
    used,
    limit: input.limit,
    unit: input.unit,
    resetAt: input.resetAt,
    resetLabel: input.resetLabel,
    ...(input.approximate ? { approximate: true } : {}),
    ...(input.perInvocation ? { perInvocation: true } : {}),
    ...(input.detail ? { detail: input.detail } : {}),
    ...(input.note ? { note: input.note } : {}),
  };
}

function msLabel(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace('.', ',')} ms`;
}

function worstUsageStatus(
  metrics: UsageMetricView[]
): 'ok' | 'warning' | 'critical' {
  let status: 'ok' | 'warning' | 'critical' = 'ok';
  for (const metric of metrics) {
    if (!metric.limit || metric.limit <= 0) continue;
    const percent = (metric.used / metric.limit) * 100;
    if (percent >= 90) return 'critical';
    if (percent >= 70) status = 'warning';
  }
  return status;
}

app.post('/api/usage/login', enforceSameOrigin, async (c) => {
  c.header('Cache-Control', 'no-store');
  if (!isUsagePanelConfigured(c.env)) {
    return c.json({ error: 'Panel de consumos no configurado.' }, 503);
  }

  const rules = buildUsageLoginRateRules(getRequestClientIp(c));
  const limitStatus = await checkLoginRateLimit(c.env.DB, rules);
  if (limitStatus.blocked) {
    c.header('Retry-After', String(limitStatus.retryAfterSeconds));
    return c.json(
      {
        error: formatLockoutMessage(limitStatus.retryAfterSeconds),
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      429
    );
  }

  const body = await readJsonBody(c);
  const username = clampText(body.username, 120);
  const password = typeof body.password === 'string' ? body.password : '';
  const expectedUser = c.env.USAGE_ADMIN_USER?.trim() || '';
  const expectedPassword = c.env.USAGE_ADMIN_PASSWORD?.trim() || '';

  const ok =
    password.length <= 128 &&
    constantTimeStringEqual(username, expectedUser) &&
    constantTimeStringEqual(password, expectedPassword);
  if (!ok) {
    const attempt = await recordFailedLoginAttempt(c.env.DB, rules);
    if (attempt.locked) {
      c.header('Retry-After', String(attempt.retryAfterSeconds));
      return c.json(
        {
          error: formatLockoutMessage(attempt.retryAfterSeconds),
          retryAfterSeconds: attempt.retryAfterSeconds,
        },
        429
      );
    }
    return c.json({ error: 'Usuario o contraseña incorrectos.' }, 401);
  }

  await clearLoginRateLimit(c.env.DB, rules);

  const token = await signSessionToken(
    {
      profileId: USAGE_ADMIN_PROFILE_ID,
      tenantId: 'usage_admin',
      role: 'owner',
    },
    usageTokenSecret(c.env)
  );
  return c.json({ token, user: expectedUser });
});

app.get('/api/usage/overview', requireUsageAuth, async (c) => {
  c.header('Cache-Control', 'no-store');
  const now = new Date();
  const day = utcDay(now);
  const month = utcMonth(now);
  const dayReset = nextUtcMidnight(now);
  const monthReset = nextUtcMonthStart(now);

  const [groqUsage, metaUsage, whatsappStats, metaOutboundMonth, cloudflare] =
    await Promise.all([
      getDailyUsage(c.env.DB, 'groq', day),
      getDailyUsage(c.env.DB, 'meta', day),
      getWhatsappMonthStats(c.env.DB, month),
      getUsageMonthTotal(c.env.DB, 'meta', 'outbound_service_messages', month),
      fetchCloudflareUsage(c.env),
    ]);

  const averageWorkerCpuMs =
    cloudflare.workers.requests > 0
      ? cloudflare.workers.cpuTimeMs / cloudflare.workers.requests
      : 0;
  const totalWorkerCpuMs =
    cloudflare.workers.cpuTimeMs + cloudflare.workers.startupCpuMs;
  const startupCpuShare =
    totalWorkerCpuMs > 0
      ? Math.min(
          100,
          (cloudflare.workers.startupCpuMs / totalWorkerCpuMs) * 100
        )
      : 0;
  const workerCpuDetail =
    cloudflare.workers.requests > 0
      ? [
          `p95 ${msLabel(cloudflare.workers.cpuP95Ms)}`,
          `p99 ${msLabel(cloudflare.workers.cpuP99Ms)}`,
          `máx ${msLabel(cloudflare.workers.cpuMaxMs)}`,
          startupCpuShare > 0
            ? `arranque en frío ${Math.round(startupCpuShare)}% del CPU total`
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Sin invocaciones registradas hoy.';

  const cloudflareMetrics: UsageMetricView[] = [
    usageMetric({
      id: 'workers_requests',
      label: 'Workers · solicitudes',
      used: cloudflare.workers.requests,
      limit: USAGE_LIMITS.workersRequestsPerDay,
      unit: 'solicitudes',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'workers_cpu',
      label: 'Workers · CPU promedio por solicitud',
      used: averageWorkerCpuMs,
      limit: USAGE_LIMITS.workersCpuMsPerRequest,
      unit: 'ms',
      resetAt: null,
      resetLabel: 'Por invocación',
      approximate: true,
      perInvocation: true,
      detail: workerCpuDetail,
      note: 'El plan gratuito permite 10 ms de CPU por invocación, no un cupo diario. Cloudflare tolera picos aislados; si se repiten, corta la ejecución (error 1102).',
    }),
    usageMetric({
      id: 'workers_errors',
      label: 'Workers · errores',
      used: cloudflare.workers.errors,
      limit: null,
      unit: 'errores',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
      note: 'Incluye ejecuciones cortadas por límite de CPU (error 1102).',
    }),
    usageMetric({
      id: 'd1_rows_read',
      label: 'D1 · filas leídas',
      used: cloudflare.d1.rowsRead,
      limit: USAGE_LIMITS.d1RowsReadPerDay,
      unit: 'filas',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'd1_rows_written',
      label: 'D1 · filas escritas',
      used: cloudflare.d1.rowsWritten,
      limit: USAGE_LIMITS.d1RowsWrittenPerDay,
      unit: 'filas',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'd1_storage',
      label: 'D1 · almacenamiento total',
      used: cloudflare.d1.databaseSizeBytes,
      limit: USAGE_LIMITS.d1StorageBytes,
      unit: 'bytes',
      resetAt: null,
      resetLabel: 'No se reinicia',
      note: 'Suma de todas las bases D1 de la cuenta.',
    }),
    usageMetric({
      id: 'd1_databases',
      label: 'D1 · bases de datos',
      used: cloudflare.d1.databases,
      limit: USAGE_LIMITS.d1Databases,
      unit: 'bases',
      resetAt: null,
      resetLabel: 'No se reinicia',
    }),
    usageMetric({
      id: 'do_requests',
      label: 'Durable Objects · solicitudes',
      used: cloudflare.durableObjects.requests,
      limit: USAGE_LIMITS.doRequestsPerDay,
      unit: 'solicitudes',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'do_duration',
      label: 'Durable Objects · duración',
      used: cloudflare.durableObjects.durationSeconds,
      limit: null,
      unit: 's',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
      note: 'Informativo. El límite gratuito es 13.000 GB-s/día.',
    }),
    usageMetric({
      id: 'do_storage',
      label: 'Durable Objects · almacenamiento',
      used: cloudflare.durableObjects.storedBytes,
      limit: null,
      unit: 'bytes',
      resetAt: null,
      resetLabel: 'No se reinicia',
    }),
  ];

  const groqMetrics: UsageMetricView[] = [
    usageMetric({
      id: 'groq_whisper_requests',
      label: 'Whisper · solicitudes',
      used: groqUsage.whisper_requests || 0,
      limit: USAGE_LIMITS.groqWhisperRequestsPerDay,
      unit: 'solicitudes',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'groq_whisper_audio',
      label: 'Whisper · segundos de audio',
      used: groqUsage.whisper_audio_seconds || 0,
      limit: USAGE_LIMITS.groqWhisperAudioSecondsPerDay,
      unit: 's',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'groq_text_requests',
      label: 'Texto · solicitudes',
      used: groqUsage.text_requests || 0,
      limit: USAGE_LIMITS.groqTextRequestsPerDay,
      unit: 'solicitudes',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'groq_text_tokens',
      label: 'Texto · tokens',
      used: groqUsage.text_tokens || 0,
      limit: USAGE_LIMITS.groqTextTokensPerDay,
      unit: 'tokens',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
      approximate: true,
      note: 'Estimado desde el texto enviado; Groq no expone un contador diario.',
    }),
  ];

  const metaMetrics: UsageMetricView[] = [
    usageMetric({
      id: 'meta_outbound_month',
      label: 'Respuestas de servicio enviadas este mes',
      used: metaOutboundMonth,
      limit: USAGE_LIMITS.metaFreeServiceMessagesPerMonth,
      unit: 'mensajes',
      resetAt: monthReset,
      resetLabel: 'Mensual · día 1 00:00 UTC',
      approximate: true,
      note: 'Cada respuesta del bot o confirmación enviada suma 1. Meta otorga ~1.000 mensajes de servicio gratis por número y mes; desde el 1.001 puede cobrar. El saldo exacto no lo expone la API: usá este contador para decidir cuándo pausar las respuestas por WhatsApp y evitar costos.',
    }),
    usageMetric({
      id: 'meta_inbound_today',
      label: 'Mensajes recibidos hoy',
      used: metaUsage.inbound_messages || 0,
      limit: null,
      unit: 'mensajes',
      resetAt: dayReset,
      resetLabel: 'Diario · 00:00 UTC',
    }),
    usageMetric({
      id: 'meta_inbound_month',
      label: 'Mensajes recibidos este mes',
      used: whatsappStats.messages,
      limit: null,
      unit: 'mensajes',
      resetAt: monthReset,
      resetLabel: 'Mensual · día 1 00:00 UTC',
    }),
    usageMetric({
      id: 'meta_senders_month',
      label: 'Remitentes únicos este mes',
      used: whatsappStats.senders,
      limit: null,
      unit: 'remitentes',
      resetAt: monthReset,
      resetLabel: 'Mensual · día 1 00:00 UTC',
    }),
  ];

  const providers: UsageProviderView[] = [
    {
      id: 'cloudflare',
      name: 'Cloudflare',
      source: cloudflare.available ? 'API GraphQL' : 'Sin datos',
      available: cloudflare.available,
      status: cloudflare.available
        ? worstUsageStatus(cloudflareMetrics)
        : 'unknown',
      notes: cloudflare.available
        ? [
            'Datos del día UTC actual leídos de la API de Cloudflare.',
            'El almacenamiento y la cantidad de bases D1 son totales, no diarios.',
            'El CPU de Workers se evalúa por invocación (10 ms en el plan gratuito), no como cupo diario.',
          ]
        : [cloudflare.reason || 'No se pudo leer el consumo de Cloudflare.'],
      metrics: cloudflareMetrics,
    },
    {
      id: 'groq',
      name: 'Groq',
      source: 'Medición local',
      available: true,
      status: worstUsageStatus(groqMetrics),
      notes: [
        'Cada transcripción o análisis de texto exitoso suma 1 solicitud en esta tabla.',
        'Los tokens de texto son una estimación: Groq no ofrece un contador diario público.',
        'Los límites gratuitos se reinician todos los días a las 00:00 UTC.',
      ],
      metrics: groqMetrics,
    },
    {
      id: 'meta',
      name: 'WhatsApp · Meta',
      source: 'Medición local',
      available: true,
      status: worstUsageStatus(metaMetrics),
      notes: [
        'Los mensajes que el cliente envía al negocio son gratuitos; lo que se mide es lo que respondemos.',
        'Las respuestas del bot y las confirmaciones de operación cuentan como mensajes de servicio enviados.',
        'Meta otorga un cupo gratuito mensual por número (~1.000 mensajes de servicio desde octubre 2026) y no publica el saldo restante por API: el contador es una estimación local.',
        'Usá este contador para decidir cuándo pausar las respuestas por WhatsApp y evitar cargos una vez superado el cupo.',
      ],
      metrics: metaMetrics,
    },
  ];

  const overview: UsageOverview = {
    generatedAt: now.toISOString(),
    day,
    month,
    monthlyCostUsd: 0,
    costNote:
      'Costo estimado del mes: USD 0. Si un proveedor supera su límite gratuito, puede bloquear el servicio o empezar a cobrar.',
    providers,
  };
  return c.json(overview);
});

// --- AUTH ---
app.post('/api/auth/register', enforceSameOrigin, async (c) => {
  try {
    const body = await readJsonBody(c);
    const kioscoName = clampText(body.kioscoName, 80);
    const ownerName = clampText(body.ownerName, 80);
    const email = clampText(body.email, 160);
    const password = typeof body.password === 'string' ? body.password : '';
    const whatsappPhone = clampText(body.whatsappPhone, 40);
    const referralCode = body.referralCode ? clampText(body.referralCode, 32) : undefined;
    // Todo registro arranca en el Plan Base gratuito. Los planes pagos se
    // activan recién al validar la transferencia desde el panel.
    const planTier: PlanTier = 'base';
    const billingCycle: BillingCycle = 'monthly';

    if (!kioscoName || !ownerName || !email || !password) {
      return c.json(
        { error: 'Completá nombre del kiosco, tu nombre, email y contraseña.' },
        400
      );
    }
    if (password.length < 6 || password.length > 128) {
      return c.json(
        { error: 'La contraseña debe tener entre 6 y 128 caracteres.' },
        400
      );
    }

    const { tenant, profile } = await createTenantAndOwner(
      c.env.DB,
      {
        kioscoName,
        ownerName,
        email,
        password,
        whatsappPhone,
        referralCode,
        planTier,
        billingCycle,
      },
      (plainPassword) => hashPasswordWithEnv(c.env, plainPassword)
    );

    const token = await signSessionToken(
      {
        profileId: profile.id,
        tenantId: tenant.id,
        role: profile.role,
      },
      c.env.SESSION_SECRET
    );

    c.header('Cache-Control', 'no-store');
    setSessionCookie(c, token);
    return c.json({ token, profile, tenant }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      return c.json({ error: 'Ya existe una cuenta con ese email.' }, 409);
    }
    return c.json({ error: 'No se pudo crear la cuenta.' }, 500);
  }
});

app.post('/api/auth/login', enforceSameOrigin, async (c) => {
  c.header('Cache-Control', 'no-store');
  const body = await readJsonBody(c);
  const email = clampText(body.email, 160);
  const password = typeof body.password === 'string' ? body.password : '';

  const rules = buildAuthLoginRateRules(email, getRequestClientIp(c));
  const limitStatus = await checkLoginRateLimit(c.env.DB, rules);
  if (limitStatus.blocked) {
    c.header('Retry-After', String(limitStatus.retryAfterSeconds));
    return c.json(
      {
        error: formatLockoutMessage(limitStatus.retryAfterSeconds),
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      429
    );
  }

  if (!email || !password) {
    return c.json({ error: 'Ingresá email y contraseña.' }, 400);
  }

  const stored =
    password.length <= 128 ? await findProfileByEmail(c.env.DB, email) : null;
  const passwordMatches =
    Boolean(stored) &&
    password.length <= 128 &&
    (await verifyPasswordWithEnv(c.env, password, stored!.passwordHash));

  if (!stored || !passwordMatches) {
    const attempt = await recordFailedLoginAttempt(c.env.DB, rules);
    if (attempt.locked) {
      c.header('Retry-After', String(attempt.retryAfterSeconds));
      return c.json(
        {
          error: formatLockoutMessage(attempt.retryAfterSeconds),
          retryAfterSeconds: attempt.retryAfterSeconds,
        },
        429
      );
    }
    return c.json({ error: 'Email o contraseña incorrectos.' }, 401);
  }

  if (!stored.active) {
    return c.json(
      { error: 'Tu usuario fue desactivado por el dueño del kiosco.' },
      403
    );
  }

  const tenant = await getTenantById(c.env.DB, stored.tenantId);
  if (!tenant) {
    return c.json({ error: 'Kiosco no encontrado.' }, 404);
  }

  await clearLoginRateLimit(c.env.DB, rules);

  const token = await signSessionToken(
    {
      profileId: stored.id,
      tenantId: tenant.id,
      role: stored.role,
    },
    c.env.SESSION_SECRET
  );

  setSessionCookie(c, token);
  return c.json({
    token,
    profile: sanitizeProfile(stored),
    tenant,
  });
});

app.post('/api/auth/logout', enforceSameOrigin, (c) => {
  c.header('Cache-Control', 'no-store');
  clearSessionCookie(c);
  return c.json({ ok: true });
});

app.post('/api/auth/demo', enforceSameOrigin, async (c) => {
  c.header('Cache-Control', 'no-store');
  await ensureDemoDatesFresh(c.env.DB);
  const body = await readJsonBody(c);
  const requestedRole: UserRole =
    body.role === 'operador' ? 'operador' : 'owner';
  const profileId =
    requestedRole === 'operador' ? DEMO_OPERATOR_ID : DEMO_OWNER_ID;

  const ctx = await getActiveAuthContext(c.env.DB, profileId, DEMO_TENANT_ID);
  if (!ctx) {
    return c.json({ error: 'Demo no disponible.' }, 500);
  }

  const token = await signSessionToken(
    {
      profileId: ctx.profile.id,
      tenantId: ctx.tenant.id,
      role: ctx.profile.role,
    },
    c.env.SESSION_SECRET
  );

  return c.json({
    token,
    profile: sanitizeProfile(ctx.profile),
    tenant: ctx.tenant,
  });
});

app.get('/api/auth/me', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store');
  const auth = c.get('auth');
  let token = c.get('authToken');
  if (auth.exp - Date.now() < 3 * 24 * 60 * 60 * 1000) {
    token = await signSessionToken(
      {
        profileId: auth.profileId,
        tenantId: auth.tenantId,
        role: auth.role,
      },
      c.env.SESSION_SECRET
    );
    if (!c.req.header('authorization')?.startsWith('Bearer ')) {
      setSessionCookie(c, token);
    }
  }
  return c.json({
    token,
    profile: sanitizeProfile(c.get('authProfile')),
    tenant: c.get('authTenant'),
  });
});

// --- LIGHTWEIGHT VERSIONED POLLING SYNC (Cloudflare Workers Free Tier, stateless) ---
app.get('/api/sync', requireAuth, async (c) => {
  const auth = c.get('auth');
  const clientVersion = c.req.query('v')?.trim() || undefined;
  const daysParam = Number(c.req.query('days'));
  const snapshot = await getSyncSnapshot(c.env.DB, auth.tenantId, clientVersion, {
    windowDays: Number.isFinite(daysParam) && daysParam > 0 ? daysParam : undefined,
  });
  if (!snapshot.unchanged && !snapshot.tenant) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }
  return c.json(snapshot);
});

// --- TEAM PROFILES & SUBSCRIPTION ---
app.get('/api/tenants/profiles', requireAuth, async (c) => {
  const profiles = await getProfilesForTenant(c.env.DB, c.get('auth').tenantId);
  return c.json({ profiles });
});

app.get('/api/tenants/export', requireAuth, async (c) => {
  const payload = await getFullTenantExportData(c.env.DB, c.get('auth').tenantId);
  if (!payload.tenant) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }
  return c.json(payload);
});

// --- ARQUEO DE CAJA ---
function cashErrorResponse(c: AppContext, error: unknown) {
  if (error instanceof CashSessionError) {
    const status = error.code === 'CASH_SESSION_OPEN' ? 409 : 409;
    return c.json({ error: error.message, code: error.code }, status);
  }
  return c.json({ error: 'No se pudo completar la operación de caja.' }, 500);
}

function sanitizeBillBreakdown(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 24);
  const clean: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!/^\d{1,6}$/.test(key)) continue;
    const count = Number(value);
    if (!Number.isFinite(count) || count <= 0) continue;
    clean[key] = Math.min(10_000, Math.floor(count));
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

app.get('/api/cash', requireAuth, async (c) => {
  const tenantId = c.get('auth').tenantId;
  const [session, sessions] = await Promise.all([
    getOpenCashSession(c.env.DB, tenantId),
    listCashSessions(c.env.DB, tenantId),
  ]);

  let movements: Awaited<ReturnType<typeof listCashMovementsForSession>> = [];
  let expected: Awaited<ReturnType<typeof computeCashSessionExpected>> | null =
    null;
  if (session) {
    [movements, expected] = await Promise.all([
      listCashMovementsForSession(c.env.DB, tenantId, session.id),
      computeCashSessionExpected(c.env.DB, session),
    ]);
  }

  return c.json({ session, movements, expected, sessions });
});

app.post('/api/cash/open', requireAuth, enforceSameOrigin, async (c) => {
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para abrir la caja.' },
      402
    );
  }
  const body = await readJsonBody(c);
  const openingCash = Number(body.openingCash);
  if (!Number.isFinite(openingCash) || openingCash < 0 || openingCash > 100_000_000) {
    return c.json({ error: 'Indicá un fondo de caja válido.' }, 400);
  }
  const profile = c.get('authProfile');
  try {
    const session = await openCashSession(c.env.DB, {
      tenantId: currentTenant.id,
      profileId: profile.id,
      profileName: profile.fullName.replace(/\s*\(.*\)$/, ''),
      openingCash,
    });
    return c.json({ session }, 201);
  } catch (error) {
    return cashErrorResponse(c, error);
  }
});

app.post('/api/cash/movements', requireAuth, enforceSameOrigin, async (c) => {
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para registrar movimientos.' },
      402
    );
  }
  const body = await readJsonBody(c);
  const type = body.type === 'deposit' ? 'deposit' : body.type === 'withdrawal' ? 'withdrawal' : '';
  if (!type) {
    return c.json({ error: 'Tipo de movimiento inválido.' }, 400);
  }
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    return c.json({ error: 'Indicá un monto válido.' }, 400);
  }
  const note = clampText(body.note, 300) || undefined;
  const profile = c.get('authProfile');
  try {
    const movement = await addCashMovement(c.env.DB, {
      tenantId: currentTenant.id,
      profileId: profile.id,
      profileName: profile.fullName.replace(/\s*\(.*\)$/, ''),
      type,
      amount,
      note,
    });
    const session = await getOpenCashSession(c.env.DB, currentTenant.id);
    const expected = session
      ? await computeCashSessionExpected(c.env.DB, session)
      : null;
    return c.json({ movement, expected }, 201);
  } catch (error) {
    return cashErrorResponse(c, error);
  }
});

app.post('/api/cash/close', requireAuth, enforceSameOrigin, async (c) => {
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para cerrar la caja.' },
      402
    );
  }
  const body = await readJsonBody(c);
  const sessionId = clampText(body.sessionId, 80);
  const countedCash = Number(body.countedCash);
  if (!sessionId) {
    return c.json({ error: 'Falta el turno a cerrar.' }, 400);
  }
  if (!Number.isFinite(countedCash) || countedCash < 0 || countedCash > 100_000_000) {
    return c.json({ error: 'Indicá un monto contado válido.' }, 400);
  }
  const profile = c.get('authProfile');
  try {
    const { session, summary } = await closeCashSession(c.env.DB, {
      tenantId: currentTenant.id,
      profileId: profile.id,
      profileName: profile.fullName.replace(/\s*\(.*\)$/, ''),
      sessionId,
      countedCash,
      billBreakdown: sanitizeBillBreakdown(body.billBreakdown),
      note: clampText(body.note, 500) || undefined,
    });
    return c.json({ session, expected: summary });
  } catch (error) {
    return cashErrorResponse(c, error);
  }
});

app.post('/api/tenants/subscription', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño del comercio puede renovar la suscripción.' },
      403
    );
  }
  const body = await readJsonBody(c);
  if (body.status === 'paused') {
    return c.json(
      {
        error:
          'El servicio no se puede pausar manualmente. Cuando finaliza el período abonado, pasa automáticamente a modo solo lectura.',
      },
      403
    );
  }

  // Reactivar un plan pago sin validar el pago permitiría usar los módulos
  // pagos gratis. Solo el Plan Base puede reactivarse solo.
  const tenant = c.get('authTenant');
  if (normalizePlanTier(tenant.planTier) !== 'base') {
    return c.json(
      {
        error:
          'Para reactivar un plan pago, transferí el monto y avisá el pago. Se habilita cuando validamos la transferencia.',
        code: 'PAYMENT_REQUIRED',
        requiredAction: 'notify_transfer',
      },
      402
    );
  }

  const nextStatus: SubscriptionStatus = 'active';
  const updated = await updateTenantSubscription(c.env.DB, auth.tenantId, nextStatus);
  if (!updated) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }
  return c.json({ tenant: updated });
});

function buildBankTransferConfig(env: WorkerEnv): BankTransferConfig {
  const alias = env.BILLING_BANK_ALIAS?.trim() || '';
  const cbu = env.BILLING_BANK_CBU?.trim() || '';
  const holderName = env.BILLING_BANK_HOLDER?.trim() || '';
  const bankName = env.BILLING_BANK_NAME?.trim() || '';
  const cuit = env.BILLING_BANK_CUIT?.trim() || '';
  const rawWa = env.SUPPORT_WHATSAPP_PHONE?.trim() || '';
  const digits = rawWa.replace(/\D/g, '');
  const isPlaceholderWa = !digits || /^549110{8}$/.test(digits);
  const supportEmail = env.SUPPORT_EMAIL?.trim() || 'emirderespaldo@gmail.com';
  return {
    configured: Boolean(alias || cbu),
    alias,
    cbu,
    holderName,
    bankName,
    cuit,
    whatsappDigits: isPlaceholderWa ? '' : digits,
    supportEmail,
    acceptsCards: false,
  };
}

// --- PLANS & TIERS ---
app.get('/api/plans', (c) => {
  return c.json({
    plans: PLAN_CATALOG,
    billingCycles: BILLING_CYCLES,
    bankTransfer: buildBankTransferConfig(c.env),
  });
});

app.get('/api/billing/config', (c) => {
  return c.json({
    billingCycles: BILLING_CYCLES,
    bankTransfer: buildBankTransferConfig(c.env),
  });
});

app.post('/api/tenants/plan', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño del comercio puede cambiar el plan.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const rawTier = typeof body.planTier === 'string' ? body.planTier : '';
  if (rawTier !== 'base' && rawTier !== 'asistente' && rawTier !== 'stock') {
    return c.json({ error: 'Plan seleccionado inválido.' }, 400);
  }

  // Los planes pagos solo se activan después de validar la transferencia.
  // El dueño puede volver al Plan Base (baja) cuando quiera, pero no puede
  // auto-activarse un plan superior sin pago.
  if (rawTier !== 'base') {
    return c.json(
      {
        error:
          'Para activar un plan pago, transferí el monto y avisá el pago. Se habilita cuando validamos la transferencia.',
        code: 'PAYMENT_REQUIRED',
        requiredAction: 'notify_transfer',
      },
      402
    );
  }

  const updated = await updateTenantPlanTier(
    c.env.DB,
    auth.tenantId,
    'base',
    'monthly'
  );
  if (!updated) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }
  return c.json({ tenant: updated });
});

app.post('/api/billing/notify-transfer', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño del comercio puede informar un pago por transferencia.' },
      403
    );
  }
  const profile = c.get('authProfile');
  const tenant = c.get('authTenant');
  const body = await readJsonBody(c);
  const planTier = normalizePlanTier(
    typeof body.planTier === 'string' ? body.planTier : tenant.planTier
  );
  const billingCycle = normalizeBillingCycle(
    typeof body.billingCycle === 'string' ? body.billingCycle : tenant.billingCycle
  );
  const reference = clampText(body.reference, 200);

  const plan = getPlanDefinition(planTier);
  const cycleOpt = getBillingCycleOption(billingCycle);
  const pricing = calculatePlanPricing(plan.priceArs, billingCycle);
  const totalFormatted = formatPlanPriceArs(pricing.totalArs);
  const supportEmail =
    c.env.SUPPORT_EMAIL?.trim() || 'emirderespaldo@gmail.com';

  const summaryLines = [
    `Plan elegido: ${plan.name}`,
    `Período: ${cycleOpt.label}${pricing.discountPercent > 0 ? ` (${pricing.discountPercent}% OFF)` : ''}`,
    `Total a transferir: ${totalFormatted}`,
    reference ? `Referencia / comprobante: ${reference}` : 'Referencia / comprobante: sin aclarar',
  ].join('\n');

  const ticket = await createSupportTicket(c.env.DB, {
    tenantId: tenant.id,
    tenantName: tenant.name,
    senderName: profile.fullName,
    senderEmail: profile.email,
    subject: `Aviso de transferencia · ${tenant.name} · ${plan.name} (${cycleOpt.shortLabel})`,
    message: summaryLines,
  });

  await createNotification(c.env.DB, {
    tenantId: tenant.id,
    title: 'Aviso de transferencia enviado',
    body: `${plan.name} · ${cycleOpt.shortLabel} por ${totalFormatted}. Validamos el comprobante a la brevedad.`,
    category: 'alert',
    targetTab: 'plans',
    amountLabel: totalFormatted,
  });

  let emailDelivered = false;
  const resendKey = c.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'TuKiosco Cobros <onboarding@resend.dev>',
          to: [supportEmail],
          reply_to: profile.email.includes('@') ? profile.email : undefined,
          subject: `[Transferencia] ${tenant.name} · ${plan.name} (${cycleOpt.shortLabel}) · ${totalFormatted}`,
          text: [
            `Comercio: ${tenant.name}`,
            `Titular cuenta: ${profile.fullName} (${profile.email})`,
            `WhatsApp: ${tenant.whatsappPhone}`,
            '',
            summaryLines,
          ].join('\n'),
        }),
      });
      emailDelivered = resendRes.ok;
    } catch {
      emailDelivered = false;
    }
  }

  return c.json(
    {
      ok: true,
      ticket,
      pricing,
      emailDelivered,
    },
    201
  );
});

// Activación de planes por parte del operador, después de validar el pago por
// transferencia. Reutiliza la sesión privada del panel /consumos (sin exponer
// una ruta pública de cambio de plan).
app.post('/api/admin/tenants/plan', requireUsageAuth, enforceSameOrigin, async (c) => {
  const body = await readJsonBody(c);
  const rawTier = typeof body.planTier === 'string' ? body.planTier : '';
  if (rawTier !== 'base' && rawTier !== 'asistente' && rawTier !== 'stock') {
    return c.json({ error: 'Plan seleccionado inválido.' }, 400);
  }
  const rawCycle =
    typeof body.billingCycle === 'string' ? body.billingCycle : undefined;
  if (
    rawCycle !== undefined &&
    rawCycle !== 'monthly' &&
    rawCycle !== 'semiannual' &&
    rawCycle !== 'annual'
  ) {
    return c.json({ error: 'Período de contratación inválido.' }, 400);
  }

  const tenantIdInput = clampText(body.tenantId, 120);
  const emailInput = clampText(body.tenantEmail, 160);
  let tenantId = tenantIdInput;
  if (!tenantId && emailInput) {
    const profile = await findProfileByEmail(c.env.DB, emailInput);
    tenantId = profile?.tenantId || '';
  }
  if (!tenantId) {
    return c.json(
      { error: 'Indicá el email del dueño o el ID del comercio a activar.' },
      400
    );
  }

  const updated = await updateTenantPlanTier(
    c.env.DB,
    tenantId,
    rawTier as PlanTier,
    rawCycle as BillingCycle | undefined
  );
  if (!updated) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }

  if (updated.subscriptionStatus === 'paused') {
    await updateTenantSubscription(c.env.DB, tenantId, 'active');
  }

  await createNotification(c.env.DB, {
    tenantId,
    title: 'Plan activado',
    body: `Tu ${getPlanDefinition(rawTier).name} ya está activo. Gracias por transferir.`,
    category: 'alert',
    targetTab: 'plans',
  });

  const refreshed = await getTenantById(c.env.DB, tenantId);
  return c.json({ ok: true, tenant: refreshed || updated });
});

function planUpgradeErrorResponse(
  c: AppContext,
  requiredTier: PlanTier,
  message: string
) {
  return c.json(
    {
      error: message,
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredTier,
    },
    403
  );
}

const VALID_STOCK_UNITS = new Set<StockUnit>(['unidad', 'kg', 'g', 'litro']);

// --- STOCK MODULE (PLAN STOCK TOTAL) ---
app.get('/api/stock', requireAuth, async (c) => {
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'El control de stock conectado está disponible en el Plan Stock Total ($ 70.000/mes).'
    );
  }
  const data = await listStockForTenant(c.env.DB, tenant.id);
  return c.json(data);
});

app.post('/api/stock', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'Activá el Plan Stock Total ($ 70.000/mes) para gestionar el inventario.'
    );
  }
  if (isTenantSubscriptionPaused(tenant)) {
    return c.json(
      { error: 'Tu servicio está vencido. Renová para modificar el stock.' },
      402
    );
  }

  const body = await readJsonBody(c);
  const name = clampText(body.name, 120);
  if (!name) {
    return c.json({ error: 'Ingresá el nombre del producto.' }, 400);
  }

  const category = VALID_CATEGORIES.has(body.category as ProductCategory)
    ? (body.category as ProductCategory)
    : 'Varios';
  const unit: StockUnit = VALID_STOCK_UNITS.has(body.unit as StockUnit)
    ? (body.unit as StockUnit)
    : 'unidad';
  const quantity =
    typeof body.quantity === 'number' && Number.isFinite(body.quantity)
      ? Math.max(0, body.quantity)
      : 0;
  const minQuantity =
    typeof body.minQuantity === 'number' && Number.isFinite(body.minQuantity)
      ? Math.max(0, body.minQuantity)
      : 5;
  const salePrice =
    typeof body.salePrice === 'number' && Number.isFinite(body.salePrice) && body.salePrice >= 0
      ? body.salePrice
      : undefined;
  const costPrice =
    typeof body.costPrice === 'number' && Number.isFinite(body.costPrice) && body.costPrice >= 0
      ? body.costPrice
      : undefined;
  const aliases = Array.isArray(body.aliases)
    ? body.aliases.slice(0, 15).map((a) => clampText(a, 80)).filter(Boolean)
    : [];

  const profile = c.get('authProfile');
  const item = await createStockItem(c.env.DB, {
    tenantId: auth.tenantId,
    name,
    category,
    unit,
    quantity,
    minQuantity,
    salePrice,
    costPrice,
    aliases,
    actorName: profile.fullName.replace(/\s*\(.*\)$/, ''),
  });
  return c.json({ item }, 201);
});

app.post('/api/stock/import', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'Activá el Plan Stock Total ($ 70.000/mes) para importar stock desde un documento.'
    );
  }
  if (isTenantSubscriptionPaused(tenant)) {
    return c.json(
      { error: 'Tu servicio está vencido. Renová para importar inventario.' },
      402
    );
  }

  const body = await readJsonBody(c);
  const rawRows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
  if (rawRows.length === 0) {
    return c.json({ error: 'No hay productos válidos para importar.' }, 400);
  }

  const mode = body.mode === 'skip_existing' ? 'skip_existing' : 'upsert';
  const cleanedRows = rawRows
    .map((r) => {
      const row = (r || {}) as Record<string, unknown>;
      const name = clampText(row.name, 120);
      if (!name) return null;
      const category = VALID_CATEGORIES.has(row.category as ProductCategory)
        ? (row.category as ProductCategory)
        : 'Varios';
      const unit: StockUnit = VALID_STOCK_UNITS.has(row.unit as StockUnit)
        ? (row.unit as StockUnit)
        : 'unidad';
      const quantity =
        typeof row.quantity === 'number' && Number.isFinite(row.quantity)
          ? Math.max(0, row.quantity)
          : 0;
      const minQuantity =
        typeof row.minQuantity === 'number' && Number.isFinite(row.minQuantity)
          ? Math.max(0, row.minQuantity)
          : 5;
      const salePrice =
        typeof row.salePrice === 'number' && Number.isFinite(row.salePrice) && row.salePrice >= 0
          ? row.salePrice
          : undefined;
      const costPrice =
        typeof row.costPrice === 'number' && Number.isFinite(row.costPrice) && row.costPrice >= 0
          ? row.costPrice
          : undefined;
      const aliases = Array.isArray(row.aliases)
        ? row.aliases.slice(0, 15).map((a) => clampText(a, 80)).filter(Boolean)
        : [];
      return {
        name,
        category,
        unit,
        quantity,
        minQuantity,
        ...(salePrice !== undefined ? { salePrice } : {}),
        ...(costPrice !== undefined ? { costPrice } : {}),
        aliases,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (cleanedRows.length === 0) {
    return c.json({ error: 'No encontramos nombres válidos de productos en la lista.' }, 400);
  }

  const profile = c.get('authProfile');
  const result = await bulkImportStockItems(c.env.DB, {
    tenantId: auth.tenantId,
    actorName: profile.fullName.replace(/\s*\(.*\)$/, ''),
    mode,
    rows: cleanedRows,
  });

  const latestStock = await listStockForTenant(c.env.DB, auth.tenantId);
  return c.json(
    {
      ...result,
      items: latestStock.items,
      movements: latestStock.movements,
    },
    201
  );
});

app.patch('/api/stock/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'Activá el Plan Stock Total ($ 70.000/mes) para editar productos de stock.'
    );
  }
  const body = await readJsonBody(c);
  const patch: Parameters<typeof updateStockItem>[3] = {};
  if (typeof body.name === 'string' && body.name.trim()) {
    patch.name = clampText(body.name, 120);
  }
  if (VALID_CATEGORIES.has(body.category as ProductCategory)) {
    patch.category = body.category as ProductCategory;
  }
  if (VALID_STOCK_UNITS.has(body.unit as StockUnit)) {
    patch.unit = body.unit as StockUnit;
  }
  if (typeof body.quantity === 'number' && Number.isFinite(body.quantity)) {
    patch.quantity = Math.max(0, body.quantity);
  }
  if (typeof body.minQuantity === 'number' && Number.isFinite(body.minQuantity)) {
    patch.minQuantity = Math.max(0, body.minQuantity);
  }
  if (body.salePrice === null) {
    patch.salePrice = null;
  } else if (typeof body.salePrice === 'number' && Number.isFinite(body.salePrice) && body.salePrice >= 0) {
    patch.salePrice = body.salePrice;
  }
  if (body.costPrice === null) {
    patch.costPrice = null;
  } else if (typeof body.costPrice === 'number' && Number.isFinite(body.costPrice) && body.costPrice >= 0) {
    patch.costPrice = body.costPrice;
  }
  if (Array.isArray(body.aliases)) {
    patch.aliases = body.aliases.slice(0, 15).map((a) => clampText(a, 80)).filter(Boolean);
  }

  const profile = c.get('authProfile');
  const updated = await updateStockItem(
    c.env.DB,
    c.req.param('id') || '',
    auth.tenantId,
    patch,
    profile.fullName.replace(/\s*\(.*\)$/, '')
  );
  if (!updated) {
    return c.json({ error: 'Producto de stock no encontrado.' }, 404);
  }
  return c.json({ item: updated });
});

app.post('/api/stock/:id/adjust', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'Activá el Plan Stock Total ($ 70.000/mes) para ajustar stock.'
    );
  }
  const body = await readJsonBody(c);
  const delta = Number(body.delta);
  if (!Number.isFinite(delta) || delta === 0) {
    return c.json({ error: 'Indicá una variación válida de stock.' }, 400);
  }
  const note = clampText(body.note, 140);
  const profile = c.get('authProfile');
  const item = await adjustStockItem(
    c.env.DB,
    c.req.param('id') || '',
    auth.tenantId,
    delta,
    note,
    profile.fullName.replace(/\s*\(.*\)$/, '')
  );
  if (!item) {
    return c.json({ error: 'Producto de stock no encontrado.' }, 404);
  }
  return c.json({ item });
});

app.delete('/api/stock/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'stock_sync')) {
    return planUpgradeErrorResponse(
      c,
      'stock',
      'Activá el Plan Stock Total ($ 70.000/mes) para gestionar el inventario.'
    );
  }
  if (auth.role !== 'owner') {
    return c.json({ error: 'Solo el dueño puede eliminar productos del inventario.' }, 403);
  }
  const deleted = await deleteStockItem(c.env.DB, c.req.param('id') || '', auth.tenantId);
  if (!deleted) {
    return c.json({ error: 'Producto de stock no encontrado.' }, 404);
  }
  return c.json({ ok: true });
});

// --- BOT ASISTENTE MODULE (PLAN BOT ASISTENTE & STOCK TOTAL) ---
async function buildTenantAssistantSnapshot(
  db: D1Database,
  tenant: StoredTenant
) {
  const [salesSync, profiles, stockData, cash] = await Promise.all([
    listSalesForSync(db, tenant.id, { windowDays: 120 }),
    getProfilesForTenant(db, tenant.id),
    hasPlanCapability(tenant.planTier, 'stock_sync')
      ? listStockForTenant(db, tenant.id)
      : Promise.resolve({ items: [], movements: [] }),
    getCashAssistantSnapshot(db, tenant.id),
  ]);
  return buildBusinessAssistantContext({
    tenant,
    sales: salesSync.sales,
    profiles,
    stockItems: stockData.items,
    cash,
  });
}

app.get('/api/bot/messages', requireAuth, async (c) => {
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'bot_chat' as PlanCapability)) {
    return planUpgradeErrorResponse(
      c,
      'asistente',
      'El Bot Asistente está disponible desde el Plan Bot Asistente ($ 40.000/mes).'
    );
  }
  const [messages, snapshot] = await Promise.all([
    listBotMessages(c.env.DB, tenant.id),
    buildTenantAssistantSnapshot(c.env.DB, tenant),
  ]);
  return c.json({ messages, snapshot });
});

app.post('/api/bot/chat', requireAuth, enforceSameOrigin, async (c) => {
  const tenant = c.get('authTenant');
  const profile = c.get('authProfile');
  if (!hasPlanCapability(tenant.planTier, 'bot_chat')) {
    return planUpgradeErrorResponse(
      c,
      'asistente',
      'Activá el Plan Bot Asistente ($ 40.000/mes) para conversar con el bot sobre tu negocio.'
    );
  }
  const body = await readJsonBody(c);
  const question = clampText(body.message, 1000);
  if (!question) {
    return c.json({ error: 'Escribí una pregunta para el bot.' }, 400);
  }

  const [history, snapshot] = await Promise.all([
    listBotMessages(c.env.DB, tenant.id, 12),
    buildTenantAssistantSnapshot(c.env.DB, tenant),
  ]);

  const { reply, engine } = await generateBusinessAssistantReply({
    question,
    context: snapshot,
    history,
    apiKey: c.env.GROQ_API_KEY,
  });

  if (engine === 'groq') {
    await Promise.all([
      recordUsage(c.env.DB, 'groq', 'text_requests', 1),
      recordUsage(
        c.env.DB,
        'groq',
        'text_tokens',
        estimateTextTokens(question.length + reply.length)
      ),
    ]);
  }

  const [userMessage, assistantMessage] = await appendBotMessages(c.env.DB, tenant.id, [
    {
      role: 'user',
      channel: 'web',
      content: question,
      createdByName: profile.fullName.replace(/\s*\(.*\)$/, ''),
    },
    {
      role: 'assistant',
      channel: 'web',
      content: reply,
    },
  ]);

  return c.json({
    userMessage,
    assistantMessage,
    engine,
    snapshot,
  });
});

app.delete('/api/bot/messages', requireAuth, enforceSameOrigin, async (c) => {
  const tenant = c.get('authTenant');
  if (!hasPlanCapability(tenant.planTier, 'bot_chat')) {
    return planUpgradeErrorResponse(
      c,
      'asistente',
      'Activá el Plan Bot Asistente ($ 40.000/mes).'
    );
  }
  await clearBotMessages(c.env.DB, tenant.id);
  return c.json({ ok: true });
});

app.post('/api/tenants/profiles', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño del kiosco puede crear perfiles.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const fullName = clampText(body.fullName, 80);
  const email = clampText(body.email, 160);
  const password = typeof body.password === 'string' ? body.password : '';
  const role = body.role;
  const whatsappPhone =
    typeof body.whatsappPhone === 'string' ? clampText(body.whatsappPhone, 40) : undefined;
  const shiftStart =
    typeof body.shiftStart === 'string' ? clampText(body.shiftStart, 16) : undefined;
  const shiftEnd =
    typeof body.shiftEnd === 'string' ? clampText(body.shiftEnd, 16) : undefined;

  if (!fullName || !email || !password) {
    return c.json({ error: 'Completá nombre, email y contraseña.' }, 400);
  }
  if (password.length < 6 || password.length > 128) {
    return c.json({ error: 'La contraseña debe tener entre 6 y 128 caracteres.' }, 400);
  }
  try {
    const created = await createSubProfile(
      c.env.DB,
      {
        tenantId: auth.tenantId,
        fullName,
        email,
        password,
        role: role === 'owner' ? 'owner' : 'operador',
        whatsappPhone,
        shiftStart,
        shiftEnd,
      },
      (plainPassword) => hashPasswordWithEnv(c.env, plainPassword)
    );
    await createNotification(c.env.DB, {
      tenantId: auth.tenantId,
      title: 'Nuevo usuario en el equipo',
      body: `${created.fullName} se sumó como ${created.role === 'owner' ? 'Dueño' : 'Cajero'}`,
      category: 'team',
      targetTab: 'users',
    });
    return c.json({ profile: created }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      return c.json({ error: 'Ese email ya está registrado.' }, 409);
    }
    if (err instanceof Error && err.message === 'PHONE_EXISTS') {
      return c.json(
        { error: 'Ese número de WhatsApp ya está vinculado a otro usuario o comercio.' },
        409
      );
    }
    return c.json({ error: 'Error al crear perfil.' }, 500);
  }
});

app.patch('/api/tenants/profiles/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json({ error: 'Solo el dueño puede editar el equipo.' }, 403);
  }
  const body = await readJsonBody(c);
  try {
    const updated = await updateProfileByOwner(
      c.env.DB,
      auth.profileId,
      auth.role,
      c.req.param('id') || '',
      auth.tenantId,
      {
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        role:
          body.role === 'owner' || body.role === 'operador'
            ? body.role
            : undefined,
        active: typeof body.active === 'boolean' ? body.active : undefined,
        shiftStart: typeof body.shiftStart === 'string' ? body.shiftStart : undefined,
        shiftEnd: typeof body.shiftEnd === 'string' ? body.shiftEnd : undefined,
        whatsappPhone:
          typeof body.whatsappPhone === 'string' ? body.whatsappPhone : undefined,
      }
    );
    if (!updated) {
      return c.json({ error: 'Perfil no encontrado.' }, 404);
    }
    return c.json({ profile: updated });
  } catch (err) {
    if (err instanceof Error && err.message === 'PHONE_EXISTS') {
      return c.json(
        { error: 'Ese número de WhatsApp ya está vinculado a otro usuario o comercio.' },
        409
      );
    }
    if (err instanceof Error && (err.name === 'SELF_GUARD' || err.name === 'LAST_OWNER')) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: 'Error al actualizar el perfil.' }, 500);
  }
});

app.delete('/api/tenants/profiles/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json({ error: 'Solo el dueño puede eliminar usuarios.' }, 403);
  }
  try {
    const deleted = await deleteProfileByOwner(
      c.env.DB,
      auth.profileId,
      auth.role,
      c.req.param('id') || '',
      auth.tenantId
    );
    if (!deleted) {
      return c.json({ error: 'Usuario no encontrado.' }, 404);
    }
    return c.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && (err.name === 'SELF_GUARD' || err.name === 'LAST_OWNER')) {
      return c.json({ error: err.message }, 400);
    }
    return c.json({ error: 'Error al eliminar usuario.' }, 500);
  }
});

// --- NOTIFICATIONS ---
app.get('/api/notifications', requireAuth, async (c) => {
  const notifications = await listNotificationsForTenant(
    c.env.DB,
    c.get('auth').tenantId
  );
  return c.json({ notifications });
});

app.patch('/api/notifications/:id/read', requireAuth, enforceSameOrigin, async (c) => {
  const updated = await markNotificationRead(
    c.env.DB,
    c.req.param('id') || '',
    c.get('auth').tenantId
  );
  if (!updated) {
    return c.json({ error: 'Notificación no encontrada.' }, 404);
  }
  return c.json({ notification: updated });
});

app.post('/api/notifications/read-all', requireAuth, enforceSameOrigin, async (c) => {
  const updatedCount = await markAllNotificationsRead(
    c.env.DB,
    c.get('auth').tenantId
  );
  return c.json({ ok: true, updatedCount });
});

// --- SALES CRUD & VOICE/TEXT INGESTION ---
app.get('/api/sales', requireAuth, async (c) => {
  const tenantId = c.get('auth').tenantId;
  const all = c.req.query('all') === '1';
  const from = c.req.query('from')?.trim() || undefined;
  const to = c.req.query('to')?.trim() || undefined;

  // Explicit full export/browse: never used by the polling loop.
  if (all) {
    const items = await listSalesForTenant(c.env.DB, tenantId);
    return c.json({ items, hasMore: false, nextOffset: null });
  }

  // Explicit date range or paging: used by exports and "load history".
  if (from || to) {
    const page = await listSalesPage(c.env.DB, tenantId, {
      from,
      to,
      limit: Number(c.req.query('limit')),
      offset: Number(c.req.query('offset')),
    });
    return c.json(page);
  }

  // Default: recent window + still-open fiado/envases, matching /api/sync.
  const daysParam = Number(c.req.query('days'));
  const snapshot = await listSalesForSync(c.env.DB, tenantId, {
    windowDays: Number.isFinite(daysParam) && daysParam > 0 ? daysParam : undefined,
  });
  return c.json({
    items: snapshot.sales,
    windowStart: snapshot.windowStart,
    hasMore: snapshot.truncated,
    nextOffset: null,
  });
});

// --- VOICE TRANSCRIPTION PROXY (GROQ ONLY, NO LOCAL FALLBACK, NO UNCONFIRMED SAVE) ---
app.post('/api/transcribe', requireAuth, enforceSameOrigin, async (c) => {
  try {
    const auth = c.get('auth');
    const tenantId = auth.tenantId;
    const currentTenant = c.get('authTenant');
    if (isTenantSubscriptionPaused(currentTenant)) {
      return c.json(
        {
          error:
            'Tu servicio está pausado. Descargá toda tu info en Excel o renová para seguir dictando.',
          code: 'SUBSCRIPTION_PAUSED',
        },
        402
      );
    }

    const body = await readJsonBody(c);
    const { audioBase64, mimeType, rollingTail, audioSeconds, extractOperations } = body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return c.json(
        { error: 'Falta el bloque de audio para transcribir.', code: 'EMPTY_AUDIO' },
        400
      );
    }

    const cleanBase64 = audioBase64.includes(',')
      ? audioBase64.split(',')[1]
      : audioBase64;
    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > 4.5 * 1024 * 1024) {
      return c.json(
        {
          error:
            'El bloque supera 4,5 MB. Se divide en partes más chicas automáticamente.',
          code: 'PAYLOAD_TOO_LARGE',
        },
        413
      );
    }

    const [voiceConfig, usageBefore, topProducts] = await Promise.all([
      getKioscoVoiceConfig(c.env.DB, tenantId),
      getVoiceUsageSummary(c.env.DB, tenantId),
      getTopProductNamesForTenant(c.env.DB, tenantId, 40),
    ]);

    const dailyPct =
      voiceConfig.dailyBudgetUsd > 0
        ? (usageBefore.estimatedCostTodayUsd / voiceConfig.dailyBudgetUsd) * 100
        : 0;
    const monthlyPct =
      voiceConfig.monthlyBudgetUsd > 0
        ? (usageBefore.estimatedCostMonthUsd / voiceConfig.monthlyBudgetUsd) * 100
        : 0;

    if (dailyPct >= 100 || monthlyPct >= 100) {
      return c.json(
        {
          error:
            'Alcanzaste el 100% del presupuesto de voz configurado. El audio quedó guardado en la cola local y podés anotar por texto o ampliar el límite en Configuración.',
          code: 'GROQ_BUDGET_EXCEEDED',
          quotaStatus: { dailyPct, monthlyPct, blocked: true },
        },
        429
      );
    }

    const prompt = buildWhisperPrompt(
      topProducts,
      typeof rollingTail === 'string' ? rollingTail : ''
    );

    const groqRes = await transcribeAudioChunkWithGroq(
      audioBase64,
      typeof mimeType === 'string' ? mimeType : 'audio/wav',
      {
        apiKey: c.env.GROQ_API_KEY,
        prompt,
        audioSeconds: typeof audioSeconds === 'number' ? audioSeconds : undefined,
      }
    );

    await Promise.all([
      recordUsage(c.env.DB, 'groq', 'whisper_requests', 1),
      recordUsage(c.env.DB, 'groq', 'whisper_audio_seconds', groqRes.audioSeconds),
    ]);

    const noHallucinations = filterWhisperHallucinations(groqRes.text);
    const withGlossary = applyDomainGlossary(noHallucinations, voiceConfig.glossary);
    const { normalizedText } = normalizeArgentineNumbersAndUnits(withGlossary);

    const usageAfter = await recordVoiceTelemetry(c.env.DB, tenantId, {
      model: groqRes.model,
      audioSeconds: groqRes.audioSeconds,
      latencyMs: groqRes.latencyMs,
      estimatedCostUsd: groqRes.estimatedCostUsd,
      rawTranscript: groqRes.text,
      rateLimitRemainingRequests: groqRes.rateLimitRemainingRequests,
      rateLimitRemainingAudioSec: groqRes.rateLimitRemainingAudioSec,
      rateLimitResetAt: groqRes.rateLimitResetAt,
      opConfirmed: false,
    });

    const promptEchoFiltered = isShortClipPromptEcho(
      normalizedText,
      groqRes.audioSeconds
    );
    let operations: Awaited<ReturnType<typeof extractStructuredOperations>>['operations'] = [];
    let cleanedText = promptEchoFiltered ? '' : normalizedText;
    let engine: 'groq_llama' | 'deterministic_parser' = 'deterministic_parser';

    if (extractOperations !== false && cleanedText) {
      const extracted = await extractStructuredOperations(
        cleanedText,
        voiceConfig,
        c.env.GROQ_API_KEY
      );
      operations = extracted.operations;
      cleanedText = extracted.cleanedText;
      engine = extracted.engine;
    }

    if (engine === 'groq_llama') {
      await Promise.all([
        recordUsage(c.env.DB, 'groq', 'text_requests', 1),
        recordUsage(
          c.env.DB,
          'groq',
          'text_tokens',
          estimateTextTokens(cleanedText.length)
        ),
      ]);
    }

    const nextDailyPct =
      voiceConfig.dailyBudgetUsd > 0
        ? Math.round((usageAfter.estimatedCostTodayUsd / voiceConfig.dailyBudgetUsd) * 100)
        : 0;
    const nextMonthlyPct =
      voiceConfig.monthlyBudgetUsd > 0
        ? Math.round((usageAfter.estimatedCostMonthUsd / voiceConfig.monthlyBudgetUsd) * 100)
        : 0;

    return c.json({
      rawText: groqRes.text,
      cleanedText,
      promptEchoFiltered,
      operations,
      engine,
      model: groqRes.model,
      audioSeconds: groqRes.audioSeconds,
      latencyMs: groqRes.latencyMs,
      estimatedCostUsd: groqRes.estimatedCostUsd,
      usage: usageAfter,
      quotaStatus: {
        dailyPct: nextDailyPct,
        monthlyPct: nextMonthlyPct,
        warning70: Math.max(nextDailyPct, nextMonthlyPct) >= 70,
        warning90: Math.max(nextDailyPct, nextMonthlyPct) >= 90,
        blocked: false,
      },
    });
  } catch (err) {
    if (err instanceof GroqApiError) {
      return c.json(
        {
          error: err.message,
          code: err.code,
          resetAt: err.resetAt,
          retryAfterSec: err.retryAfterSec,
        },
        err.status as 400 | 401 | 403 | 413 | 429 | 500 | 502 | 503 | 504
      );
    }
    return c.json(
      {
        error:
          'Error al transcribir con Groq. El audio quedó guardado en la cola local.',
        code: 'GROQ_TRANSCRIBE_ERROR',
      },
      503
    );
  }
});

app.post('/api/sales/parse-text', requireAuth, enforceSameOrigin, async (c) => {
  try {
    const tenantId = c.get('auth').tenantId;
    const currentTenant = c.get('authTenant');
    if (isTenantSubscriptionPaused(currentTenant)) {
      return c.json(
        {
          error:
            'Tu servicio está pausado. Descargá toda tu info en Excel o renová para seguir operando.',
        },
        402
      );
    }

    const body = await readJsonBody(c);
    const cleanText = clampText(body.text, 4000);
    if (!cleanText) {
      return c.json({ error: 'Escribí o dictá al menos una operación.' }, 400);
    }

    const voiceConfig = await getKioscoVoiceConfig(c.env.DB, tenantId);
    const result = await extractStructuredOperations(
      cleanText,
      voiceConfig,
      c.env.GROQ_API_KEY
    );
    if (result.engine === 'groq_llama') {
      await Promise.all([
        recordUsage(c.env.DB, 'groq', 'text_requests', 1),
        recordUsage(
          c.env.DB,
          'groq',
          'text_tokens',
          estimateTextTokens(result.cleanedText.length)
        ),
      ]);
    }
    return c.json({
      cleanedText: result.cleanedText,
      operations: result.operations,
      engine: result.engine,
    });
  } catch {
    return c.json({ error: 'No pudimos analizar el texto.' }, 500);
  }
});

app.post('/api/sales/confirm', requireAuth, enforceSameOrigin, async (c) => {
  try {
    const auth = c.get('auth');
    const tenantId = auth.tenantId;
    const currentTenant = c.get('authTenant');
    const profile = c.get('authProfile');
    if (isTenantSubscriptionPaused(currentTenant)) {
      return c.json(
        {
          error:
            'Tu servicio está pausado. Descargá toda tu info en Excel o renová para volver a cargar operaciones.',
        },
        402
      );
    }

    const body = await readJsonBody(c);
    const {
      drafts,
      source,
      rawTranscript,
      idempotencyKey,
      voiceMeta,
      correctedByUser,
    } = body;

    if (!Array.isArray(drafts) || drafts.length === 0) {
      return c.json({ error: 'No hay operaciones confirmadas para guardar.' }, 400);
    }
    if (drafts.length > 50) {
      return c.json({ error: 'Máximo 50 operaciones por confirmación.' }, 400);
    }

    const sanitizedDrafts: ParsedSaleDraft[] = drafts
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
      .map((d) => {
        const rawQty = Number(d.quantity);
        const safeQty = Number.isFinite(rawQty)
          ? Math.min(10_000, Math.max(0.001, Math.round(rawQty * 1000) / 1000))
          : 1;
        const rawPrice = Number(d.unitPrice);
        const safePrice = Number.isFinite(rawPrice) ? Math.min(100_000_000, Math.max(0, rawPrice)) : 0;
        const category = VALID_CATEGORIES.has(d.category as ProductCategory)
          ? (d.category as ProductCategory)
          : 'Varios';
        const paymentMethod = VALID_PAYMENTS.has(d.paymentMethod as PaymentMethod)
          ? (d.paymentMethod as PaymentMethod)
          : 'Efectivo';
        const entryType = VALID_ENTRY_TYPES.has(d.entryType as SaleEntryType)
          ? (d.entryType as SaleEntryType)
          : 'sale';

        return {
          productName: clampText(d.productName || 'Operación', 180) || 'Operación',
          category,
          quantity: safeQty,
          unitPrice: safePrice,
          paymentMethod,
          ...(d.paymentMethodInferred === true ? { paymentMethodInferred: true } : {}),
          entryType,
          ...(typeof d.operationType === 'string' && d.operationType.length <= 40
            ? { operationType: d.operationType as ParsedSaleDraft['operationType'] }
            : {}),
          ...(d.customerName ? { customerName: clampText(d.customerName, 120) } : {}),
          ...(d.customerKey ? { customerKey: clampText(d.customerKey, 120) } : {}),
          ...(d.supplierName ? { supplierName: clampText(d.supplierName, 120) } : {}),
          ...(d.comprobante ? { comprobante: clampText(d.comprobante, 80) } : {}),
          ...(d.envaseTipo ? { envaseTipo: clampText(d.envaseTipo, 80) } : {}),
          ...(d.rawTranscript ? { rawTranscript: clampText(d.rawTranscript, 2000) } : {}),
        };
      });

    if (sanitizedDrafts.length === 0) {
      return c.json({ error: 'No hay operaciones válidas para guardar.' }, 400);
    }

    const validSource: SaleSource =
      source === 'manual' || source === 'web_audio' ? source : 'web_texto';

    const metaObj =
      voiceMeta && typeof voiceMeta === 'object'
        ? (voiceMeta as Record<string, unknown>)
        : undefined;

    const { items: created, stockUpdates } = await insertSalesItems(c.env.DB, {
      tenantId,
      profileId: profile.id,
      profileName: profile.fullName.replace(/\s*\(.*\)$/, ''),
      drafts: sanitizedDrafts,
      source: validSource,
      rawTranscript: rawTranscript ? clampText(rawTranscript, 4000) : undefined,
      idempotencyKey: idempotencyKey ? clampText(idempotencyKey, 160) : undefined,
      voiceMeta: metaObj
        ? {
            model: typeof metaObj.model === 'string' ? clampText(metaObj.model, 80) : undefined,
            audioSeconds:
              typeof metaObj.audioSeconds === 'number' && Number.isFinite(metaObj.audioSeconds)
                ? Math.max(0, metaObj.audioSeconds)
                : undefined,
            latencyMs:
              typeof metaObj.latencyMs === 'number' && Number.isFinite(metaObj.latencyMs)
                ? Math.max(0, metaObj.latencyMs)
                : undefined,
            estimatedCostUsd:
              typeof metaObj.estimatedCostUsd === 'number' && Number.isFinite(metaObj.estimatedCostUsd)
                ? Math.max(0, metaObj.estimatedCostUsd)
                : undefined,
          }
        : undefined,
    });

    if (validSource === 'web_audio' || correctedByUser) {
      await recordVoiceTelemetry(c.env.DB, tenantId, {
        model: (metaObj?.model as string) || 'whisper-large-v3-turbo',
        audioSeconds: 0,
        latencyMs: 0,
        estimatedCostUsd: 0,
        opConfirmed: true,
        correctedByUser: Boolean(correctedByUser),
      });
    }

    return c.json({ items: created, stockUpdates }, 201);
  } catch {
    return c.json({ error: 'No se pudo guardar la operación confirmada.' }, 500);
  }
});

app.delete('/api/sales/:id/undo', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const undone = await undoConfirmedSaleWithinWindow(
    c.env.DB,
    c.req.param('id') || '',
    auth.tenantId,
    auth.profileId,
    auth.role
  );
  if (!undone) {
    return c.json(
      { error: 'No se pudo deshacer el registro (venció el plazo o no existe).' },
      404
    );
  }
  return c.json({ ok: true });
});

// --- VOICE SETTINGS, GLOSSARY, ENVASES & QUOTA ---
app.get('/api/tenant/voice-settings', requireAuth, async (c) => {
  const tenantId = c.get('auth').tenantId;
  const [config, usage] = await Promise.all([
    getKioscoVoiceConfig(c.env.DB, tenantId),
    getVoiceUsageSummary(c.env.DB, tenantId),
  ]);
  return c.json({
    config,
    usage,
    groqConfigured: isGroqConfigured(c.env.GROQ_API_KEY),
  });
});

app.patch('/api/tenant/voice-settings', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño puede modificar la configuración de voz.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const patch: Record<string, unknown> = {};
  if (body.currency === 'ARS' || body.currency === 'USD' || body.currency === 'UYU') {
    patch.currency = body.currency;
  }
  if (typeof body.audioRetentionDays === 'number' && Number.isFinite(body.audioRetentionDays)) {
    patch.audioRetentionDays = body.audioRetentionDays;
  }
  if (typeof body.dailyBudgetUsd === 'number' && Number.isFinite(body.dailyBudgetUsd)) {
    patch.dailyBudgetUsd = Math.min(500, Math.max(0.05, body.dailyBudgetUsd));
  }
  if (typeof body.monthlyBudgetUsd === 'number' && Number.isFinite(body.monthlyBudgetUsd)) {
    patch.monthlyBudgetUsd = Math.min(5000, Math.max(0.1, body.monthlyBudgetUsd));
  }
  if (
    body.defaultPaymentMethod === 'Efectivo' ||
    body.defaultPaymentMethod === 'Mercado Pago' ||
    body.defaultPaymentMethod === 'Transferencia' ||
    body.defaultPaymentMethod === 'Tarjeta'
  ) {
    patch.defaultPaymentMethod = body.defaultPaymentMethod;
  }
  if (body.envaseRatios && typeof body.envaseRatios === 'object') {
    const rawRatios = body.envaseRatios as Record<string, unknown>;
    const cleanRatios: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawRatios).slice(0, 20)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000) {
        cleanRatios[clampText(k, 40)] = v;
      }
    }
    patch.envaseRatios = cleanRatios;
  }
  if (Array.isArray(body.glossary)) {
    patch.glossary = body.glossary.slice(0, 200).map((g: unknown) => {
      const entry = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
      return {
        id: typeof entry.id === 'string' ? clampText(entry.id, 32) : undefined,
        heard: clampText(entry.heard, 80),
        normalized: clampText(entry.normalized, 80),
      };
    });
  }

  const config = await updateKioscoVoiceConfig(c.env.DB, auth.tenantId, patch);
  const usage = await getVoiceUsageSummary(c.env.DB, auth.tenantId);
  return c.json({ config, usage });
});

// --- FIADOS CUSTOMER RENAME / MERGE & PRIVACY EXPORT/DELETE ---
app.post('/api/fiados/rename', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño puede unificar o renombrar clientes.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const oldCustomerKey = clampText(body.oldCustomerKey, 120);
  const targetDisplayName = clampText(body.targetDisplayName, 120);
  if (!oldCustomerKey || !targetDisplayName) {
    return c.json({ error: 'Indicá el cliente original y el nombre final.' }, 400);
  }
  const updatedCount = await renameOrMergeFiadoCustomer(
    c.env.DB,
    auth.tenantId,
    oldCustomerKey,
    targetDisplayName
  );
  const items = await listSalesForTenant(c.env.DB, auth.tenantId);
  return c.json({ updatedCount, items });
});

app.post('/api/fiados/customer-privacy', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño puede exportar o borrar datos de clientes.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const customerKey = clampText(body.customerKey, 120);
  if (!customerKey) {
    return c.json({ error: 'Indicá el cliente.' }, 400);
  }
  const result = await exportOrDeleteCustomerData(
    c.env.DB,
    auth.tenantId,
    customerKey,
    Boolean(body.deleteAfterExport)
  );
  const items = await listSalesForTenant(c.env.DB, auth.tenantId);
  return c.json({ ...result, items });
});

app.patch('/api/sales/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para editar ventas.' },
      402
    );
  }

  const saleId = c.req.param('id') || '';
  const existing = await getSaleById(c.env.DB, saleId, auth.tenantId);
  if (!existing) {
    return c.json({ error: 'Venta no encontrada.' }, 404);
  }

  const permission = canEditSaleItem(auth.role, existing.createdAt, Date.now());
  if (!permission.allowed) {
    return c.json(
      {
        error:
          'Permiso denegado: los perfiles de operador solo pueden editar ítems creados en la última hora.',
      },
      403
    );
  }

  const editorProfile = c.get('authProfile');
  const body = await readJsonBody(c);
  const safePatch: Partial<{
    productName: string;
    category: ProductCategory;
    quantity: number;
    unitPrice: number;
    paymentMethod: PaymentMethod;
    customerName: string;
  }> = {};

  if (typeof body.productName === 'string' && body.productName.trim()) {
    safePatch.productName = clampText(body.productName, 180);
  }
  if (VALID_CATEGORIES.has(body.category as ProductCategory)) {
    safePatch.category = body.category as ProductCategory;
  }
  if (typeof body.quantity === 'number' && Number.isFinite(body.quantity) && body.quantity > 0) {
    safePatch.quantity = Math.min(
      10_000,
      Math.max(0.001, Math.round(body.quantity * 1000) / 1000)
    );
  }
  if (typeof body.unitPrice === 'number' && Number.isFinite(body.unitPrice) && body.unitPrice >= 0) {
    safePatch.unitPrice = Math.min(100_000_000, body.unitPrice);
  }
  if (VALID_PAYMENTS.has(body.paymentMethod as PaymentMethod)) {
    safePatch.paymentMethod = body.paymentMethod as PaymentMethod;
  }
  if (typeof body.customerName === 'string') {
    safePatch.customerName = clampText(body.customerName, 120);
  }

  const updated = await updateSaleItem(
    c.env.DB,
    saleId,
    auth.tenantId,
    safePatch,
    {
      name: editorProfile.fullName.replace(/\s*\(.*\)$/, ''),
      role: auth.role,
    }
  );
  if (!updated) {
    return c.json({ error: 'Venta no encontrada.' }, 404);
  }
  return c.json({ item: updated });
});

app.patch('/api/sales/:id/settle-fiado', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para cobrar fiados en el sistema.' },
      402
    );
  }

  const saleId = c.req.param('id') || '';
  const body = await readJsonBody(c);
  const method = body.paidMethod;
  const validPaidMethod =
    method === 'Mercado Pago' || method === 'Transferencia' || method === 'Tarjeta'
      ? method
      : 'Efectivo';

  const updated = await settleFiadoItem(c.env.DB, saleId, auth.tenantId, validPaidMethod);
  if (!updated) {
    return c.json({ error: 'Registro no encontrado.' }, 404);
  }
  return c.json({ item: updated });
});

app.patch('/api/sales/:id/return-envase', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para marcar devoluciones de envases.' },
      402
    );
  }

  const saleId = c.req.param('id') || '';
  const updated = await returnEnvaseItem(c.env.DB, saleId, auth.tenantId);
  if (!updated) {
    return c.json({ error: 'Registro no encontrado.' }, 404);
  }
  return c.json({ item: updated });
});

app.delete('/api/sales/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = c.get('authTenant');
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para modificar registros.' },
      402
    );
  }

  if (!canDeleteSaleItem(auth.role)) {
    return c.json(
      { error: 'Solo el dueño del kiosco puede eliminar registros históricos.' },
      403
    );
  }

  const deleted = await deleteSaleItem(
    c.env.DB,
    c.req.param('id') || '',
    auth.tenantId,
    c.get('authProfile').fullName.replace(/\s*\(.*\)$/, '')
  );
  if (!deleted) {
    return c.json({ error: 'Venta no encontrada.' }, 404);
  }
  return c.json({ ok: true });
});

// --- WHATSAPP CLOUD API WEBHOOK (RECEIVE ONLY = $0 META COST) ---
app.get('/api/webhook/whatsapp', (c) => {
  const mode = c.req.query('hub.mode');
  const token = c.req.query('hub.verify_token');
  const challenge = c.req.query('hub.challenge') || '';
  const expected = c.env.WHATSAPP_VERIFY_TOKEN?.trim();

  if (expected && mode === 'subscribe' && token === expected) {
    return c.text(challenge, 200);
  }
  return c.text('Forbidden', 403);
});

async function sendWhatsappTextMessage(params: {
  accessToken?: string;
  phoneNumberId?: string;
  toPhone: string;
  text: string;
}): Promise<boolean> {
  const token = params.accessToken?.trim();
  const phoneNumberId = params.phoneNumberId?.trim();
  const toDigits = params.toPhone.replace(/\D/g, '');
  if (!token || !phoneNumberId || toDigits.length < 8 || !params.text.trim()) {
    return false;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: params.text.slice(0, 3500),
          },
        }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Cortafuegos del cupo gratuito de Meta: si ya enviamos ~1.000 mensajes de
 * servicio en el mes, dejamos de responder por WhatsApp (el bot sigue
 * respondiendo en el panel) para no generar cargos.
 */
async function isWhatsappOutboundQuotaReached(env: WorkerEnv): Promise<boolean> {
  try {
    const total = await getUsageMonthTotal(
      env.DB,
      'meta',
      'outbound_service_messages',
      utcMonth()
    );
    return total >= USAGE_LIMITS.metaFreeServiceMessagesPerMonth;
  } catch {
    // Si falla la medición, preferimos no bloquear el servicio.
    return false;
  }
}

async function announceWhatsappQuotaOnce(
  env: WorkerEnv,
  tenantId: string
): Promise<void> {
  try {
    const firstTime = await markUsageStateOnce(
      env.DB,
      'meta',
      `quota_notified:${tenantId}`,
      utcMonth()
    );
    if (!firstTime) return;
    await createNotification(env.DB, {
      tenantId,
      title: 'Límite de respuestas WhatsApp alcanzado',
      body: 'Llegamos a ~1.000 respuestas de servicio este mes. El bot sigue respondiendo en el panel; por WhatsApp se pausa hasta el próximo mes para evitar cargos.',
      category: 'alert',
      targetTab: 'assistant',
    });
  } catch {
    // Aviso best-effort.
  }
}

async function processWhatsappWebhookEvent(
  env: WorkerEnv,
  rawBody: string,
  tokenHeader: string,
  allowUnscopedPhoneLookup: boolean
): Promise<{
  processed: boolean;
  reason?: string;
  attributedTo?: string;
  replySent?: boolean;
  replyText?: string;
}> {
  const body = JSON.parse(rawBody) as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          messages?: Array<{
            from?: string;
            type?: string;
            text?: { body?: string };
            audio?: { id?: string; base64?: string; mime_type?: string };
          }>;
        };
      }>;
    }>;
  };

  const entry = body.entry?.[0];
  const change = entry?.changes?.[0]?.value;
  const message = change?.messages?.[0];
  const fromPhone = message?.from || '';
  const phoneNumberId =
    change?.metadata?.phone_number_id || env.WHATSAPP_PHONE_NUMBER_ID || '';

  if (message && fromPhone) {
    // Best-effort self-metering for the private /consumos panel.
    await recordWhatsappInbound(env.DB, fromPhone).catch(() => undefined);
  }

  const resolved = await resolveWhatsappSenderForWebhook(
    env.DB,
    fromPhone,
    tokenHeader,
    allowUnscopedPhoneLookup
  );

  if (!resolved || !message) {
    return {
      processed: false,
      ...(message && !resolved ? { reason: 'unregistered_sender' } : {}),
    };
  }

  const { tenant, profile: senderProfile } = resolved;
  if (isTenantSubscriptionPaused(tenant)) {
    return { processed: false, reason: 'subscription_paused' };
  }

  let transcript = '';
  let source: SaleSource = 'whatsapp_texto';
  let lastWhisperSeconds = 0;
  const groqKey = env.GROQ_API_KEY;

  if (message.type === 'text' && message.text?.body) {
    transcript = clampText(message.text.body, 4000);
    source = 'whatsapp_texto';
  } else if (message.type === 'audio') {
    source = 'whatsapp_audio';
    if (message.audio?.base64 && isGroqConfigured(groqKey)) {
      transcript = await transcribeAudioWithGroq(
        String(message.audio.base64),
        String(message.audio.mime_type || 'audio/ogg'),
        groqKey,
        (result) => {
          lastWhisperSeconds = result.audioSeconds;
        }
      );
    } else if (message.audio?.id && env.WHATSAPP_ACCESS_TOKEN && isGroqConfigured(groqKey)) {
      const mediaMeta = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(message.audio.id)}`,
        {
          headers: {
            Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          },
        }
      );
      if (mediaMeta.ok) {
        const metaJson = (await mediaMeta.json()) as {
          url?: string;
          mime_type?: string;
        };
        if (metaJson.url) {
          const audioRes = await fetch(metaJson.url, {
            headers: {
              Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
            },
          });
          if (audioRes.ok) {
            const bytes = new Uint8Array(await audioRes.arrayBuffer());
            transcript = await transcribeAudioWithGroq(
              bytesToBase64(bytes),
              metaJson.mime_type || 'audio/ogg',
              groqKey,
              (result) => {
                lastWhisperSeconds = result.audioSeconds;
              }
            );
          }
        }
      }
    }
  }

  let replySent = false;
  let replyText: string | undefined;

  if (transcript.trim()) {
    if (source === 'whatsapp_audio') {
      await Promise.all([
        recordUsage(env.DB, 'groq', 'whisper_requests', 1),
        recordUsage(
          env.DB,
          'groq',
          'whisper_audio_seconds',
          lastWhisperSeconds || 1
        ),
      ]);
    }

    const planAllowsReply = hasPlanCapability(tenant.planTier, 'bot_chat');
    const quotaReached = planAllowsReply
      ? await isWhatsappOutboundQuotaReached(env)
      : false;
    if (quotaReached) {
      await announceWhatsappQuotaOnce(env, tenant.id);
    }
    const canReply = planAllowsReply && !quotaReached;
    const isQuestion = isBusinessQuestion(transcript);
    if (canReply && isQuestion) {
      const snapshot = await buildTenantAssistantSnapshot(env.DB, tenant);
      const history = await listBotMessages(env.DB, tenant.id, 8);
      const { reply, engine } = await generateBusinessAssistantReply({
        question: transcript,
        context: snapshot,
        history,
        apiKey: groqKey,
      });
      if (engine === 'groq') {
        await Promise.all([
          recordUsage(env.DB, 'groq', 'text_requests', 1),
          recordUsage(
            env.DB,
            'groq',
            'text_tokens',
            estimateTextTokens(transcript.length + reply.length)
          ),
        ]);
      }
      await appendBotMessages(env.DB, tenant.id, [
        {
          role: 'user',
          channel: 'whatsapp',
          content: transcript,
          createdByName: senderProfile.fullName.replace(/\s*\(.*\)$/, ''),
        },
        {
          role: 'assistant',
          channel: 'whatsapp',
          content: reply,
        },
      ]);
      replyText = reply;
      await activateTenantWhatsappAndReward(env.DB, tenant.id);
      replySent = await sendWhatsappTextMessage({
        accessToken: env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId,
        toPhone: fromPhone,
        text: reply,
      });
      if (replySent) {
        await recordWhatsappOutbound(env.DB).catch(() => undefined);
      }
    } else if (!isQuestion) {
      const tenantVoiceConfig = await getKioscoVoiceConfig(env.DB, tenant.id);
      const { items: drafts, engine } = await parseSalesWithGroqOrLocal(
        transcript,
        tenantVoiceConfig,
        groqKey
      );
      if (engine === 'groq_llama') {
        await Promise.all([
          recordUsage(env.DB, 'groq', 'text_requests', 1),
          recordUsage(
            env.DB,
            'groq',
            'text_tokens',
            estimateTextTokens(transcript.length)
          ),
        ]);
      }
      if (drafts.length > 0) {
        const { items: inserted, stockUpdates } = await insertSalesItems(env.DB, {
          tenantId: tenant.id,
          profileId: senderProfile.id,
          profileName: senderProfile.fullName.replace(/\s*\(.*\)$/, ''),
          drafts,
          source,
          rawTranscript: transcript,
        });
        await activateTenantWhatsappAndReward(env.DB, tenant.id);

        if (canReply) {
          const summaryLines = inserted.map((it) =>
            it.totalPrice > 0
              ? `${it.quantity}× ${it.productName} ($ ${it.totalPrice.toLocaleString('es-AR')})`
              : `${it.quantity}× ${it.productName}`
          );
          replyText = formatWhatsappOperationReply({
            summaryLines,
            stockUpdates,
          });
          replySent = await sendWhatsappTextMessage({
            accessToken: env.WHATSAPP_ACCESS_TOKEN,
            phoneNumberId,
            toPhone: fromPhone,
            text: replyText,
          });
          if (replySent) {
            await recordWhatsappOutbound(env.DB).catch(() => undefined);
          }
        }
      }
    }
  }

  return {
    processed: true,
    attributedTo: senderProfile.fullName,
    replySent,
    ...(replyText ? { replyText } : {}),
  };
}

app.post('/api/webhook/whatsapp', async (c) => {
  try {
    const rawBody = await c.req.text();
    if (rawBody.length > 512 * 1024) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const tokenHeader = c.req.header('x-tenant-token')?.trim() || '';
    const hasAppSecret = Boolean(c.env.WHATSAPP_APP_SECRET?.trim());

    if (hasAppSecret) {
      const signatureOk = await verifyWhatsappSignature(
        rawBody,
        c.req.header('x-hub-signature-256'),
        c.env.WHATSAPP_APP_SECRET
      );
      if (!signatureOk) {
        return c.json({ error: 'Invalid webhook signature' }, 403);
      }
    } else {
      // Fail closed when WHATSAPP_APP_SECRET is unset: require a valid x-tenant-token header
      if (!tokenHeader) {
        return c.json({ error: 'Webhook authentication required' }, 403);
      }
      const authorizedSender = await resolveWhatsappSenderForWebhook(
        c.env.DB,
        undefined,
        tokenHeader,
        false
      );
      if (!authorizedSender) {
        return c.json({ error: 'Invalid tenant webhook token' }, 403);
      }
    }

    const task = processWhatsappWebhookEvent(
      c.env,
      rawBody,
      tokenHeader,
      hasAppSecret
    ).catch(() => undefined);

    // Offload audio download & Groq call in Cloudflare Workers so Meta gets fast 200 ACK
    let scheduledInBackground = false;
    try {
      if (c.executionCtx && typeof c.executionCtx.waitUntil === 'function') {
        c.executionCtx.waitUntil(task);
        scheduledInBackground = true;
      }
    } catch {
      scheduledInBackground = false;
    }

    if (!scheduledInBackground) {
      const outcome = await task;
      return c.json({
        received: true,
        replySent: outcome?.replySent ?? false,
        ...(outcome || {}),
      });
    }

    return c.json({
      received: true,
      replySent: false,
      queued: true,
    });
  } catch {
    return c.json({ received: true, replySent: false });
  }
});

// --- ARCA MODULE WAITLIST ---
app.post('/api/arca/waitlist', requireAuth, enforceSameOrigin, async (c) => {
  const body = await readJsonBody(c);
  const cuit = clampText(body.cuit, 24);
  const contactEmail = clampText(body.contactEmail, 160);
  if (!cuit || !contactEmail) {
    return c.json({ error: 'Ingresá tu CUIT y email de contacto.' }, 400);
  }

  const saved = await saveArcaWaitlist(c.env.DB, c.get('auth').tenantId, {
    cuit,
    condicionIva: clampText(body.condicionIva || 'Monotributo', 60),
    puntoVenta: Math.min(99999, Math.max(1, Number(body.puntoVenta) || 1)),
    contactEmail,
  });
  return c.json({ entry: saved }, 201);
});

// --- REFERRALS ---
app.get('/api/referrals', requireAuth, async (c) => {
  const summary = await getReferralsSummary(c.env.DB, c.get('auth').tenantId);
  const shareUrl = `${getBaseUrl(c)}/?ref=${encodeURIComponent(summary.referralCode)}`;
  return c.json({ ...summary, shareUrl });
});

app.post('/api/referrals/activate-whatsapp', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const body = await readJsonBody(c);
  const whatsappPhone =
    typeof body.whatsappPhone === 'string' ? clampText(body.whatsappPhone, 40) : undefined;
  const { tenant, rewardGranted } = await activateTenantWhatsappAndReward(
    c.env.DB,
    auth.tenantId,
    whatsappPhone
  );
  const summary = await getReferralsSummary(c.env.DB, auth.tenantId);
  return c.json({ tenant, rewardGranted, ...summary });
});

// --- 24/7 SUPPORT (WHATSAPP + EMAIL) ---
app.get('/api/support/config', (c) => {
  const rawWa = c.env.SUPPORT_WHATSAPP_PHONE?.trim() || '';
  const digits = rawWa.replace(/\D/g, '');
  const isPlaceholderWa = !digits || /^549110{8}$/.test(digits);
  const supportEmail =
    c.env.SUPPORT_EMAIL?.trim() || 'emirderespaldo@gmail.com';
  return c.json({
    whatsappDigits: isPlaceholderWa ? '' : digits,
    supportEmail,
  });
});

app.post('/api/support', requireAuth, enforceSameOrigin, async (c) => {
  const body = await readJsonBody(c);
  const message = clampText(body.message, 4000);
  const subject = clampText(body.subject, 200);
  if (!message) {
    return c.json({ error: 'Escribí tu consulta antes de enviarla.' }, 400);
  }

  const profile = c.get('authProfile');
  const tenant = c.get('authTenant');

  const supportEmail =
    c.env.SUPPORT_EMAIL?.trim() || 'emirderespaldo@gmail.com';

  const ticket = await createSupportTicket(c.env.DB, {
    tenantId: tenant.id,
    tenantName: tenant.name,
    senderName: profile.fullName,
    senderEmail: profile.email,
    subject: subject || `Soporte TuKiosco · ${tenant.name}`,
    message,
  });

  let emailDelivered = false;
  const resendKey = c.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'TuKiosco Soporte <onboarding@resend.dev>',
          to: [supportEmail],
          reply_to: profile.email.includes('@') ? profile.email : undefined,
          subject: `[Soporte 24/7] ${ticket.subject}`,
          text: [
            `Kiosco: ${tenant.name}`,
            `Usuario: ${profile.fullName} (${profile.email})`,
            `WhatsApp del kiosco: ${tenant.whatsappPhone}`,
            '',
            'Mensaje:',
            message,
          ].join('\n'),
        }),
      });
      emailDelivered = resendRes.ok;
    } catch {
      emailDelivered = false;
    }
  }

  return c.json(
    {
      ticket,
      supportEmail,
      emailDelivered,
    },
    201
  );
});

// Fallback for Cloudflare Workers Static Assets (SPA routing handled by wrangler.jsonc)
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    const res = await c.env.ASSETS.fetch(c.req.raw);
    if (c.req.path === '/consumos' || c.req.path.startsWith('/consumos/')) {
      const headers = new Headers(res.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
      headers.set('Cache-Control', 'no-store');
      return new Response(res.body, { status: res.status, headers });
    }
    return res;
  }
  return c.json({ error: 'Not found' }, 404);
});

export { app as workerApp };
export { PasswordHasher } from './passwordHasher';

export default {
  fetch: (request: Request, env: WorkerEnv, ctx: ExecutionContext) =>
    app.fetch(request, env, ctx),
};
