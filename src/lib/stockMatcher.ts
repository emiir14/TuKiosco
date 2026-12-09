import type { SaleItem, StockItem } from '../types';

const FILLER_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'un',
  'una',
  'unos',
  'unas',
  'con',
  'sin',
  'para',
  'por',
  'y',
  'en',
  'a',
  'al',
  'botella',
  'botellas',
  'lata',
  'latas',
  'paquete',
  'paquetes',
  'caja',
  'cajas',
  'bolsa',
  'bolsas',
  'atado',
  'atados',
  'unidad',
  'unidades',
]);

function stripDiacritics(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Normaliza tamaños y expresiones comunes en Argentina para poder comparar
 * lo que se dicta en el mostrador contra el catálogo de stock:
 *   "una coca de litro y medio" -> tokens con "coca", "1.5l"
 *   "Coca Cola 1.5L"            -> tokens con "coca", "cola", "1.5l"
 *   "Salame (700 g)"            -> tokens con "salame" (sin peso del tag)
 */
export function normalizeStockSearchText(raw: string): {
  cleanText: string;
  tokens: string[];
  sizes: string[];
} {
  let text = stripDiacritics(raw);
  // Quitamos tags de gramaje tipo "(700 g)" o "(1.5 kg)" porque el stock se llama "Salame", no "Salame (700 g)"
  text = text.replace(/\(\s*\d+(?:[.,]\d+)?\s*(?:g|gr|grs|gramos?|kg|kilos?)\s*\)/gi, ' ');

  // Estandarizamos expresiones de volumen/capacidad en español rioplatense
  text = text
    .replace(/\b(?:dos\s+)?2\s*litros?\s*y\s*cuarto\b|\bdos\s*litros?\s*y\s*cuarto\b|\b2[.,]25\s*(?:l|lt|lts|litros?)?\b/g, ' 2.25l ')
    .replace(/\b(?:un\s+|1\s+)?litros?\s*y\s*medio\b|\b1[.,]5\s*(?:l|lt|lts|litros?)\b|\b1[.,]5l\b|\b1500\s*(?:ml|cc)\b/g, ' 1.5l ')
    .replace(/\bmedio\s*litro\b|\b0[.,]5\s*(?:l|lt|lts|litros?)\b|\b500\s*(?:ml|cc)\b/g, ' 500ml ')
    .replace(/\bun\s*litro\b|\b1\s*(?:l|lt|lts|litro)\b|\b1000\s*(?:ml|cc)\b/g, ' 1l ')
    .replace(/\b(?:dos|2)\s*litros?\b|\b2\s*(?:l|lt|lts)\b/g, ' 2l ')
    .replace(/\b(?:tres|3)\s*litros?\b|\b3\s*(?:l|lt|lts)\b/g, ' 3l ')
    .replace(/\b(\d+)\s*(?:ml|cc)\b/g, ' $1ml ')
    .replace(/\b(\d+)\s*(?:g|gr|grs|gramos?)\b/g, ' $1g ')
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?|kilogramos?)\b/g, (_, num: string) => ` ${num.replace(',', '.')}kg `);

  text = text.replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const rawTokens = text.split(' ').filter(Boolean);
  const sizes: string[] = [];
  const tokens: string[] = [];

  for (let tok of rawTokens) {
    if (/^\d+(?:\.\d+)?(?:l|ml|g|kg)$/.test(tok)) {
      sizes.push(tok);
      tokens.push(tok);
      continue;
    }
    if (FILLER_WORDS.has(tok)) continue;
    // Singularización suave para palabras largas
    if (tok.length > 4 && tok.endsWith('es') && !/(?:es)$/.test(tok.slice(0, -2))) {
      tok = tok.slice(0, -2);
    } else if (tok.length > 4 && tok.endsWith('s')) {
      tok = tok.slice(0, -1);
    }
    if (tok.length >= 2) {
      tokens.push(tok);
    }
  }

  return {
    cleanText: tokens.join(' '),
    tokens: Array.from(new Set(tokens)),
    sizes: Array.from(new Set(sizes)),
  };
}

function scoreCandidate(
  query: ReturnType<typeof normalizeStockSearchText>,
  candidateRaw: string
): number {
  const cand = normalizeStockSearchText(candidateRaw);
  if (query.tokens.length === 0 || cand.tokens.length === 0) return 0;

  if (query.cleanText === cand.cleanText) {
    return 100;
  }

  // Si ambos especifican un tamaño (ej: 1.5l vs 500ml) y NO coinciden, descartar fuerte
  if (query.sizes.length > 0 && cand.sizes.length > 0) {
    const anySizeMatch = query.sizes.some((s) => cand.sizes.includes(s));
    if (!anySizeMatch) {
      return 0;
    }
  }

  const candSet = new Set(cand.tokens);
  const queryNonSize = query.tokens.filter((t) => !query.sizes.includes(t));
  const candNonSize = cand.tokens.filter((t) => !cand.sizes.includes(t));

  let overlap = 0;
  for (const t of query.tokens) {
    if (candSet.has(t)) {
      overlap += query.sizes.includes(t) ? 1.4 : 1;
    } else if (
      t.length >= 4 &&
      cand.tokens.some((ct) => ct.startsWith(t) || t.startsWith(ct))
    ) {
      overlap += 0.7;
    }
  }

  // Al menos 1 palabra clave no-tamaño debe coincidir
  const hasKeywordMatch = queryNonSize.some(
    (qt) =>
      candNonSize.includes(qt) ||
      (qt.length >= 4 && candNonSize.some((ct) => ct.startsWith(qt) || qt.startsWith(ct)))
  );
  if (!hasKeywordMatch) return 0;

  const totalWeight = Math.max(query.tokens.length, cand.tokens.length);
  let score = (overlap / totalWeight) * 85;

  // Bonus si coinciden todos los tamaños dictados y los del candidato
  if (query.sizes.length > 0 && cand.sizes.some((s) => query.sizes.includes(s))) {
    score += 12;
  } else if (query.sizes.length > 0 && cand.sizes.length === 0) {
    // Si dictó tamaño específico ("1.5l") pero el producto genérico no lo tiene, penalizamos levemente
    score -= 12;
  } else if (query.sizes.length === 0 && cand.sizes.length > 0) {
    score -= 6;
  }

  return Math.max(0, Math.min(99, score));
}

export function findBestStockMatch(
  productName: string,
  stockItems: StockItem[]
): { item: StockItem; score: number } | null {
  if (!productName.trim() || stockItems.length === 0) return null;
  const query = normalizeStockSearchText(productName);
  if (query.tokens.length === 0) return null;

  let best: { item: StockItem; score: number } | null = null;

  for (const item of stockItems) {
    const candidates = [item.name, ...(item.aliases || [])];
    let itemBestScore = 0;
    for (const cand of candidates) {
      const s = scoreCandidate(query, cand);
      if (s > itemBestScore) itemBestScore = s;
    }
    if (itemBestScore >= 42 && (!best || itemBestScore > best.score)) {
      best = { item, score: itemBestScore };
    }
  }

  return best;
}

/**
 * Calcula cuánto debe restarse (-) o sumarse (+) del StockItem dado un SaleItem.
 * - 'sale' resta del stock
 * - 'compra' suma al stock (reposición a proveedor)
 * - otros tipos (expense, cobro_fiado, envase_cliente, devolucion_envases) no modifican stock
 */
export function computeStockDeltaForSale(
  saleItem: Pick<SaleItem, 'productName' | 'quantity' | 'entryType'>,
  stockItem: Pick<StockItem, 'unit'>
): number {
  const entryType = saleItem.entryType || 'sale';
  if (entryType !== 'sale' && entryType !== 'compra') {
    return 0;
  }

  const sign = entryType === 'compra' ? 1 : -1;
  let units = Number.isFinite(saleItem.quantity) && saleItem.quantity > 0 ? saleItem.quantity : 1;

  // Verificamos si el producto dictado trae gramaje/peso explícito en el nombre (ej: "Salame (700 g)")
  const gramMatch = saleItem.productName.match(/\((\d+(?:[.,]\d+)?)\s*(g|gr|grs|gramos?|kg|kilos?)\)/i);
  if (gramMatch && (stockItem.unit === 'kg' || stockItem.unit === 'g')) {
    const rawVal = Number(gramMatch[1].replace(',', '.'));
    const unitRaw = gramMatch[2].toLowerCase();
    if (Number.isFinite(rawVal) && rawVal > 0) {
      const gramsPerPortion = unitRaw.startsWith('k') ? rawVal * 1000 : rawVal;
      const totalGrams = gramsPerPortion * units;
      units = stockItem.unit === 'kg' ? totalGrams / 1000 : totalGrams;
    }
  } else if (stockItem.unit === 'g' && units > 0 && units <= 25) {
    // Si el producto en stock se controla en gramos y se vendieron kilos (ej. 1.5 kg de pan)
    units = units * 1000;
  }

  const rounded = Math.round(units * 1000) / 1000;
  return sign * rounded;
}
