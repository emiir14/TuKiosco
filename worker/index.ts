/// <reference types="@cloudflare/workers-types" />

import { Hono, type Context, type Next } from 'hono';
import type { WorkerEnv } from './env';
import {
  bytesToBase64,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyWhatsappSignature,
  type TokenPayload,
} from './crypto';
import {
  activateTenantWhatsappAndReward,
  createNotification,
  createSubProfile,
  createSupportTicket,
  createTenantAndOwner,
  deleteProfileByOwner,
  deleteSaleItem,
  DEMO_OPERATOR_ID,
  DEMO_OWNER_ID,
  DEMO_TENANT_ID,
  ensureDemoDatesFresh,
  exportOrDeleteCustomerData,
  findProfileByEmail,
  getFullTenantExportData,
  getKioscoVoiceConfig,
  getProfileById,
  getProfilesForTenant,
  getReferralsSummary,
  getSaleById,
  getSyncSnapshot,
  getTenantById,
  getTopProductNamesForTenant,
  getVoiceUsageSummary,
  insertSalesItems,
  listNotificationsForTenant,
  listSalesForTenant,
  markAllNotificationsRead,
  markNotificationRead,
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
  updateTenantSubscription,
} from './d1Store';
import {
  extractStructuredOperations,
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
import {
  canDeleteSaleItem,
  canEditSaleItem,
  isTenantSubscriptionPaused,
} from '../src/lib/permissions';
import type { ParsedSaleDraft, SaleSource, SubscriptionStatus, UserRole } from '../src/types';

type AppVariables = {
  auth: TokenPayload;
};

type AppContext = Context<{ Bindings: WorkerEnv; Variables: AppVariables }>;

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

async function requireAuth(c: AppContext, next: Next): Promise<Response | void> {
  const header = c.req.header('authorization');
  const queryToken = c.req.query('token');
  const rawToken =
    header && header.startsWith('Bearer ') ? header.slice(7).trim() : queryToken;

  if (!rawToken) {
    return c.json({ error: 'Sesión no iniciada' }, 401);
  }

  const decoded = await verifySessionToken(rawToken, c.env.SESSION_SECRET);
  if (!decoded) {
    return c.json({ error: 'Sesión inválida o expirada' }, 401);
  }

  const [profile, tenant] = await Promise.all([
    getProfileById(c.env.DB, decoded.profileId),
    getTenantById(c.env.DB, decoded.tenantId),
  ]);

  if (!profile || !tenant || !profile.active) {
    return c.json({ error: 'Perfil o kiosco inactivo' }, 401);
  }

  c.set('auth', decoded);
  await next();
}

async function enforceSameOrigin(c: AppContext, next: Next): Promise<Response | void> {
  const origin = c.req.header('origin');
  const host = c.req.header('host') || new URL(c.req.url).host;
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

app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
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

// --- AUTH ---
app.post('/api/auth/register', enforceSameOrigin, async (c) => {
  try {
    const body = await readJsonBody(c);
    const { kioscoName, ownerName, email, password, whatsappPhone, referralCode } = body;
    if (!kioscoName || !ownerName || !email || !password) {
      return c.json(
        { error: 'Completá nombre del kiosco, tu nombre, email y contraseña.' },
        400
      );
    }
    if (String(password).length < 6) {
      return c.json(
        { error: 'La contraseña debe tener al menos 6 caracteres.' },
        400
      );
    }

    const { tenant, profile } = await createTenantAndOwner(c.env.DB, {
      kioscoName: String(kioscoName),
      ownerName: String(ownerName),
      email: String(email),
      password: String(password),
      whatsappPhone: String(whatsappPhone || ''),
      referralCode: referralCode ? String(referralCode) : undefined,
    });

    const token = await signSessionToken(
      {
        profileId: profile.id,
        tenantId: tenant.id,
        role: profile.role,
      },
      c.env.SESSION_SECRET
    );

    return c.json({ token, profile, tenant }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      return c.json({ error: 'Ya existe una cuenta con ese email.' }, 409);
    }
    return c.json({ error: 'No se pudo crear la cuenta.' }, 500);
  }
});

app.post('/api/auth/login', enforceSameOrigin, async (c) => {
  const body = await readJsonBody(c);
  const { email, password } = body;
  if (!email || !password) {
    return c.json({ error: 'Ingresá email y contraseña.' }, 400);
  }

  const stored = await findProfileByEmail(c.env.DB, String(email));
  if (!stored || !(await verifyPassword(String(password), stored.passwordHash))) {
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

  const token = await signSessionToken(
    {
      profileId: stored.id,
      tenantId: tenant.id,
      role: stored.role,
    },
    c.env.SESSION_SECRET
  );

  return c.json({
    token,
    profile: sanitizeProfile(stored),
    tenant,
  });
});

app.post('/api/auth/demo', async (c) => {
  await ensureDemoDatesFresh(c.env.DB);
  const body = await readJsonBody(c);
  const requestedRole: UserRole =
    body.role === 'operador' ? 'operador' : 'owner';
  const profileId =
    requestedRole === 'operador' ? DEMO_OPERATOR_ID : DEMO_OWNER_ID;

  const [stored, tenant] = await Promise.all([
    getProfileById(c.env.DB, profileId),
    getTenantById(c.env.DB, DEMO_TENANT_ID),
  ]);
  if (!stored || !tenant) {
    return c.json({ error: 'Demo no disponible.' }, 500);
  }

  const token = await signSessionToken(
    {
      profileId: stored.id,
      tenantId: tenant.id,
      role: stored.role,
    },
    c.env.SESSION_SECRET
  );

  return c.json({
    token,
    profile: sanitizeProfile(stored),
    tenant,
  });
});

app.get('/api/auth/me', requireAuth, async (c) => {
  const auth = c.get('auth');
  const [profile, tenant] = await Promise.all([
    getProfileById(c.env.DB, auth.profileId),
    getTenantById(c.env.DB, auth.tenantId),
  ]);
  if (!profile || !tenant) {
    return c.json({ error: 'Sesión inválida.' }, 401);
  }
  return c.json({ profile: sanitizeProfile(profile), tenant });
});

// --- LIGHTWEIGHT POLLING SYNC (Cloudflare Workers Free Tier, stateless) ---
app.get('/api/sync', requireAuth, async (c) => {
  const auth = c.get('auth');
  const snapshot = await getSyncSnapshot(c.env.DB, auth.tenantId);
  if (!snapshot.tenant) {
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

app.post('/api/tenants/subscription', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  if (auth.role !== 'owner') {
    return c.json(
      { error: 'Solo el dueño del comercio puede pausar o renovar la suscripción.' },
      403
    );
  }
  const body = await readJsonBody(c);
  const nextStatus: SubscriptionStatus =
    body.status === 'paused' ? 'paused' : 'active';
  const updated = await updateTenantSubscription(c.env.DB, auth.tenantId, nextStatus);
  if (!updated) {
    return c.json({ error: 'Comercio no encontrado.' }, 404);
  }
  return c.json({ tenant: updated });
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
  const { fullName, email, password, role, whatsappPhone, shiftStart, shiftEnd } = body;
  if (!fullName || !email || !password) {
    return c.json({ error: 'Completá nombre, email y contraseña.' }, 400);
  }
  if (String(password).length < 6) {
    return c.json({ error: 'La contraseña debe tener al menos 6 caracteres.' }, 400);
  }
  try {
    const created = await createSubProfile(c.env.DB, {
      tenantId: auth.tenantId,
      fullName: String(fullName),
      email: String(email),
      password: String(password),
      role: role === 'owner' ? 'owner' : 'operador',
      whatsappPhone: typeof whatsappPhone === 'string' ? whatsappPhone : undefined,
      shiftStart: typeof shiftStart === 'string' ? shiftStart : undefined,
      shiftEnd: typeof shiftEnd === 'string' ? shiftEnd : undefined,
    });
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
  const items = await listSalesForTenant(c.env.DB, c.get('auth').tenantId);
  return c.json({ items });
});

// --- VOICE TRANSCRIPTION PROXY (GROQ ONLY, NO LOCAL FALLBACK, NO UNCONFIRMED SAVE) ---
app.post('/api/transcribe', requireAuth, enforceSameOrigin, async (c) => {
  try {
    const auth = c.get('auth');
    const tenantId = auth.tenantId;
    const currentTenant = await getTenantById(c.env.DB, tenantId);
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
    const currentTenant = await getTenantById(c.env.DB, tenantId);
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
    const cleanText = String(body.text || '').trim();
    if (!cleanText) {
      return c.json({ error: 'Escribí o dictá al menos una operación.' }, 400);
    }

    const voiceConfig = await getKioscoVoiceConfig(c.env.DB, tenantId);
    const result = await extractStructuredOperations(
      cleanText,
      voiceConfig,
      c.env.GROQ_API_KEY
    );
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
    const [currentTenant, profile] = await Promise.all([
      getTenantById(c.env.DB, tenantId),
      getProfileById(c.env.DB, auth.profileId),
    ]);
    if (!profile) {
      return c.json({ error: 'Perfil no encontrado.' }, 401);
    }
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

    const sanitizedDrafts: ParsedSaleDraft[] = drafts.map((d: ParsedSaleDraft) => ({
      productName: String(d.productName || 'Operación').trim(),
      category: d.category || 'Varios',
      quantity: Math.max(1, Math.round(Number(d.quantity) || 1)),
      unitPrice: Math.max(0, Number(d.unitPrice) || 0),
      paymentMethod: d.paymentMethod || 'Efectivo',
      entryType: d.entryType || 'sale',
      ...(d.operationType ? { operationType: d.operationType } : {}),
      ...(d.customerName ? { customerName: String(d.customerName).trim() } : {}),
      ...(d.customerKey ? { customerKey: String(d.customerKey).trim() } : {}),
      ...(d.supplierName ? { supplierName: String(d.supplierName).trim() } : {}),
      ...(d.comprobante ? { comprobante: String(d.comprobante).trim() } : {}),
      ...(d.envaseTipo ? { envaseTipo: String(d.envaseTipo).trim() } : {}),
      ...(d.rawTranscript ? { rawTranscript: String(d.rawTranscript) } : {}),
    }));

    const validSource: SaleSource =
      source === 'manual' || source === 'web_audio' ? source : 'web_texto';

    const metaObj =
      voiceMeta && typeof voiceMeta === 'object'
        ? (voiceMeta as Record<string, unknown>)
        : undefined;

    const created = await insertSalesItems(c.env.DB, {
      tenantId,
      profileId: profile.id,
      profileName: profile.fullName.replace(/\s*\(.*\)$/, ''),
      drafts: sanitizedDrafts,
      source: validSource,
      rawTranscript: rawTranscript ? String(rawTranscript) : undefined,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      voiceMeta: metaObj
        ? {
            model: typeof metaObj.model === 'string' ? metaObj.model : undefined,
            audioSeconds:
              typeof metaObj.audioSeconds === 'number'
                ? metaObj.audioSeconds
                : undefined,
            latencyMs:
              typeof metaObj.latencyMs === 'number' ? metaObj.latencyMs : undefined,
            estimatedCostUsd:
              typeof metaObj.estimatedCostUsd === 'number'
                ? metaObj.estimatedCostUsd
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

    return c.json({ items: created }, 201);
  } catch {
    return c.json({ error: 'No se pudo guardar la operación confirmada.' }, 500);
  }
});

app.post('/api/sales/text', requireAuth, (c) => {
  return c.json(
    {
      error:
        'El guardado directo sin confirmación fue deshabilitado. Usá /api/sales/parse-text y confirmá la tarjeta antes de guardar.',
      code: 'CONFIRMATION_REQUIRED',
    },
    410
  );
});

app.post('/api/sales/audio', requireAuth, (c) => {
  return c.json(
    {
      error:
        'El guardado automático sin confirmación fue deshabilitado. Usá /api/transcribe y confirmá la tarjeta antes de guardar.',
      code: 'CONFIRMATION_REQUIRED',
    },
    410
  );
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
  const config = await updateKioscoVoiceConfig(c.env.DB, auth.tenantId, body);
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
  const { oldCustomerKey, targetDisplayName } = body;
  if (!oldCustomerKey || !targetDisplayName) {
    return c.json({ error: 'Indicá el cliente original y el nombre final.' }, 400);
  }
  const updatedCount = await renameOrMergeFiadoCustomer(
    c.env.DB,
    auth.tenantId,
    String(oldCustomerKey),
    String(targetDisplayName)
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
  const { customerKey, deleteAfterExport } = body;
  if (!customerKey) {
    return c.json({ error: 'Indicá el cliente.' }, 400);
  }
  const result = await exportOrDeleteCustomerData(
    c.env.DB,
    auth.tenantId,
    String(customerKey),
    Boolean(deleteAfterExport)
  );
  const items = await listSalesForTenant(c.env.DB, auth.tenantId);
  return c.json({ ...result, items });
});

app.patch('/api/sales/:id', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = await getTenantById(c.env.DB, auth.tenantId);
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

  const editorProfile = await getProfileById(c.env.DB, auth.profileId);
  const body = await readJsonBody(c);
  const updated = await updateSaleItem(
    c.env.DB,
    saleId,
    auth.tenantId,
    body,
    editorProfile
      ? {
          name: editorProfile.fullName.replace(/\s*\(.*\)$/, ''),
          role: auth.role,
        }
      : undefined
  );
  if (!updated) {
    return c.json({ error: 'Venta no encontrada.' }, 404);
  }
  return c.json({ item: updated });
});

app.patch('/api/sales/:id/settle-fiado', requireAuth, enforceSameOrigin, async (c) => {
  const auth = c.get('auth');
  const currentTenant = await getTenantById(c.env.DB, auth.tenantId);
  if (isTenantSubscriptionPaused(currentTenant)) {
    return c.json(
      { error: 'Tu servicio está pausado. Renová para cobrar fiados en el sistema.' },
      402
    );
  }

  const saleId = c.req.param('id') || '';
  const existing = await getSaleById(c.env.DB, saleId, auth.tenantId);
  if (!existing) {
    return c.json({ error: 'Registro no encontrado.' }, 404);
  }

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
  const currentTenant = await getTenantById(c.env.DB, auth.tenantId);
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
  const currentTenant = await getTenantById(c.env.DB, auth.tenantId);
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

  const deleted = await deleteSaleItem(c.env.DB, c.req.param('id') || '', auth.tenantId);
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
  const expected = c.env.WHATSAPP_VERIFY_TOKEN?.trim() || 'kioscovoz_verify';

  if (mode === 'subscribe' && token === expected) {
    return c.text(challenge, 200);
  }
  return c.text('Forbidden', 403);
});

async function processWhatsappWebhookEvent(
  env: WorkerEnv,
  rawBody: string,
  tokenHeader: string
): Promise<{
  processed: boolean;
  reason?: string;
  attributedTo?: string;
}> {
  const body = JSON.parse(rawBody) as {
    entry?: Array<{
      changes?: Array<{
        value?: {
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

  const resolved = await resolveWhatsappSenderForWebhook(
    env.DB,
    fromPhone,
    tokenHeader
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
  const groqKey = env.GROQ_API_KEY;

  if (message.type === 'text' && message.text?.body) {
    transcript = String(message.text.body);
    source = 'whatsapp_texto';
  } else if (message.type === 'audio') {
    source = 'whatsapp_audio';
    if (message.audio?.base64 && isGroqConfigured(groqKey)) {
      transcript = await transcribeAudioWithGroq(
        String(message.audio.base64),
        String(message.audio.mime_type || 'audio/ogg'),
        groqKey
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
              groqKey
            );
          }
        }
      }
    }
  }

  if (transcript.trim()) {
    const tenantVoiceConfig = await getKioscoVoiceConfig(env.DB, tenant.id);
    const { items: drafts } = await parseSalesWithGroqOrLocal(
      transcript,
      tenantVoiceConfig,
      groqKey
    );
    if (drafts.length > 0) {
      await insertSalesItems(env.DB, {
        tenantId: tenant.id,
        profileId: senderProfile.id,
        profileName: senderProfile.fullName.replace(/\s*\(.*\)$/, ''),
        drafts,
        source,
        rawTranscript: transcript,
      });
      await activateTenantWhatsappAndReward(env.DB, tenant.id);
    }
  }

  return {
    processed: true,
    attributedTo: senderProfile.fullName,
  };
}

app.post('/api/webhook/whatsapp', async (c) => {
  try {
    const rawBody = await c.req.text();
    const signatureOk = await verifyWhatsappSignature(
      rawBody,
      c.req.header('x-hub-signature-256'),
      c.env.WHATSAPP_APP_SECRET
    );
    if (!signatureOk) {
      return c.json({ error: 'Invalid webhook signature' }, 403);
    }

    const tokenHeader =
      c.req.header('x-tenant-token') || c.req.query('tenantToken') || '';

    const task = processWhatsappWebhookEvent(c.env, rawBody, tokenHeader).catch(
      () => undefined
    );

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
        replySent: false,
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
  const { cuit, condicionIva, puntoVenta, contactEmail } = body;
  if (!cuit || !contactEmail) {
    return c.json({ error: 'Ingresá tu CUIT y email de contacto.' }, 400);
  }

  const saved = await saveArcaWaitlist(c.env.DB, c.get('auth').tenantId, {
    cuit: String(cuit).trim(),
    condicionIva: String(condicionIva || 'Monotributo'),
    puntoVenta: Number(puntoVenta) || 1,
    contactEmail: String(contactEmail).trim(),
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
    typeof body.whatsappPhone === 'string' ? body.whatsappPhone : undefined;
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
  const auth = c.get('auth');
  const body = await readJsonBody(c);
  const message = String(body.message || '').trim();
  const subject = String(body.subject || '').trim();
  if (!message) {
    return c.json({ error: 'Escribí tu consulta antes de enviarla.' }, 400);
  }

  const [profile, tenant] = await Promise.all([
    getProfileById(c.env.DB, auth.profileId),
    getTenantById(c.env.DB, auth.tenantId),
  ]);
  if (!profile || !tenant) {
    return c.json({ error: 'Sesión inválida.' }, 401);
  }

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
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not found' }, 404);
});

export { app as workerApp };

export default {
  fetch: (request: Request, env: WorkerEnv, ctx: ExecutionContext) =>
    app.fetch(request, env, ctx),
};
