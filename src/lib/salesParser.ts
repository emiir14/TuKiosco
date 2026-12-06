import type { ParsedSaleDraft, PaymentMethod, ProductCategory } from '../types';

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  quince: 15,
  veinte: 20,
};

export function inferCategory(productName: string): ProductCategory {
  const lower = productName.toLowerCase();
  if (
    /(coca|pepsi|sprite|fanta|agua|gaseosa|cerveza|quilmes|brahma|speed|monster|red bull|jugo|baggio|levite|aquarius|cepita|vino|fernet|soda|energizante|lata)/.test(
      lower
    )
  ) {
    return 'Bebidas';
  }
  if (
    /(alfajor|jorgito|guaymallen|guaymallén|milka|oreo|chicle|beldent|caramelo|gomita|mogul|chocolate|turron|turrón|bon o bon|mantecol|cofler|tita|rhodesia|galletita|sonrisas|chocolinas|obleas|kinder)/.test(
      lower
    )
  ) {
    return 'Golosinas';
  }
  if (
    /(marlboro|philip|lucky|camel|chesterfield|parliament|atado|cigarrillo|pucho|tabaco|encendedor|bic)/.test(
      lower
    )
  ) {
    return 'Cigarrillos';
  }
  if (
    /(lays|doritos|cheetos|pringles|papas|palito|mani|maní|maníes|saladix|rex|kesitas|pochoclo|tutuca|snack|3d)/.test(
      lower
    )
  ) {
    return 'Snacks';
  }
  if (
    /(yerba|azucar|azúcar|cafe|café|te|té|leche|pan|facturas|medialuna|fideo|arroz|aceite|harina|sal|suba|carga|pilas)/.test(
      lower
    )
  ) {
    return 'Almacén';
  }
  return 'Varios';
}

/**
 * Devuelve el medio de pago SOLO si el texto lo menciona explícitamente.
 * Si no se dijo nada, devuelve null para que el llamador aplique el default
 * configurado por el kiosco (y marque la venta como "asumida").
 */
export function detectExplicitPaymentMethod(text: string): PaymentMethod | null {
  const lower = text.toLowerCase();
  if (/(mercado\s*pago|mp\b|qr)/.test(lower)) return 'Mercado Pago';
  if (/(transferencia|transf|alias|cbu|cvu|uala|ualá|brubank|naranja\s*x|modo)/.test(lower)) {
    return 'Transferencia';
  }
  if (/(tarjeta|debito|débito|credito|crédito|posnet)/.test(lower)) return 'Tarjeta';
  if (/(efectivo|cash|billete)/.test(lower)) return 'Efectivo';
  if (/(fiado|fiao|cuenta\s*corriente|anotado)/.test(lower)) return 'Fiado';
  return null;
}

export function detectPaymentMethod(
  text: string,
  fallback: PaymentMethod = 'Efectivo'
): PaymentMethod {
  return detectExplicitPaymentMethod(text) ?? fallback;
}

export function detectExpenseEntry(text: string): boolean {
  const lower = text.toLowerCase();
  return /(?:^|[\s,;])(pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|saque\s+de\s+caja|retiro\s+de\s+caja|caja\s+chica|egreso|gasto\s+de)(?=$|[\s.,;])/i.test(
    lower
  );
}

const CUSTOMER_STOPWORDS = new Set([
  'efectivo',
  'mercado',
  'transferencia',
  'tarjeta',
  'fiado',
  'fiao',
  'pesos',
  'ars',
  'por',
  'en',
  'de',
  'a',
  'con',
  'total',
]);

export function extractFiadoCustomer(text: string): {
  customerName?: string;
  strippedText: string;
} {
  // Match "... fiado a Juan ..." or "... anotado a María Pérez ..."
  const afterFiadoMatch = text.match(
    /\b(?:fiado|fiao|cuenta\s*corriente|anotado)\s+(?:a|para)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúÑñ]+)?)/i
  );
  if (afterFiadoMatch && afterFiadoMatch[1]) {
    const tokens = afterFiadoMatch[1]
      .trim()
      .split(/\s+/)
      .filter((t) => !CUSTOMER_STOPWORDS.has(t.toLowerCase()));
    if (tokens.length > 0) {
      const name = tokens
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
      const toRemove = new RegExp(
        `\\b(?:fiado|fiao|cuenta\\s*corriente|anotado)\\s+(?:a|para)\\s+${tokens.join('\\s+')}`,
        'i'
      );
      return {
        customerName: name,
        strippedText: text.replace(toRemove, ' ').replace(/\s+/g, ' ').trim(),
      };
    }
  }

  // Match "... a Juan fiado"
  const beforeFiadoMatch = text.match(
    /\b(?:a|para)\s+(?:nombre\s+de\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ]+)\s+(?:fiado|fiao|cuenta\s*corriente)\b/i
  );
  if (beforeFiadoMatch && beforeFiadoMatch[1]) {
    const raw = beforeFiadoMatch[1].trim();
    if (!CUSTOMER_STOPWORDS.has(raw.toLowerCase())) {
      const name = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
      return {
        customerName: name,
        strippedText: text
          .replace(beforeFiadoMatch[0], ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      };
    }
  }

  return { strippedText: text };
}

function cleanProductTitle(raw: string): string {
  const stripped = raw
    .replace(/\b(?:en\s+)?efectivo\b/gi, '')
    .replace(/\b(?:con\s+|por\s+)?mercado\s*pago\b/gi, '')
    .replace(/\b(?:por\s+|con\s+)?transferencia\b/gi, '')
    .replace(/\b(?:con\s+)?tarjeta(?:\s+de\s+(?:debito|débito|credito|crédito))?\b/gi, '')
    .replace(/\b(?:debito|débito|credito|crédito|fiado|fiao|cuenta\s*corriente|anotado)\b/gi, '')
    .replace(
      /(?:^|\s)(vendi|vendí|anota|anotá|anotame|registra|registrá|cobré|cobre|cargo|cargá|me llev[oó]|pag[oó]|pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|saque\s+de\s+caja|retiro\s+de\s+caja|egreso|se llev[oó]|fueron|son)(?=$|\s|[.,;])/gi,
      ' '
    )
    .replace(/\b(cada\s+un[ao]|c\/u|cu|pesos|ars|por\s+el\s+total|en\s+total|total)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*(de|del|la|el|las|los|por|con|a|en|para)\s+/i, '')
    .replace(/\s+(por|con|a|de|en|para)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) return 'Producto varios';
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function normalizeNumberTokens(input: string): string {
  // Preserve "cada una" / "cada uno" before number-word conversion
  let out = input
    .replace(/\bcada\s+un[ao]\b/gi, 'c/u')
    .replace(/\$?\b(\d{1,3})\.(\d{3})\b/g, '$1$2');
  // Replace number words when standing as tokens
  out = out.replace(
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte)\b/gi,
    (match) => String(NUMBER_WORDS[match.toLowerCase()] ?? match)
  );
  return out;
}

function parseEnvaseSegment(
  workingSegment: string
): ParsedSaleDraft | null {
  const lower = workingSegment.toLowerCase();
  if (!/\b(envases?|retornables?|caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?)\b/i.test(lower)) {
    return null;
  }

  // Only treat as envase-loan record if it's not a priced drink sale (or explicitly mentions préstamo/me debe/prestado)
  const hasExplicitEnvaseVerb =
    /\b(me\s+debe|nos\s+debe|se\s+llev[oó]|prest[eé]|prestado|pr[eé]stamo)\b/i.test(lower) ||
    !/\$\s*\d+|\ba\s+\d{3,6}\b|\b\d{3,6}\s*(?:pesos|ars)\b/i.test(lower);

  if (!hasExplicitEnvaseVerb) {
    return null;
  }

  // Extract quantity (e.g. "2 envases", "3 cajones", "1 sifón")
  let quantity = 1;
  const qtyBeforeEnvase = workingSegment.match(
    /\b(\d+)\s+(?:envases?|retornables?|caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?|botellas?)\b/i
  );
  if (qtyBeforeEnvase) {
    const n = Number.parseInt(qtyBeforeEnvase[1], 10);
    if (n > 0 && n <= 200) quantity = n;
  }

  // Extract client name
  let partyName: string | undefined;
  const leadingSubject = workingSegment.match(
    /^\s*([A-Za-zÁÉÍÓÚáéíóúÑñ]+(?:\s+(?!me\b|nos\b|se\b)[A-Za-zÁÉÍÓÚáéíóúÑñ]+)?)\s+(?:(?:me\s+|nos\s+)?debe|se\s+llev[oó])\b/i
  );
  if (leadingSubject && leadingSubject[1]) {
    const candidate = leadingSubject[1].trim();
    if (!/^(yo|le|se|el|la|un|una|nos)$/i.test(candidate)) {
      partyName = candidate.replace(/\s+/g, ' ').trim();
    }
  }

  if (!partyName) {
    const toTarget = workingSegment.match(
      /\b(?:a|para)\s+(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ0-9]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]+){0,2}?)(?=\s+(?:por|de|el|en|con|\d+(?:ml|l|lt|lts))|$)/i
    );
    if (toTarget && toTarget[1]) {
      const cleaned = toTarget[1]
        .replace(/\b(?:envases?|retornables?|caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?|botellas?)\b/gi, '')
        .trim();
      if (cleaned) {
        partyName = cleaned.replace(/\s+/g, ' ').trim();
      }
    }
  }

  const sizeMatch = workingSegment.match(/\b(\d+(?:[.,]\d+)?\s*(?:ml|cc|l|lt|lts|litros?))\b/i);
  const isCrate = /\bcaj[oó]n(?:es)?\b/i.test(lower);
  const baseLabel = isCrate ? 'Cajón de envases' : 'Envase retornable';
  const productName = sizeMatch ? `${baseLabel} ${sizeMatch[1].replace(/\s+/g, '')}` : baseLabel;

  return {
    productName,
    category: 'Bebidas',
    quantity,
    unitPrice: 0,
    paymentMethod: 'Efectivo',
    entryType: 'envase_cliente',
    customerName: partyName || 'Cliente sin nombre',
  };
}

export function parseSaleTranscript(
  transcript: string,
  options: { defaultPaymentMethod?: PaymentMethod } = {}
): ParsedSaleDraft[] {
  const cleanInput = transcript.trim();
  if (!cleanInput) return [];

  const fallbackPayment = options.defaultPaymentMethod || 'Efectivo';
  const isGlobalExpense = detectExpenseEntry(cleanInput);
  const explicitGlobalPayment = detectExplicitPaymentMethod(cleanInput);
  const globalPayment = explicitGlobalPayment ?? fallbackPayment;
  const globalFiado = extractFiadoCustomer(cleanInput);
  const normalized = normalizeNumberTokens(cleanInput);

  // Split multi-item utterances on commas, " y ", " + ", or semicolons
  const segments = normalized
    .split(/(?:,|;|\+|\by\b)(?=\s*(?:\d+|[a-záéíóúñ]))/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const items: ParsedSaleDraft[] = [];

  for (const segment of segments) {
    const envaseDraft = parseEnvaseSegment(segment);
    if (envaseDraft) {
      items.push(envaseDraft);
      continue;
    }

    const isSegmentExpense = isGlobalExpense || detectExpenseEntry(segment);
    const segmentFiado = extractFiadoCustomer(segment);
    const workingSegment = segmentFiado.strippedText;

    const explicitSegPayment = detectExplicitPaymentMethod(segment);
    const segmentPayment = explicitSegPayment ?? globalPayment;
    const paymentMethodInferred = !explicitSegPayment && !explicitGlobalPayment;

    const customerName =
      segmentPayment === 'Fiado'
        ? segmentFiado.customerName || globalFiado.customerName
        : undefined;

    // Extract quantity if leading or after filler verb: e.g. "vendi 2 cocas 500ml a 1800"
    const withoutLeadVerbs = workingSegment
      .replace(
        /^\s*(?:vendi|vendí|anota|anotá|anotame|registra|registrá|cobré|cobre|cargo|cargá|pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|saque\s+de\s+caja|retiro\s+de\s+caja|por|de)\s+/i,
        ''
      )
      .trim();

    let quantity = 1;
    let body = withoutLeadVerbs;

    // For expenses like "pagué 15000 de hielo", do NOT treat 15000 as quantity!
    const qtyMatch = !isSegmentExpense
      ? withoutLeadVerbs.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/)
      : null;
    if (qtyMatch) {
      const parsedQty = Number.parseFloat(qtyMatch[1].replace(',', '.'));
      if (parsedQty > 0 && parsedQty <= 10_000) {
        quantity = Math.round(parsedQty * 1000) / 1000;
        body = qtyMatch[2].replace(
          /^(?:kilos?|kilogramos?|kg|litros?|lts?|lt|mililitros?|ml|cc|gramos?|grs?|gr)\s+(?:de\s+)?/i,
          ''
        );
      }
    }

    // Look for price pattern at end or after "a" / "$" / "por"
    const bodyWithoutUnits = body.replace(
      /\b\d+(?:[.,]\d+)?\s*(?:ml|cc|l|lt|lts|litro|litros|g|gr|grs|kg)\b/gi,
      (m) => m.replace(/\s+/g, '')
    );

    const pricePatterns = [
      /(?:\ba\b|\bpor\b|\$)\s*(\d+(?:[.,]\d+)?)\s*(?:pesos|ars|cada\s+un[ao]|c\/u)?/i,
      /^(\d{2,7})\s+(?:de|en|para)\s+.+$/i,
      /\s(\d{2,7})\s*(?:pesos|ars|cada\s+un[ao]|c\/u|en\s+total|total)?\s*(?:efectivo|mercado\s*pago|transferencia|tarjeta|fiado)?$/i,
    ];

    let rawPrice: number | null = null;
    const isExplicitTotal = /\b(en\s+total|por\s+todo|total)\b/i.test(workingSegment);
    const isExplicitPerUnit = /\b(cada\s+un[ao]|c\/u|cu)\b/i.test(workingSegment);
    let productChunk = bodyWithoutUnits;

    for (let pIdx = 0; pIdx < pricePatterns.length; pIdx++) {
      const pattern = pricePatterns[pIdx];
      const m = bodyWithoutUnits.match(pattern);
      if (m && m[1]) {
        const candidate = Number.parseFloat(m[1].replace(',', '.'));
        if (!Number.isNaN(candidate) && candidate >= 10) {
          rawPrice = candidate;
          if (pIdx === 1) {
            productChunk = bodyWithoutUnits.replace(m[1], ' ').trim();
          } else {
            productChunk = bodyWithoutUnits.replace(m[0], ' ').trim();
          }
          break;
        }
      }
    }

    if (rawPrice === null) {
      const nums = [...bodyWithoutUnits.matchAll(/(?:^|\s)(\d{2,7})(?=\s|$)/g)];
      if (nums.length > 0) {
        const lastMatch = nums[nums.length - 1];
        rawPrice = Number.parseFloat(lastMatch[1]);
        productChunk = bodyWithoutUnits.replace(lastMatch[0], ' ').trim();
      } else {
        rawPrice = 0;
      }
    }

    let unitPrice = rawPrice;
    if (isExplicitTotal && !isExplicitPerUnit && quantity > 1 && rawPrice > 0) {
      unitPrice = Math.round((rawPrice / quantity) * 100) / 100;
    }

    // If global fiado had "a Juan" at the end of an earlier/last segment, strip it if still present
    if (customerName) {
      productChunk = extractFiadoCustomer(productChunk).strippedText;
      productChunk = productChunk.replace(
        new RegExp(`\\b(?:a|para)\\s+${customerName}\\b`, 'i'),
        ' '
      );
    }

    let productName = cleanProductTitle(productChunk);
    if (isSegmentExpense && productName === 'Producto varios') {
      productName = 'Gasto de caja chica';
    }
    if (productName === 'Producto varios' && unitPrice === 0) {
      continue;
    }

    const forcedFallback = isSegmentExpense && segmentPayment === 'Fiado';
    items.push({
      productName,
      category: isSegmentExpense ? 'Varios' : inferCategory(productName),
      quantity,
      unitPrice,
      paymentMethod: forcedFallback ? fallbackPayment : segmentPayment,
      ...((paymentMethodInferred || forcedFallback) ? { paymentMethodInferred: true } : {}),
      entryType: isSegmentExpense ? 'expense' : 'sale',
      ...(customerName ? { customerName } : {}),
    });
  }

  return items;
}
