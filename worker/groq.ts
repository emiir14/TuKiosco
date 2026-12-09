import {
  parseSaleTranscript,
  inferCategory,
  detectExplicitPaymentMethod,
} from '../src/lib/salesParser';
import {
  buildWhisperPrompt,
  DEFAULT_KIOSCO_VOICE_CONFIG,
  normalizeClientDictated,
  normalizeClientKey,
  parseVoiceTextToStructuredOperations,
  structuredOpToParsedDraft,
} from '../src/lib/voicePostprocess';
import {
  answerBusinessQuestionLocally,
  formatAssistantContextForPrompt,
  type BusinessAssistantContext,
} from '../src/lib/botAssistant';
import type {
  BotChatMessage,
  KioscoVoiceConfig,
  ParsedSaleDraft,
  PaymentMethod,
  ProductCategory,
  StructuredVoiceOperation,
  VoiceOperationType,
} from '../src/types';
import { base64ToBytes } from './crypto';

const GROQ_BASE = 'https://api.groq.com/openai/v1';
const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
// Available on the Groq Free plan. llama-3.3-70b-versatile is Enterprise-only.
const GROQ_CHAT_MODEL = 'openai/gpt-oss-120b';
// Groq Whisper large-v3-turbo pricing: $0.04 per audio hour with a 10-second minimum billed duration per request
const GROQ_WHISPER_USD_PER_HOUR = 0.04;
export const GROQ_WHISPER_MIN_BILLED_SECONDS = 10;
const MAX_UPLOAD_BODY_BYTES = 4.5 * 1024 * 1024;

const VALID_CATEGORIES: ProductCategory[] = [
  'Bebidas',
  'Golosinas',
  'Cigarrillos',
  'Snacks',
  'Almacén',
  'Varios',
];

const VALID_PAYMENTS: PaymentMethod[] = [
  'Efectivo',
  'Mercado Pago',
  'Transferencia',
  'Tarjeta',
  'Fiado',
];

const VALID_VOICE_OPS: VoiceOperationType[] = [
  'venta',
  'fiado',
  'cobro_fiado',
  'prestamo_envases',
  'devolucion_envases',
  'pago_proveedor',
  'compra',
  'gasto',
];

export class GroqApiError extends Error {
  status: number;
  code: string;
  resetAt?: string | null;
  retryAfterSec?: number | null;

  constructor(
    message: string,
    status: number,
    code: string,
    extra?: { resetAt?: string | null; retryAfterSec?: number | null }
  ) {
    super(message);
    this.name = 'GroqApiError';
    this.status = status;
    this.code = code;
    this.resetAt = extra?.resetAt ?? null;
    this.retryAfterSec = extra?.retryAfterSec ?? null;
  }
}

export function isGroqConfigured(apiKey?: string): boolean {
  return Boolean(apiKey && apiKey.trim().length > 10);
}

export function estimateWhisperCostUsd(audioSeconds: number): number {
  const safeSec = Math.max(0, audioSeconds);
  if (safeSec <= 0) return 0;
  const billedSec = Math.max(GROQ_WHISPER_MIN_BILLED_SECONDS, safeSec);
  return Math.round((billedSec / 3600) * GROQ_WHISPER_USD_PER_HOUR * 1000000) / 1000000;
}

const PROMPT_BOILERPLATE_SNIPPETS = [
  'venta en un kiosco argentino',
  'fiados envases retornables y pagos a proveedores',
  'dos coca de 2,25',
  'un cajon de cerveza',
  'un pack de galletitas',
  'fiado a la senora marta',
  'quince mil al proveedor de lacteos',
  'devolucion de cuatro cajones',
  'el vuelto',
];

export function isShortClipPromptEcho(text: string, audioSeconds: number): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (audioSeconds >= 1.3) return false;

  const asciiNorm = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s.,]/g, ' ')
    .replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!asciiNorm) return true;

  if (
    PROMPT_BOILERPLATE_SNIPPETS.some(
      (snip) => asciiNorm === snip || (asciiNorm.length >= 6 && snip.includes(asciiNorm))
    )
  ) {
    return true;
  }

  let stripped = asciiNorm;
  for (const snip of PROMPT_BOILERPLATE_SNIPPETS) {
    stripped = stripped.split(snip).join(' ');
  }
  stripped = stripped.replace(/\s+/g, ' ').trim();
  return stripped.length < 3;
}

function parseRateLimitHeaders(headers: Headers): {
  remainingRequests: number | null;
  remainingAudioSec: number | null;
  resetAt: string | null;
  retryAfterSec: number | null;
} {
  const remReqRaw = headers.get('x-ratelimit-remaining-requests');
  const remAudRaw =
    headers.get('x-ratelimit-remaining-audio-seconds') ||
    headers.get('x-ratelimit-remaining-tokens');
  const resetRaw =
    headers.get('x-ratelimit-reset-requests') ||
    headers.get('x-ratelimit-reset-audio-seconds');
  const retryRaw = headers.get('retry-after');

  const remainingRequests =
    remReqRaw !== null && !Number.isNaN(Number(remReqRaw)) ? Number(remReqRaw) : null;
  const remainingAudioSec =
    remAudRaw !== null && !Number.isNaN(Number(remAudRaw)) ? Number(remAudRaw) : null;
  const retryAfterSec =
    retryRaw !== null && !Number.isNaN(Number(retryRaw)) ? Number(retryRaw) : null;

  let resetAt: string | null = null;
  if (retryAfterSec && retryAfterSec > 0) {
    resetAt = new Date(Date.now() + retryAfterSec * 1000).toISOString();
  } else if (resetRaw) {
    const secMatch = resetRaw.match(/([\d.]+)s/);
    const minMatch = resetRaw.match(/([\d.]+)m/);
    let deltaMs = 0;
    if (minMatch) deltaMs += Number(minMatch[1]) * 60_000;
    if (secMatch) deltaMs += Number(secMatch[1]) * 1000;
    if (deltaMs > 0) {
      resetAt = new Date(Date.now() + deltaMs).toISOString();
    }
  }

  return { remainingRequests, remainingAudioSec, resetAt, retryAfterSec };
}

export interface GroqTranscriptionResult {
  text: string;
  model: string;
  audioSeconds: number;
  latencyMs: number;
  estimatedCostUsd: number;
  rateLimitRemainingRequests: number | null;
  rateLimitRemainingAudioSec: number | null;
  rateLimitResetAt: string | null;
}

export async function transcribeAudioChunkWithGroq(
  audioBase64: string,
  mimeType: string = 'audio/wav',
  options?: {
    apiKey?: string;
    prompt?: string;
    audioSeconds?: number;
  }
): Promise<GroqTranscriptionResult> {
  const apiKey = options?.apiKey?.trim();
  if (!apiKey) {
    throw new GroqApiError(
      'GROQ_API_KEY no configurada en el servidor. El audio quedó guardado en la cola local para reintentarlo.',
      503,
      'GROQ_API_KEY_MISSING'
    );
  }

  let audioBytes: Uint8Array;
  try {
    audioBytes = base64ToBytes(audioBase64);
  } catch {
    throw new GroqApiError('El bloque de audio tiene un formato inválido.', 400, 'INVALID_AUDIO');
  }

  if (audioBytes.byteLength === 0) {
    throw new GroqApiError('El bloque de audio está vacío.', 400, 'EMPTY_AUDIO');
  }
  if (audioBytes.byteLength > MAX_UPLOAD_BODY_BYTES) {
    throw new GroqApiError(
      'El bloque supera 4,5 MB. Se va a dividir en partes más chicas automáticamente.',
      413,
      'PAYLOAD_TOO_LARGE'
    );
  }

  const ext = mimeType.includes('wav')
    ? 'wav'
    : mimeType.includes('ogg')
    ? 'ogg'
    : mimeType.includes('mp4') || mimeType.includes('m4a')
    ? 'm4a'
    : 'webm';

  const whisperPrompt = (options?.prompt || buildWhisperPrompt()).slice(0, 900);

  const form = new FormData();
  const blob = new Blob([audioBytes.buffer as ArrayBuffer], { type: mimeType });
  form.append('file', blob, `audio.${ext}`);
  form.append('model', GROQ_WHISPER_MODEL);
  form.append('language', 'es');
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  form.append('prompt', whisperPrompt);

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);

  try {
    const response = await fetch(`${GROQ_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    const rl = parseRateLimitHeaders(response.headers);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (response.status === 401 || response.status === 403) {
        throw new GroqApiError(
          'Groq rechazó la credencial del servidor. Tu audio quedó seguro en la cola local.',
          response.status,
          'GROQ_AUTH_ERROR'
        );
      }
      if (response.status === 413) {
        throw new GroqApiError(
          'Audio demasiado pesado para un solo bloque.',
          413,
          'GROQ_PAYLOAD_TOO_LARGE'
        );
      }
      if (response.status === 429) {
        throw new GroqApiError(
          'Se alcanzó el límite temporal de Groq. Reintentamos automáticamente cuando se libere el cupo.',
          429,
          'GROQ_RATE_LIMIT',
          { resetAt: rl.resetAt, retryAfterSec: rl.retryAfterSec }
        );
      }
      throw new GroqApiError(
        `Error de Groq (${response.status}): ${errText.slice(0, 180)}`,
        response.status >= 500 ? 502 : response.status,
        'GROQ_UPSTREAM_ERROR'
      );
    }

    const data = (await response.json()) as {
      text?: string;
      duration?: number;
    };

    const audioSeconds =
      typeof data.duration === 'number' && data.duration > 0
        ? data.duration
        : options?.audioSeconds || Math.max(1, Math.round(audioBytes.byteLength / 32000));

    return {
      text: (data.text || '').trim(),
      model: GROQ_WHISPER_MODEL,
      audioSeconds: Math.round(audioSeconds * 10) / 10,
      latencyMs,
      estimatedCostUsd: estimateWhisperCostUsd(audioSeconds),
      rateLimitRemainingRequests: rl.remainingRequests,
      rateLimitRemainingAudioSec: rl.remainingAudioSec,
      rateLimitResetAt: rl.resetAt,
    };
  } catch (err) {
    if (err instanceof GroqApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GroqApiError(
        'Tiempo de espera agotado al transcribir (60 s). El audio quedó en la cola local.',
        504,
        'GROQ_TIMEOUT'
      );
    }
    throw new GroqApiError(
      'Sin conexión con el servidor de transcripción. El audio quedó en la cola local.',
      503,
      'GROQ_NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function transcribeAudioWithGroq(
  audioBase64: string,
  mimeType: string = 'audio/webm',
  apiKey?: string,
  onResult?: (result: GroqTranscriptionResult) => void
): Promise<string> {
  const result = await transcribeAudioChunkWithGroq(audioBase64, mimeType, { apiKey });
  onResult?.(result);
  return result.text;
}

function parseGroqNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  let cleaned = raw.replace(/[$\s]/g, '').trim();
  if (!cleaned) return 0;
  while (/\d[.,]\d{3}(?!\d)/.test(cleaned)) {
    cleaned = cleaned.replace(/(\d{1,3})[.,](\d{3})(?!\d)/g, '$1$2');
  }
  cleaned = cleaned.replace(',', '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function extractStructuredOperations(
  cleanedText: string,
  config: KioscoVoiceConfig = DEFAULT_KIOSCO_VOICE_CONFIG,
  apiKey?: string
): Promise<{
  cleanedText: string;
  operations: StructuredVoiceOperation[];
  engine: 'groq_llama' | 'deterministic_parser';
}> {
  const deterministic = parseVoiceTextToStructuredOperations(cleanedText, config);
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey || !deterministic.cleanedText) {
    return {
      cleanedText: deterministic.cleanedText,
      operations: deterministic.operations,
      engine: 'deterministic_parser',
    };
  }

  try {
    const response = await fetch(`${GROQ_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        temperature: 0.05,
        response_format: { type: 'json_object' },
        // GPT-OSS requires parsed/hidden reasoning when using JSON mode.
        reasoning_format: 'hidden',
        messages: [
          {
            role: 'system',
            content:
              'Sos un extractor estricto para un kiosco/despensa argentino (español rioplatense). Convertí la transcripción normalizada en JSON con clave "operations": array de objetos con { "tipo": "venta"|"fiado"|"cobro_fiado"|"prestamo_envases"|"devolucion_envases"|"pago_proveedor"|"compra"|"gasto", "textoCrudo": string, "productName": string, "category": "Bebidas"|"Golosinas"|"Cigarrillos"|"Snacks"|"Almacén"|"Varios", "quantity": number, "unitPrice": number, "paymentMethod": "Efectivo"|"Mercado Pago"|"Transferencia"|"Tarjeta"|"Fiado"|null (null si no se mencionó), "clienteDictado"?: string, "proveedor"?: string, "comprobante"?: string, "envaseTipo"?: string, "confianza": number (0..1), "faltantes": string[] }. REGLAS DURAS: 1) Nunca inventes precios, montos, cantidades ni nombres de clientes que no estén dichos; si falta el monto o el cliente, poné 0 y agregá "monto" o "cliente" en "faltantes" con confianza < 0.7. Si se dice un precio/monto como "1800", "1.800", "$2500", SIEMPRE devolvé "unitPrice" numérico sin símbolo ni separador de miles. 2) Productos por peso (fiambre, queso, pan): para gramos ("700 gramos de salame a 5600"), NUNCA pongas quantity=700; poné quantity=1, productName="Salame (700 g)" y unitPrice=5600 (salvo que diga "el kilo", donde quantity=0.7 y unitPrice=precio por kilo). Para kilos fraccionarios ("1.5 kilo de pan a 2000 el kilo" -> quantity=1.5, unitPrice=2000; "1.5 kilo de pan por 3000" -> quantity=1.5, unitPrice=2000). 3) Solo los clientes pueden deber envases ("prestamo_envases" o "devolucion_envases"); jamás crees deudas de envases a proveedores. 4) Conservá literal el nombre dictado del cliente en "clienteDictado". 5) "cobro_fiado" es cuando un cliente paga parcial o totalmente su fiado. 6) "pago_proveedor" admite comprobante (Factura/Remito) en "comprobante" y nombre en "proveedor". 7) "compra" es recepción de mercadería con remito. 8) "gasto" es gasto suelto de caja. 9) Si la transcripción NO menciona explícitamente el medio de pago, poné "paymentMethod": null; nunca asumas "Efectivo". No agregues "medioPago" a "faltantes".',
          },
          {
            role: 'user',
            content: deterministic.cleanedText,
          },
        ],
      }),
    });

    if (!response.ok) {
      return {
        cleanedText: deterministic.cleanedText,
        operations: deterministic.operations,
        engine: 'deterministic_parser',
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (!rawContent) {
      return {
        cleanedText: deterministic.cleanedText,
        operations: deterministic.operations,
        engine: 'deterministic_parser',
      };
    }

    const parsed = JSON.parse(rawContent) as {
      operations?: Array<Partial<StructuredVoiceOperation>>;
    };
    if (!Array.isArray(parsed.operations) || parsed.operations.length === 0) {
      return {
        cleanedText: deterministic.cleanedText,
        operations: deterministic.operations,
        engine: 'deterministic_parser',
      };
    }

    const normalized: StructuredVoiceOperation[] = parsed.operations
      .filter((op) => op && (op.productName || op.textoCrudo))
      .map((op, idx) => {
        const tipo: VoiceOperationType = VALID_VOICE_OPS.includes(
          op.tipo as VoiceOperationType
        )
          ? (op.tipo as VoiceOperationType)
          : 'venta';
        let productName = String(op.productName || op.textoCrudo || 'Operación').trim();
        const category = VALID_CATEGORIES.includes(op.category as ProductCategory)
          ? (op.category as ProductCategory)
          : inferCategory(productName);
        const configDefaultPayment = config.defaultPaymentMethod || 'Efectivo';
        const rawTextoCrudo = String(op.textoCrudo || deterministic.cleanedText).trim();
        const explicitPayment = detectExplicitPaymentMethod(
          op.textoCrudo || deterministic.cleanedText
        );
        const llmPayment = VALID_PAYMENTS.includes(op.paymentMethod as PaymentMethod)
          ? (op.paymentMethod as PaymentMethod)
          : null;
        let paymentMethod: PaymentMethod;
        let paymentMethodInferred = false;
        if (tipo === 'fiado') {
          paymentMethod = 'Fiado';
        } else if (explicitPayment) {
          paymentMethod = explicitPayment;
        } else if (llmPayment && llmPayment !== 'Efectivo') {
          paymentMethod = llmPayment;
        } else {
          paymentMethod = configDefaultPayment;
          paymentMethodInferred = true;
        }
        if (tipo !== 'fiado' && paymentMethod === 'Fiado') {
          paymentMethod = configDefaultPayment;
          paymentMethodInferred = true;
        }
        const rawQuantity = parseGroqNumber(op.quantity);
        let quantity = Number.isFinite(rawQuantity) && rawQuantity > 0
          ? Math.round(rawQuantity * 1000) / 1000
          : 1;
        const parsedUnit = parseGroqNumber(op.unitPrice);
        const parsedTotal = parseGroqNumber(op.totalAmount);
        let unitPrice =
          tipo === 'prestamo_envases' || tipo === 'devolucion_envases'
            ? 0
            : Math.max(
                0,
                parsedUnit > 0
                  ? parsedUnit
                  : parsedTotal > 0 && quantity > 0
                  ? Math.round((parsedTotal / quantity) * 100) / 100
                  : 0
              );

        // Safety guard: never allow raw gram counts (>= 50g) to multiply a total portion price
        if (
          quantity >= 50 &&
          /\b\d+\s*(?:g|gr|grs|gramos?)\b/i.test(rawTextoCrudo) &&
          unitPrice >= 100
        ) {
          const gramTag = `(${quantity} g)`;
          if (!productName.toLowerCase().includes(`${quantity}`)) {
            productName = `${productName} ${gramTag}`;
          }
          quantity = 1;
        }

        let faltantes = Array.isArray(op.faltantes)
          ? op.faltantes.map(String)
          : [];
        if (unitPrice > 0) {
          faltantes = faltantes.filter((f) => f !== 'monto');
        } else if (
          tipo !== 'prestamo_envases' &&
          tipo !== 'devolucion_envases' &&
          tipo !== 'compra' &&
          !faltantes.includes('monto')
        ) {
          faltantes.push('monto');
        }
        if (
          (tipo === 'fiado' || tipo === 'cobro_fiado' || tipo === 'prestamo_envases') &&
          !op.clienteDictado &&
          !faltantes.includes('cliente')
        ) {
          faltantes.push('cliente');
        }
        const clienteDictado = op.clienteDictado
          ? normalizeClientDictated(String(op.clienteDictado))
          : undefined;
        const confianzaRaw =
          typeof op.confianza === 'number' ? op.confianza : faltantes.length > 0 ? 0.6 : 0.92;
        const confianza = Math.min(1, Math.max(0.1, Math.round(confianzaRaw * 100) / 100));

        return {
          tempId: `op_${Date.now()}_${idx}`,
          tipo,
          textoCrudo: rawTextoCrudo,
          productName,
          category,
          quantity,
          unitPrice,
          totalAmount: Math.round(quantity * unitPrice * 100) / 100,
          paymentMethod,
          ...(paymentMethodInferred ? { paymentMethodInferred: true } : {}),
          ...(clienteDictado
            ? {
                clienteDictado,
                clienteClave: normalizeClientKey(clienteDictado),
              }
            : {}),
          ...(op.proveedor ? { proveedor: String(op.proveedor).trim() } : {}),
          ...(op.comprobante ? { comprobante: String(op.comprobante).trim() } : {}),
          ...(op.envaseTipo ? { envaseTipo: String(op.envaseTipo).trim() } : {}),
          confianza,
          faltantes,
        };
      });

    if (normalized.length === 0) {
      return {
        cleanedText: deterministic.cleanedText,
        operations: deterministic.operations,
        engine: 'deterministic_parser',
      };
    }

    // Per-item recovery: if GPT-OSS dropped a price that the deterministic parser
    // extracted reliably for the corresponding item, repair it automatically so
    // valid dictated prices are never silently lost.
    if (normalized.length === deterministic.operations.length) {
      for (let i = 0; i < normalized.length; i++) {
        const gOp = normalized[i];
        const lOp = deterministic.operations[i];
        if (
          gOp.unitPrice <= 0 &&
          gOp.tipo !== 'prestamo_envases' &&
          gOp.tipo !== 'devolucion_envases' &&
          gOp.tipo !== 'compra' &&
          lOp.unitPrice > 0
        ) {
          gOp.quantity = lOp.quantity;
          gOp.unitPrice = lOp.unitPrice;
          gOp.totalAmount = lOp.totalAmount;
          gOp.faltantes = gOp.faltantes.filter((f) => f !== 'monto');
          gOp.confianza = Math.max(gOp.confianza, lOp.confianza);
        }
      }
    } else if (
      normalized.length === 1 &&
      normalized[0].unitPrice <= 0 &&
      normalized[0].tipo !== 'prestamo_envases' &&
      normalized[0].tipo !== 'devolucion_envases' &&
      normalized[0].tipo !== 'compra' &&
      deterministic.operations.length === 1 &&
      deterministic.operations[0].unitPrice > 0
    ) {
      return {
        cleanedText: deterministic.cleanedText,
        operations: deterministic.operations,
        engine: 'deterministic_parser',
      };
    }

    return {
      cleanedText: deterministic.cleanedText,
      operations: normalized,
      engine: 'groq_llama',
    };
  } catch {
    return {
      cleanedText: deterministic.cleanedText,
      operations: deterministic.operations,
      engine: 'deterministic_parser',
    };
  }
}

export { structuredOpToParsedDraft };

export async function parseSalesWithGroqOrLocal(
  transcript: string,
  config: KioscoVoiceConfig = DEFAULT_KIOSCO_VOICE_CONFIG,
  apiKey?: string
): Promise<{
  items: ParsedSaleDraft[];
  engine: 'groq_llama' | 'local_parser';
}> {
  const clean = transcript.trim();
  if (!clean) {
    return { items: [], engine: 'local_parser' };
  }

  const structured = await extractStructuredOperations(clean, config, apiKey);
  if (structured.operations.length > 0) {
    return {
      items: structured.operations.map(structuredOpToParsedDraft),
      engine: structured.engine === 'groq_llama' ? 'groq_llama' : 'local_parser',
    };
  }

  return {
    items: parseSaleTranscript(clean, { defaultPaymentMethod: config.defaultPaymentMethod }),
    engine: 'local_parser',
  };
}

export async function generateBusinessAssistantReply(params: {
  question: string;
  context: BusinessAssistantContext;
  history?: BotChatMessage[];
  apiKey?: string;
}): Promise<{ reply: string; engine: 'groq' | 'local' }> {
  const cleanQuestion = params.question.trim();
  const localReply = answerBusinessQuestionLocally(cleanQuestion, params.context);
  const trimmedKey = params.apiKey?.trim();
  if (!trimmedKey || !cleanQuestion) {
    return { reply: localReply, engine: 'local' };
  }

  try {
    const recentHistory = (params.history || []).slice(-6).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 500),
    }));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(`${GROQ_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: GROQ_CHAT_MODEL,
          temperature: 0.2,
          max_tokens: 320,
          messages: [
            {
              role: 'system',
              content: [
                'Sos el asistente comercial inteligente de TuKiosco para un kiosco/despensa argentino. Respondé en español rioplatense claro, directo y amable (voseo).',
                'Usá EXCLUSIVAMENTE los datos reales del comercio detallados abajo. Nunca inventes cifras, productos ni saldos.',
                'Respondé en 2 a 4 oraciones cortas como máximo, con montos en formato argentino ($ 1.234).',
                '',
                'DATOS ACTUALES DEL COMERCIO:',
                formatAssistantContextForPrompt(params.context),
              ].join('\n'),
            },
            ...recentHistory,
            {
              role: 'user',
              content: cleanQuestion,
            },
          ],
        }),
      });

      if (!response.ok) {
        return { reply: localReply, engine: 'local' };
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) {
        return { reply: localReply, engine: 'local' };
      }
      return { reply: text, engine: 'groq' };
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return { reply: localReply, engine: 'local' };
  }
}

