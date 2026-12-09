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
    /(yerba|azucar|azúcar|cafe|café|te|té|leche|pan|facturas|medialuna|fideo|arroz|aceite|harina|sal\b|salame|jam[oó]n|queso|fiambre|mortadela|paleta|bondiola|panceta|sube|carga|pilas)/.test(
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

export const SHARED_MEASURE_UNIT =
  '(?:kilos?|kilogramos?|kg|litros?|lts?|lt|mililitros?|ml|cc|gramos?|grs?|gr|g|docenas?|unidades?|u|botellas?|paquetes?|cajas?|cajones?|bolsas?|sobres?|latas?|frascos?|metros?|m)';

export function roundQty3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Normalizes Argentine/US thousands separators ("2.500", "$1,800", "15,000")
 * and decimal commas ("2,25", "1,5") safely into dot-decimal numeric tokens.
 */
export function normalizeNumericSeparators(rawText: string): string {
  let text = rawText;
  // Repeatedly collapse exact 3-digit thousand groups ("1.500", "$1,800", "1.200.000")
  while (/(\$?\b\d{1,3})[.,](\d{3})(?!\d)/.test(text)) {
    text = text.replace(/(\$?\b\d{1,3})[.,](\d{3})(?!\d)/g, '$1$2');
  }
  // Convert remaining 1-2 decimal commas ("2,25", "1,5") to decimal dots
  text = text.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
  return text;
}

/**
 * Merges mixed digit + "mil" / "lucas" spoken phrases after Spanish word-numbers
 * are converted (e.g., "15 mil" -> "15000", "2 mil 500" -> "2500", "mil 500" -> "1500").
 */
export function mergeMixedThousandsTokens(input: string): string {
  return input
    .replace(/\b(\d+(?:\.\d+)?)\s+mil(?:\s+([1-9]\d{2}|[1-9]0))?\b/gi, (_, numStr, sub) => {
      const base = Math.round(Number(numStr) * 1000);
      const extra = sub ? Number(sub) : 0;
      return String(base + extra);
    })
    .replace(/\bmil\s+([1-9]\d{2}|[1-9]0)\b/gi, (_, sub) => String(1000 + Number(sub)))
    .replace(/\b(\d+(?:\.\d+)?)\s+lucas?\b/gi, (_, numStr) =>
      String(Math.round(Number(numStr) * 1000))
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeFractionalQuantities(input: string): string {
  let text = input;
  const num = '(\\d+(?:\\.\\d+)?)';
  const unit = SHARED_MEASURE_UNIT;

  // Slash fractions: 1/2, 1/4, 3/4.
  text = text.replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (match, a, b) => {
    const denominator = Number(b);
    if (!denominator) return match;
    return String(roundQty3(Number(a) / denominator));
  });

  // N unit y M cuartos -> N + M * 0.25 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+(\\d+)\\s+cuartos?\\b`, 'gi'),
    (_m, n, u, q) => `${roundQty3(Number(n) + Number(q) * 0.25)} ${u}`
  );

  // N unit y tres cuartos -> N.75 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+tres\\s+cuartos?\\b`, 'gi'),
    (_m, n, u) => `${roundQty3(Number(n) + 0.75)} ${u}`
  );

  // N unit y cuarto -> N.25 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+cuartos?\\b`, 'gi'),
    (_m, n, u) => `${roundQty3(Number(n) + 0.25)} ${u}`
  );

  // N unit y medio/media -> N.5 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+(?:medio|media)\\b`, 'gi'),
    (_m, n, u) => `${roundQty3(Number(n) + 0.5)} ${u}`
  );

  // N y medio/media unit -> N.5 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+y\\s+(?:medio|media)\\s+(${unit})\\b`, 'gi'),
    (_m, n, u) => `${roundQty3(Number(n) + 0.5)} ${u}`
  );

  // N cuartos de unit -> N * 0.25 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+cuartos?\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, n, u) => `${roundQty3(Number(n) * 0.25)} ${u}`
  );

  // tres cuartos de unit -> 0.75 unit
  text = text.replace(
    new RegExp(`\\btres\\s+cuartos?\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, u) => `0.75 ${u}`
  );

  // un/medio cuarto de unit -> 0.25 unit
  text = text.replace(
    new RegExp(`\\b(?:un|una|1|medio|media)\\s+cuarto\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, u) => `0.25 ${u}`
  );

  // unit y medio/media (without explicit number) -> 1.5 unit
  text = text.replace(
    new RegExp(`\\b(${unit})\\s+y\\s+(?:medio|media)\\b`, 'gi'),
    (_m, u) => `1.5 ${u}`
  );

  // medio/media unit -> 0.5 unit
  text = text.replace(
    new RegExp(`\\b(?:medio|media)\\s+(${unit})\\b`, 'gi'),
    (_m, u) => `0.5 ${u}`
  );

  return text;
}

export interface WeightAndPriceExtraction {
  quantity: number;
  unitPrice: number;
  productBody: string;
}

/**
 * Extracts quantity, weighed gram/kilo expressions ("700 gramos de salame a 5600",
 * "un kilo y medio de pan", "salame 700 gramos 5600"), and price robustly from a
 * normalized sale/fiado segment.
 */
export function extractWeightedSaleFields(
  workingSegment: string,
  options: { allowPriceMatch?: boolean; envaseRatios?: { cajon: number; pack: number; docena: number } } = {}
): WeightAndPriceExtraction {
  const allowPriceMatch = options.allowPriceMatch ?? true;
  const ratios = options.envaseRatios ?? { cajon: 12, pack: 6, docena: 12 };

  let body = workingSegment.trim();
  let quantity = 1;
  let weightKind: 'gram' | 'kilo' | null = null;
  let gramAmount = 0;
  let weightLabelSuffix = '';

  const perKiloRate = /\b(?:el\s+kilo|el\s+kg|por\s+kilo|cada\s+kilo|por\s+kg|x\s*kg)\b/i.test(body);
  const per100gRate = /\b(?:los\s+100|cada\s+100)\b/i.test(body);
  const perUnitExplicit = /\b(?:cada\s+un[ao]|c\/u|cu)\b/i.test(body) || perKiloRate;
  const explicitTotalPhrase =
    /\b(?:en\s+total|por\s+todo|total)\b/i.test(body) ||
    /\bpor\s+\$?\s*\d+(?:\.\d+)?(?:\s*(?:pesos|ars))?\b/i.test(body);

  // 1a. Pack/box quantity at start: "2 pack de cerveza"
  const qtyPackMatch = body.match(
    /^(\d+(?:\.\d+)?)\s+(pack|six|caj[oó]n(?:es)?|docenas?)\s+(?:de\s+)?(.+)$/i
  );
  // 1b. Leading gram expression: "700 gramos de salame ..."
  const leadingGramMatch = !qtyPackMatch
    ? body.match(/^(\d+(?:\.\d+)?)\s*(gramos?|grs?|gr|g)\b\s*(?:de\s+)?(.+)$/i)
    : null;
  // 1c. Leading kg expression: "1.5 kilo de pan ..." / "0.5 kg de queso ..."
  const leadingKgMatch = !qtyPackMatch && !leadingGramMatch
    ? body.match(/^(\d+(?:\.\d+)?)\s*(kilos?|kilogramos?|kg)\b\s*(?:de\s+)?(.+)$/i)
    : null;
  // 1d. Explicit count words: "2 unidades de alfajor" -> qty 2, "alfajor"
  // Packaging nouns like "paquete de Lays" or "botella de agua" stay part of productName.
  const leadingUnitMatch = !qtyPackMatch && !leadingGramMatch && !leadingKgMatch
    ? body.match(/^(\d+(?:\.\d+)?)\s*(?:unidades?|u)\s+(?:de\s+)?(.+)$/i)
    : null;
  const leadingSimpleMatch = !qtyPackMatch && !leadingGramMatch && !leadingKgMatch && !leadingUnitMatch
    ? body.match(/^(\d+(?:\.\d+)?)\s+(.+)$/)
    : null;

  if (qtyPackMatch) {
    const baseQty = Math.max(0.001, Number(qtyPackMatch[1]));
    const unitWord = qtyPackMatch[2].toLowerCase();
    const ratioKey =
      unitWord.startsWith('pack') || unitWord === 'six'
        ? 'pack'
        : unitWord.startsWith('doc')
        ? 'docena'
        : 'cajon';
    const unitsPerPack = ratios[ratioKey] || 1;
    quantity = roundQty3(baseQty);
    body = `${qtyPackMatch[2]} de ${qtyPackMatch[3]} (x${unitsPerPack} u.)`;
  } else if (leadingGramMatch) {
    const gVal = Number(leadingGramMatch[1]);
    if (gVal > 0 && gVal <= 50_000) {
      weightKind = 'gram';
      gramAmount = gVal;
      if (perKiloRate) {
        quantity = roundQty3(gVal / 1000);
        weightLabelSuffix = ' (kg)';
      } else {
        quantity = 1;
        weightLabelSuffix = ` (${gVal} g)`;
      }
      body = leadingGramMatch[3].trim();
    }
  } else if (leadingKgMatch) {
    const kgVal = Number(leadingKgMatch[1]);
    if (kgVal > 0 && kgVal <= 1000) {
      weightKind = 'kilo';
      quantity = roundQty3(kgVal);
      body = leadingKgMatch[3].trim();
    }
  } else if (leadingUnitMatch) {
    const candidateQty = Number(leadingUnitMatch[1]);
    if (candidateQty > 0 && candidateQty <= 10_000) {
      quantity = roundQty3(candidateQty);
      body = leadingUnitMatch[2].trim();
    }
  } else if (leadingSimpleMatch) {
    const firstWordAfter = leadingSimpleMatch[2].split(/\s+/)[0]?.toLowerCase() || '';
    const isLeadingPriceBeforePreposition = /^(?:pesos|ars|de|en|para)$/i.test(firstWordAfter);
    const candidateQty = Number(leadingSimpleMatch[1]);
    if (!isLeadingPriceBeforePreposition && candidateQty > 0 && candidateQty <= 200) {
      quantity = roundQty3(candidateQty);
      body = leadingSimpleMatch[2].trim();
    }
  }

  // Also detect middle/trailing grams: "salame 700 gramos a 5600" or "jamón 250 gr"
  if (!weightKind) {
    const inlineGramMatch = body.match(/\b(\d+(?:\.\d+)?)\s*(gramos?|grs?|gr)\b/i);
    if (inlineGramMatch) {
      const gVal = Number(inlineGramMatch[1]);
      if (gVal > 0 && gVal <= 50_000) {
        weightKind = 'gram';
        gramAmount = gVal;
        if (perKiloRate) {
          quantity = roundQty3(gVal / 1000);
          weightLabelSuffix = ' (kg)';
        } else {
          quantity = 1;
          weightLabelSuffix = ` (${gVal} g)`;
        }
        body = body.replace(inlineGramMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Detect middle/trailing explicit kilo weight when not preceded by "de ": "pan 1.5 kilo 3000"
  if (!weightKind && quantity === 1) {
    const inlineKgMatch = body.match(/(?<!\bde\s)\b(\d+(?:\.\d+)?)\s*(kilos?|kilogramos?|kg)\b/i);
    if (inlineKgMatch) {
      const kgVal = Number(inlineKgMatch[1]);
      if (kgVal > 0 && kgVal <= 1000) {
        weightKind = 'kilo';
        quantity = roundQty3(kgVal);
        body = body.replace(inlineKgMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Protect remaining size specs like "500ml", "2.25 litros", "500 gr" before price extraction
  const sizeProtected = body.replace(
    /\b(\d+(?:\.\d+)?)\s*(ml|cc|l|lt|lts|litros?|gramos?|grs?|gr|kg|kilos?|kilogramos?)\b/gi,
    '$1$2'
  );

  // Extract price robustly across multiple real-world orderings
  let rawPrice = 0;
  let productBody = sizeProtected;

  if (allowPriceMatch) {
    const explicitCandidates: Array<{ match: RegExpMatchArray; val: number; replaceFull: boolean }> = [];

    const tryPattern = (rx: RegExp, replaceFull = true) => {
      const m = sizeProtected.match(rx);
      if (m?.[1]) {
        const v = Number(m[1]);
        if (Number.isFinite(v) && v >= 10) {
          explicitCandidates.push({ match: m, val: v, replaceFull });
        }
      }
    };

    // Priority 1: currency signs / explicit pesos / explicit pricing verbs & connectors
    tryPattern(/\$\s*(\d+(?:\.\d+)?)\s*(?:pesos|ars)?/i, true);
    tryPattern(/(\d+(?:\.\d+)?)\s*\$/i, true);
    tryPattern(/(\d+(?:\.\d+)?)\s*(?:pesos|ars)\b/i, true);
    tryPattern(
      /(?:\ba\b|\bpor\b|\bsale\b|\bsalen\b|\bcuesta\b|\bcuestan\b|\bvale\b|\bvalen\b|\bson\b|\bfueron\b)\s*\$?\s*(\d+(?:\.\d+)?)\b/i,
      true
    );
    tryPattern(/^(\d{2,7}(?:\.\d+)?)\s+(?:de|en|para)\s+.+$/i, false);

    if (explicitCandidates.length > 0) {
      const picked = explicitCandidates[0];
      rawPrice = picked.val;
      productBody = picked.replaceFull
        ? sizeProtected.replace(picked.match[0], ' ')
        : sizeProtected.replace(picked.match[1], ' ');
    } else {
      // Priority 2: any standalone number >= 10 NOT preceded by "de " (avoids "Coca de 500" = $500)
      const allNums = [...sizeProtected.matchAll(/\b(\d+(?:\.\d+)?)\b/g)];
      const filteredNums = allNums.filter((m) => {
        const val = Number(m[1]);
        if (!Number.isFinite(val) || val < 10) return false;
        const idx = m.index ?? 0;
        const before = sizeProtected.slice(Math.max(0, idx - 6), idx);
        if (/\bde\s+$/i.test(before)) return false;
        return true;
      });
      if (filteredNums.length > 0) {
        const last = filteredNums[filteredNums.length - 1];
        rawPrice = Number(last[1]);
        const idx = last.index ?? 0;
        productBody =
          sizeProtected.slice(0, idx) + ' ' + sizeProtected.slice(idx + last[0].length);
      }
    }
  }

  let unitPrice = rawPrice;
  if (rawPrice > 0) {
    if (weightKind === 'gram') {
      if (per100gRate && gramAmount > 0) {
        unitPrice = Math.round((gramAmount / 100) * rawPrice * 100) / 100;
      } else {
        // Both "700g a 5600" (quantity=1, total=5600) and "700g a 8000 el kilo" (quantity=0.7, unitPrice=8000, total=5600) work directly!
        unitPrice = rawPrice;
      }
    } else if (
      weightKind === 'kilo' &&
      quantity > 0 &&
      !perUnitExplicit &&
      (explicitTotalPhrase || !Number.isInteger(quantity))
    ) {
      // Fractional weights like "un kilo y medio de pan 3000" or "por 3000" represent the weighed total at the scale
      unitPrice = Math.round((rawPrice / quantity) * 100) / 100;
    } else if (explicitTotalPhrase && !perUnitExplicit && quantity > 1) {
      unitPrice = Math.round((rawPrice / quantity) * 100) / 100;
    }
  }

  // Strip lingering pricing rate phrases ("el kilo", "por kilo", "cada 100") cleanly from product text
  productBody = productBody
    .replace(/\b(?:el\s+kilo|el\s+kg|por\s+kilo|cada\s+kilo|por\s+kg|los\s+100(?:\s+grs?|\s+gramos?)?|cada\s+100(?:\s+grs?|\s+gramos?)?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (weightLabelSuffix) {
    const cleanBase = productBody.replace(/^\s*(?:de|del|un|una)\s+/i, '').trim() || 'Producto por peso';
    productBody = `${cleanBase}${weightLabelSuffix}`;
  } else if (weightKind === 'kilo' && productBody && !/\(\s*kg\s*\)/i.test(productBody)) {
    const cleanBase = productBody.replace(/^\s*(?:de|del|un|una)\s+/i, '').trim();
    if (cleanBase && !perKiloRate && !/\bkg\b|\bkilo/i.test(cleanBase)) {
      productBody = cleanBase;
    }
  }

  return {
    quantity,
    unitPrice,
    productBody,
  };
}

function cleanProductTitle(raw: string): string {
  const stripped = raw
    .replace(/\b(?:en\s+)?efectivo\b/gi, '')
    .replace(/\b(?:con\s+|por\s+|en\s+)?mercado\s*pago\b/gi, '')
    .replace(/\b(?:por\s+|con\s+|en\s+)?transferencia\b/gi, '')
    .replace(/\b(?:con\s+|en\s+|por\s+)?tarjeta(?:\s+de\s+(?:debito|débito|credito|crédito))?\b/gi, '')
    .replace(/\b(?:con\s+|en\s+|por\s+)?qr\b/gi, '')
    .replace(/\b(?:debito|débito|credito|crédito|fiado|fiao|cuenta\s*corriente|anotado)\b/gi, '')
    .replace(
      /(?:^|\s)(vendi|vendí|anota|anotá|anotame|registra|registrá|cobré|cobre|cargo|cargá|me llev[oó]|pag[oó]|pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|saque\s+de\s+caja|retiro\s+de\s+caja|egreso|se llev[oó]|fueron|son|sale|salen|cuesta|cuestan|vale|valen)(?=$|\s|[.,;])/gi,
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
  let out = normalizeNumericSeparators(input).replace(/\bcada\s+un[ao]\b/gi, 'c/u');
  // Replace number words when standing as tokens
  out = out.replace(
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte)\b/gi,
    (match) => String(NUMBER_WORDS[match.toLowerCase()] ?? match)
  );
  out = mergeMixedThousandsTokens(out);
  return normalizeFractionalQuantities(out);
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

    const withoutLeadVerbs = workingSegment
      .replace(
        /^\s*(?:vendi|vendí|anota|anotá|anotame|registra|registrá|cobré|cobre|cargo|cargá|pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|saque\s+de\s+caja|retiro\s+de\s+caja|por|de)\s+/i,
        ''
      )
      .trim();

    let quantity = 1;
    let unitPrice = 0;
    let productChunk = withoutLeadVerbs;

    if (isSegmentExpense) {
      const nums = [...withoutLeadVerbs.matchAll(/\b(\d+(?:\.\d+)?)\b/g)]
        .map((m) => Number(m[1]))
        .filter((n) => !Number.isNaN(n) && n >= 10);
      unitPrice = nums.length > 0 ? nums[nums.length - 1] : 0;
      productChunk = withoutLeadVerbs
        .replace(unitPrice > 0 ? new RegExp(`\\b${unitPrice}\\b`, 'g') : /$^/, ' ')
        .trim();
    } else {
      const extracted = extractWeightedSaleFields(withoutLeadVerbs);
      quantity = extracted.quantity;
      unitPrice = extracted.unitPrice;
      productChunk = extracted.productBody;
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
