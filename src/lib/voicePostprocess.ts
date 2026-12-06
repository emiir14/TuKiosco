import type {
  EnvaseRatiosConfig,
  KioscoVoiceConfig,
  ParsedSaleDraft,
  PaymentMethod,
  StructuredVoiceOperation,
  VoiceGlossaryEntry,
  VoiceOperationType,
} from '../types';
import { detectExplicitPaymentMethod, inferCategory } from './salesParser';

export const DEFAULT_ENVASE_RATIOS: EnvaseRatiosConfig = {
  cajon: 12,
  pack: 6,
  docena: 12,
  botellon: 1,
  canasta: 12,
  sifon: 1,
};

export const DEFAULT_GLOSSARY_ENTRIES: VoiceGlossaryEntry[] = [
  { id: 'gl-1', heard: 'coquita', normalized: 'Coca Cola' },
  { id: 'gl-2', heard: 'guayma', normalized: 'Guaymallén' },
  { id: 'gl-3', heard: 'belden', normalized: 'Beldent' },
];

export const DEFAULT_KIOSCO_VOICE_CONFIG: KioscoVoiceConfig = {
  currency: 'ARS',
  envaseRatios: { ...DEFAULT_ENVASE_RATIOS },
  glossary: [...DEFAULT_GLOSSARY_ENTRIES],
  audioRetentionDays: 30,
  dailyBudgetUsd: 1.5,
  monthlyBudgetUsd: 20,
  defaultPaymentMethod: 'Efectivo',
};

export const FIXED_KIOSCO_WHISPER_PROMPT =
  'Venta en un kiosco argentino. Fiados, envases retornables y pagos a proveedores: dos Coca de 2,25, un cajón de cerveza, un pack de galletitas, fiado a la señora Marta, quince mil al proveedor de lácteos, devolución de cuatro cajones, el vuelto.';

export function buildWhisperPrompt(
  topProducts: string[] = [],
  rollingTail: string = ''
): string {
  const parts: string[] = [FIXED_KIOSCO_WHISPER_PROMPT];
  const cleanProducts = topProducts
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 40);

  if (cleanProducts.length > 0) {
    const productsBlock = ` Productos del local: ${cleanProducts.join(', ')}.`;
    if (parts[0].length + productsBlock.length <= 720) {
      parts.push(productsBlock);
    } else {
      // Fit as many top products as cleanly stay under budget
      let acc = ' Productos: ';
      for (const prod of cleanProducts) {
        if (parts[0].length + acc.length + prod.length + 2 > 720) break;
        acc += (acc.endsWith(': ') ? '' : ', ') + prod;
      }
      parts.push(`${acc}.`);
    }
  }

  let combined = parts.join('');
  const cleanTail = rollingTail.trim().replace(/\s+/g, ' ');
  if (cleanTail) {
    const remaining = 890 - combined.length;
    if (remaining > 30) {
      const clippedTail = cleanTail.slice(-Math.min(cleanTail.length, remaining - 2));
      combined = `${combined} ${clippedTail}`;
    }
  }

  return combined.slice(0, 900);
}

export function normalizeClientDictated(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeClientKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

export function findSimilarFiadoCustomer(
  dictatedName: string,
  existingCustomers: Array<{ customerKey: string; customerName: string }>
): string | null {
  const targetKey = normalizeClientKey(dictatedName);
  if (!targetKey || targetKey.length < 2) return null;

  for (const existing of existingCustomers) {
    const candidateKey = normalizeClientKey(existing.customerName || existing.customerKey);
    if (!candidateKey || candidateKey === targetKey) continue;

    // Prefix / token match e.g. "marta" vs "marta (vecina)" or "martaa"
    const targetFirst = targetKey.split(' ')[0];
    const candidateFirst = candidateKey.split(' ')[0];
    if (
      targetFirst.length >= 3 &&
      candidateFirst.length >= 3 &&
      (candidateFirst.startsWith(targetFirst) ||
        targetFirst.startsWith(candidateFirst) ||
        levenshteinDistance(targetFirst, candidateFirst) <= 1)
    ) {
      return existing.customerName;
    }

    if (
      Math.min(targetKey.length, candidateKey.length) >= 4 &&
      levenshteinDistance(targetKey, candidateKey) <= 2
    ) {
      return existing.customerName;
    }
  }

  return null;
}

const HALLUCINATION_PATTERNS: RegExp[] = [
  /gracias\s+por\s+ver\s+(?:el|este)\s+v[ií]deo[!.]*/gi,
  /suscr[ií]b(?:ete|anse|ite)(?:\s+al\s+canal)?[!.]*/gi,
  /subt[ií]tulos\s+(?:realizados|hechos)?\s*por\s+[^\n.!?]+[!.]*/gi,
  /amara\.org/gi,
  /m[uú]sica\s+de\s+fondo/gi,
  /aplauso[s]?/gi,
  /dale\s+(?:a\s+)?like[!.]*/gi,
  /nos\s+vemos\s+en\s+el\s+pr[oó]ximo\s+v[ií]deo[!.]*/gi,
];

export function filterWhisperHallucinations(rawText: string): string {
  let out = rawText.trim();
  if (!out) return '';

  for (const rx of HALLUCINATION_PATTERNS) {
    out = out.replace(rx, ' ');
  }

  // Collapse repeated-word hallucination loops ("coca coca coca coca" -> "coca")
  out = out.replace(
    /\b([A-Za-zÁÉÍÓÚáéíóúÑñ0-9]{2,})(?:\s+\1\b){3,}/gi,
    '$1'
  );

  // Deduplicate consecutive identical sentences / phrases
  const rawSentences = out
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const deduped: string[] = [];
  for (const s of rawSentences) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.toLowerCase() === s.toLowerCase()) continue;
    deduped.push(s);
  }

  out = deduped.join(' ').replace(/\s+/g, ' ').trim();
  return out;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyDomainGlossary(
  text: string,
  glossary: VoiceGlossaryEntry[] = []
): string {
  if (!text || glossary.length === 0) return text;
  let result = text;
  for (const entry of glossary) {
    const heard = entry.heard.trim();
    const normalized = entry.normalized.trim();
    if (!heard || !normalized) continue;
    // Skip very short 1-char terms to prevent corrupting normal words
    if (heard.length < 2) continue;
    const rx = new RegExp(
      `(?<![A-Za-zÁÉÍÓÚáéíóúÑñ0-9])${escapeRegExp(heard)}(?![A-Za-zÁÉÍÓÚáéíóúÑñ0-9])`,
      'gi'
    );
    result = result.replace(rx, normalized);
  }
  return result.replace(/\s+/g, ' ').trim();
}

const SPANISH_UNITS: Record<string, number> = {
  cero: 0,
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
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  dieciséis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiuno: 21,
  veintiun: 21,
  veintiún: 21,
  veintidos: 22,
  veintidós: 22,
  veintitres: 23,
  veintitrés: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintiséis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
};

const SPANISH_TENS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const SPANISH_HUNDREDS: Record<string, number> = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  doscientas: 200,
  trescientos: 300,
  trescientas: 300,
  cuatrocientos: 400,
  cuatrocientas: 400,
  quinientos: 500,
  quinientas: 500,
  seiscientos: 600,
  seiscientas: 600,
  setecientos: 700,
  setecientas: 700,
  ochocientos: 800,
  ochocientas: 800,
  novecientos: 900,
  novecientas: 900,
};

function isNumberWordToken(tok: string): boolean {
  const t = tok.toLowerCase();
  return (
    t in SPANISH_UNITS ||
    t in SPANISH_TENS ||
    t in SPANISH_HUNDREDS ||
    t === 'mil' ||
    t === 'luca' ||
    t === 'lucas' ||
    t === 'y'
  );
}

function parseSpanishNumberSequence(tokens: string[]): number | null {
  if (tokens.length === 0) return null;
  let total = 0;
  let current = 0;
  let hasNumericValue = false;

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i].toLowerCase();
    if (raw === 'y') {
      // Allow "treinta y cinco", "dos lucas y media"
      const next = tokens[i + 1]?.toLowerCase();
      if ((next === 'media' || next === 'medio') && total >= 1000) {
        total += 500;
        i++;
        continue;
      }
      continue;
    }
    if (raw in SPANISH_HUNDREDS) {
      current += SPANISH_HUNDREDS[raw];
      hasNumericValue = true;
    } else if (raw in SPANISH_TENS) {
      current += SPANISH_TENS[raw];
      hasNumericValue = true;
    } else if (raw in SPANISH_UNITS) {
      current += SPANISH_UNITS[raw];
      hasNumericValue = true;
    } else if (raw === 'mil') {
      const mult = current === 0 ? 1 : current;
      total += mult * 1000;
      current = 0;
      hasNumericValue = true;
    } else if (raw === 'luca' || raw === 'lucas') {
      const mult = current === 0 ? 1 : current;
      total += mult * 1000;
      current = 0;
      hasNumericValue = true;
    } else {
      return null;
    }
  }

  return hasNumericValue ? total + current : null;
}

export interface NormalizedVoiceTextResult {
  normalizedText: string;
  ambiguousTokens: string[];
}

export function normalizeArgentineNumbersAndUnits(
  rawText: string
): NormalizedVoiceTextResult {
  const ambiguousTokens: string[] = [];
  const ambiguousMatches = rawText.matchAll(
    /\b(milqui|unos?\s+(?:[a-záéíóúñ]+|\d+)|como\s+\d+|ponele\s+\d+|aprox(?:imadamente)?\s+\d+|m[aá]s\s+o\s+menos\s+\d+)\b/gi
  );
  for (const m of ambiguousMatches) {
    if (m[0]) ambiguousTokens.push(m[0].trim());
  }

  // Convert Argentine thousands separator ("2.500" -> "2500", "$15.000" -> "$15000")
  // and Argentine decimal comma ("2,25" -> "2.25", "2,5" -> "2.5")
  let text = rawText
    .replace(/(\$?\b\d{1,3})\.(\d{3})\b/g, '$1$2')
    .replace(/(\d),(\d{1,2})\b/g, '$1.$2');

  // Tokenize preserving whitespace/punctuation carefully to replace multi-word Spanish numbers
  const words = text.split(/(\s+)/);
  const out: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const token = words[i];
    if (/^\s+$/.test(token) || !token) {
      out.push(token);
      continue;
    }

    // Separate trailing punctuation
    const punctMatch = token.match(/^([^.,;!?]+)([.,;!?]*)$/);
    const wordCore = punctMatch ? punctMatch[1] : token;
    const trailingPunct = punctMatch ? punctMatch[2] : '';

    if (isNumberWordToken(wordCore) && wordCore.toLowerCase() !== 'y') {
      // Collect contiguous number sequence across spaces (up to 6 word tokens)
      const seqWords: string[] = [wordCore];
      let endIdx = i;
      let lastPunct = trailingPunct;

      if (!trailingPunct) {
        let j = i + 1;
        while (j + 1 < words.length && seqWords.length < 7) {
          const ws = words[j];
          const nextTok = words[j + 1];
          if (!/^\s+$/.test(ws) || !nextTok) break;
          const nextPunct = nextTok.match(/^([^.,;!?]+)([.,;!?]*)$/);
          const nextCore = nextPunct ? nextPunct[1] : nextTok;
          const nextLow = nextCore.toLowerCase();

          // Special handle "y media"/"y medio" right after luca/lucas/mil
          const prevLow = seqWords[seqWords.length - 1].toLowerCase();
          if (
            nextLow === 'y' &&
            (prevLow === 'luca' || prevLow === 'lucas' || prevLow === 'mil' || prevLow in SPANISH_TENS)
          ) {
            const afterY = words[j + 3]?.replace(/[.,;!?]*$/, '').toLowerCase();
            if (afterY && (isNumberWordToken(afterY) || afterY === 'media' || afterY === 'medio')) {
              seqWords.push(nextCore);
              j += 2;
              continue;
            }
            break;
          }
          if (
            (nextLow === 'media' || nextLow === 'medio') &&
            seqWords[seqWords.length - 1].toLowerCase() === 'y'
          ) {
            seqWords.push(nextCore);
            endIdx = j + 1;
            lastPunct = nextPunct ? nextPunct[2] : '';
            if (lastPunct) break;
            j += 2;
            continue;
          }
          if (!isNumberWordToken(nextCore)) break;
          // Don't swallow trailing "un/una" when it starts the next item ("quince mil un alfajor")
          if (
            (prevLow === 'mil' || prevLow === 'luca' || prevLow === 'lucas') &&
            (nextLow === 'un' || nextLow === 'una')
          ) {
            break;
          }
          seqWords.push(nextCore);
          endIdx = j + 1;
          lastPunct = nextPunct ? nextPunct[2] : '';
          if (lastPunct) break;
          j += 2;
        }
      }

      // Drop trailing dangling "y"
      if (seqWords.length > 1 && seqWords[seqWords.length - 1].toLowerCase() === 'y') {
        seqWords.pop();
        endIdx -= 2;
      }

      const parsedNum = parseSpanishNumberSequence(seqWords);
      if (parsedNum !== null) {
        // Keep natural "a 1" vs "a $1" untouched — just emit numeric token
        out.push(`${parsedNum}${lastPunct}`);
        i = endIdx;
        continue;
      }
    }

    out.push(token);
  }

  // Handle "2 lucas" / "1.5 lucas" (number followed by luca/lucas)
  let merged = out
    .join('')
    .replace(/\b(\d+(?:\.\d+)?)\s+lucas?\b/gi, (_, numStr) =>
      String(Math.round(Number(numStr) * 1000))
    )
    .replace(/\s+/g, ' ')
    .trim();

  return {
    normalizedText: merged,
    ambiguousTokens,
  };
}

const MEASURE_UNIT =
  '(?:kilos?|kilogramos?|kg|litros?|lts?|lt|mililitros?|ml|cc|gramos?|grs?|gr|docenas?|unidades?|u|botellas?|paquetes?|cajas?|cajones?|bolsas?|sobres?|latas?|frascos?|metros?|m)';

function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Converts spoken fractional quantities ("kilo y medio", "medio kilo",
 * "tres cuartos de kilo", "1/2 kg", "1 kilo y cuarto") into decimal
 * numbers so the segment splitter and the quantity extractor can handle
 * them without breaking the phrase at the "y".
 */
export function normalizeFractionalQuantities(input: string): string {
  let text = input;
  const num = '(\\d+(?:\\.\\d+)?)';
  const unit = MEASURE_UNIT;

  // Slash fractions: 1/2, 1/4, 3/4.
  text = text.replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (match, a, b) => {
    const denominator = Number(b);
    if (!denominator) return match;
    return String(roundQuantity(Number(a) / denominator));
  });

  // N unit y M cuartos -> N + M * 0.25 unit (after Spanish numbers were
  // normalized, "tres" may already be "3").
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+(\\d+)\\s+cuartos?\\b`, 'gi'),
    (_m, n, u, q) => `${roundQuantity(Number(n) + Number(q) * 0.25)} ${u}`
  );

  // N unit y tres cuartos -> N.75 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+tres\\s+cuartos?\\b`, 'gi'),
    (_m, n, u) => `${roundQuantity(Number(n) + 0.75)} ${u}`
  );

  // N unit y cuarto -> N.25 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+cuartos?\\b`, 'gi'),
    (_m, n, u) => `${roundQuantity(Number(n) + 0.25)} ${u}`
  );

  // N unit y medio/media -> N.5 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+(${unit})\\s+y\\s+(?:medio|media)\\b`, 'gi'),
    (_m, n, u) => `${roundQuantity(Number(n) + 0.5)} ${u}`
  );

  // N y medio/media unit -> N.5 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+y\\s+(?:medio|media)\\s+(${unit})\\b`, 'gi'),
    (_m, n, u) => `${roundQuantity(Number(n) + 0.5)} ${u}`
  );

  // N cuartos de unit -> N * 0.25 unit
  text = text.replace(
    new RegExp(`\\b${num}\\s+cuartos?\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, n, u) => `${roundQuantity(Number(n) * 0.25)} ${u}`
  );

  // tres cuartos de unit -> 0.75 unit (when the number was not normalized yet)
  text = text.replace(
    new RegExp(`\\btres\\s+cuartos?\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, u) => `0.75 ${u}`
  );

  // un/medio cuarto de unit -> 0.25 unit
  text = text.replace(
    new RegExp(`\\b(?:un|una|medio|media)\\s+cuarto\\s+(?:de\\s+)?(${unit})\\b`, 'gi'),
    (_m, u) => `0.25 ${u}`
  );

  // unit y medio/media (without an explicit number) -> 1.5 unit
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

export function mergeChunkTranscripts(
  chunks: Array<{ text: string; durationSec: number }>
): string {
  let merged = '';
  for (const chunk of chunks) {
    const clean = chunk.text.trim();
    if (!clean) continue;
    if (!merged) {
      merged = clean;
      continue;
    }
    // Check 1-3 overlapping words at seam
    const prevWords = merged.split(/\s+/);
    const nextWords = clean.split(/\s+/);
    let overlap = 0;
    for (let k = Math.min(3, prevWords.length, nextWords.length); k >= 1; k--) {
      const a = prevWords
        .slice(-k)
        .map((w) => w.toLowerCase().replace(/[.,!?]/g, ''))
        .join(' ');
      const b = nextWords
        .slice(0, k)
        .map((w) => w.toLowerCase().replace(/[.,!?]/g, ''))
        .join(' ');
      if (a === b) {
        overlap = k;
        break;
      }
    }
    merged = `${merged} ${nextWords.slice(overlap).join(' ')}`.trim();
  }
  return merged;
}

function extractComprobante(text: string): {
  comprobante?: string;
  strippedText: string;
} {
  const match = text.match(
    /\b(?:factura|fc|remito|nro\.?|n[úu]mero|comprobante)\s*(?:n[°ºo.]?\s*)?([A-Za-z]?-?\d{2,12}(?:-\d{1,8})?)\b/i
  );
  if (!match) return { strippedText: text };
  const label = /\bremito\b/i.test(match[0]) ? `Remito ${match[1]}` : `Factura ${match[1]}`;
  return {
    comprobante: label,
    strippedText: text.replace(match[0], ' ').replace(/\s+/g, ' ').trim(),
  };
}

function extractCustomerFromPhrase(phrase: string): string | undefined {
  // Patterns: "fiado a Marta", "fiado a la señora Marta", "cobrale a Marta", "Marta me pagó", "Marta devolvió", "a Juan"
  const m1 = phrase.match(
    /\b(?:fiado|fiao|cobrale|cobrarle|cobr[eé]|prestamo|pr[eé]stamo|prest[eé]|anot[aá](?:le)?)\s+(?:a\s+)?(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+|do[ñn]a\s+|don\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ]+(?:\s+(?!del?\b|el\b|la\b|en\b|por\b|un\b|una\b|\d)[A-Za-zÁÉÍÓÚáéíóúÑñ]+)?)/i
  );
  if (m1?.[1]) {
    const raw = normalizeClientDictated(m1[1]);
    if (!/^(fiado|efectivo|pesos|cajon|envase)$/i.test(raw)) return raw;
  }

  const mLeading = phrase.match(
    /^\s*(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+|do[ñn]a\s+|don\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ]+(?:\s+(?!me\b|se\b|devolvi[oó]\b|pag[oó]\b)[A-Za-zÁÉÍÓÚáéíóúÑñ]+)?)\s+(?:me\s+debe|se\s+llev[oó]|devolvi[oó]|me\s+pag[oó]|pag[oó])\b/i
  );
  if (mLeading?.[1]) {
    return normalizeClientDictated(mLeading[1]);
  }

  const mDe = phrase.match(
    /\b(?:de|a|para)\s+(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ]+)\b(?=\s+(?:del\s+fiado|\d+|envases?|caj[oó]n(?:es)?|$))/i
  );
  if (mDe?.[1] && !/^(caja|local|efectivo|lácteos|bebidas)$/i.test(mDe[1])) {
    return normalizeClientDictated(mDe[1]);
  }

  return undefined;
}

function detectOperationType(
  segment: string,
  inheritedOp?: VoiceOperationType
): VoiceOperationType {
  const lower = segment.toLowerCase();

  // 1. Devolución de envases
  if (
    /(?:^|[^\p{L}])(devolvi[oó]|devoluci[oó]n|devolvieron|trajo|me\s+trajo)(?=$|[^\p{L}])/iu.test(
      lower
    ) &&
    /(?:^|[^\p{L}])(envases?|retornables?|caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?|botellas?)(?=$|[^\p{L}])/iu.test(
      lower
    )
  ) {
    return 'devolucion_envases';
  }
  if (
    /(?:^|[^\p{L}])devoluci[oó]n\s+de\s+\d+/iu.test(lower) &&
    /(?:^|[^\p{L}])(caj[oó]n(?:es)?|envases?|sif[oó]n(?:es)?)/iu.test(lower)
  ) {
    return 'devolucion_envases';
  }

  // 2. Préstamo de envases (ONLY client loans)
  if (
    /(?:^|[^\p{L}])(me\s+debe|se\s+llev[oó]|prest[eé]|prest[oó]|pr[eé]stamo|prestado)(?=$|[^\p{L}])/iu.test(
      lower
    ) &&
    /(?:^|[^\p{L}])(envases?|retornables?|caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?|botellas?)(?=$|[^\p{L}])/iu.test(
      lower
    )
  ) {
    return 'prestamo_envases';
  }

  // 3. Cobro de fiado
  if (
    /(?:^|[^\p{L}])(cobrale|cobrarle|me\s+pag[oó]|sald[oó]|pag[oó]\s+el\s+fiado|del\s+fiado|de\s+su\s+cuenta)(?=$|[^\p{L}])/iu.test(
      lower
    )
  ) {
    return 'cobro_fiado';
  }

  // 4. Compra / recepción con remito
  if (
    /(?:^|[^\p{L}])(recib[ií]\s+mercader[ií]a|recepci[oó]n|baj[oó]\s+mercader[ií]a|compra\s+con\s+remito)(?=$|[^\p{L}])/iu.test(
      lower
    ) ||
    (/\bremito\b/i.test(lower) && !/(?:^|[^\p{L}])pagu[eé](?=$|[^\p{L}])/iu.test(lower))
  ) {
    return 'compra';
  }

  // 5. Pago a proveedor
  if (
    /\b(proveedor|distribuidora|reparto|repartidor|preventista|mayorista)\b/i.test(lower) &&
    /(?:^|[^\p{L}\p{N}])(pagu[eé]|pague|abon[eé]|le\s+di|entregu[eé]|factura|remito|\d{3,})(?=$|[^\p{L}\p{N}])/iu.test(
      lower
    )
  ) {
    return 'pago_proveedor';
  }

  // 6. Gasto suelto
  if (
    /(?:^|[^\p{L}])(pagu[eé]|pague|gast[eé]|gaste|saqu[eé]\s+de\s+caja|caja\s+chica|gasto\s+suelto)(?=$|[^\p{L}])/iu.test(
      lower
    )
  ) {
    return 'gasto';
  }

  // 7. Fiado
  if (/(?:^|[^\p{L}])(fiado|fiao|cuenta\s*corriente|anot[aá]le|anotado)(?=$|[^\p{L}])/iu.test(lower)) {
    return 'fiado';
  }

  if (inheritedOp === 'fiado' && !/\b(efectivo|mercado\s*pago|mp|transferencia|tarjeta|qr)\b/i.test(lower)) {
    return 'fiado';
  }

  return 'venta';
}

function splitMultiOperations(normalizedText: string): string[] {
  // Don't break "fiado a Marta, dos Coca de 2.25 y un pack de galletitas" if the comma simply separates header from item list
  let prepared = normalizedText.replace(
    /(\bfiado\s+(?:a|para)\s+(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+)?[A-Za-zÁÉÍÓÚáéíóúÑñ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúÑñ]+)?)\s*,\s*/gi,
    '$1 '
  );

  // If the entire phrase starts with "fiado a X ..." and has no other verb/payment trigger after commas/"y", keep "fiado a X" context cleanly
  const rawParts = prepared
    // Don't split decimal quantities like "1.5" or "0.75".
    .split(/(?:\.(?!\d)|;|\+|\s+y\s+|\s*,\s*)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return rawParts;
}

export function parseVoiceTextToStructuredOperations(
  rawText: string,
  config: KioscoVoiceConfig = DEFAULT_KIOSCO_VOICE_CONFIG
): {
  cleanedText: string;
  operations: StructuredVoiceOperation[];
} {
  const withoutHallucinations = filterWhisperHallucinations(rawText);
  if (!withoutHallucinations) {
    return { cleanedText: '', operations: [] };
  }

  const withGlossary = applyDomainGlossary(withoutHallucinations, config.glossary);
  const { normalizedText: numbersNormalized, ambiguousTokens } =
    normalizeArgentineNumbersAndUnits(withGlossary);
  const normalizedText = normalizeFractionalQuantities(numbersNormalized);

  const rawSegments = splitMultiOperations(normalizedText);
  const explicitGlobalPayment = detectExplicitPaymentMethod(normalizedText);
  const defaultPaymentMethod = config.defaultPaymentMethod || 'Efectivo';
  const globalHasFiado = /\b(fiado|fiao|cuenta\s*corriente)\b/i.test(normalizedText);
  const globalCustomer = globalHasFiado
    ? extractCustomerFromPhrase(normalizedText)
    : undefined;

  const operations: StructuredVoiceOperation[] = [];
  let lastOpType: VoiceOperationType | undefined;
  let lastCustomer: string | undefined = globalCustomer;

  rawSegments.forEach((segment, idx) => {
    const tipo = detectOperationType(segment, lastOpType === 'fiado' ? 'fiado' : undefined);
    lastOpType = tipo;

    const { comprobante, strippedText } = extractComprobante(segment);
    const explicitLocalPayment = detectExplicitPaymentMethod(strippedText);
    const inheritedGlobalPayment = tipo === 'venta' ? explicitGlobalPayment : null;
    const explicitPayment = explicitLocalPayment ?? inheritedGlobalPayment;
    let paymentMethod: PaymentMethod =
      tipo === 'fiado' ? 'Fiado' : explicitPayment ?? defaultPaymentMethod;
    let paymentMethodInferred = tipo !== 'fiado' && !explicitPayment;
    if (tipo !== 'fiado' && paymentMethod === 'Fiado') {
      paymentMethod = defaultPaymentMethod;
      paymentMethodInferred = true;
    }

    let extractedCustomer = extractCustomerFromPhrase(strippedText);
    if (!extractedCustomer && (tipo === 'fiado' || tipo === 'cobro_fiado' || tipo === 'prestamo_envases')) {
      extractedCustomer = lastCustomer;
    }
    if (extractedCustomer) lastCustomer = extractedCustomer;

    const hasAmbiguous = ambiguousTokens.some((tok) =>
      withGlossary.toLowerCase().includes(tok.toLowerCase())
    );

    const faltantes: string[] = [];

    // 1. Envase operations (Préstamo / Devolución — SOLO clientes)
    if (tipo === 'prestamo_envases' || tipo === 'devolucion_envases') {
      const unitMatch = strippedText.match(
        /\b(\d+)\s+(caj[oó]n(?:es)?|canastas?|botell[oó]n(?:es)?|sif[oó]n(?:es)?|envases?|retornables?|botellas?)\b/i
      );
      const quantity = unitMatch ? Math.max(1, Number.parseInt(unitMatch[1], 10)) : 1;
      const rawUnit = (unitMatch?.[2] || 'envase').toLowerCase();
      const envaseTipo = rawUnit.startsWith('caj')
        ? 'Cajón'
        : rawUnit.startsWith('canast')
        ? 'Canasta'
        : rawUnit.startsWith('botell')
        ? 'Botellón'
        : rawUnit.startsWith('sif')
        ? 'Sifón'
        : 'Envase retornable';

      if (!unitMatch) faltantes.push('cantidad');
      if (tipo === 'prestamo_envases' && !extractedCustomer) {
        faltantes.push('cliente');
      }

      const sizeMatch = strippedText.match(/\b(\d+(?:\.\d+)?\s*(?:ml|cc|l|lt|lts|litros?))\b/i);
      const productName = sizeMatch
        ? `${envaseTipo} ${sizeMatch[1].replace(/\s+/g, '')}`
        : `${envaseTipo}`;

      const clienteDictado = extractedCustomer
        ? normalizeClientDictated(extractedCustomer)
        : undefined;

      operations.push({
        tempId: `op_${Date.now()}_${idx}`,
        tipo,
        textoCrudo: segment,
        productName,
        category: 'Bebidas',
        quantity,
        unitPrice: 0,
        totalAmount: 0,
        paymentMethod: 'Efectivo',
        ...(clienteDictado
          ? {
              clienteDictado,
              clienteClave: normalizeClientKey(clienteDictado),
            }
          : {}),
        envaseTipo,
        confianza: faltantes.length > 0 ? 0.62 : 0.9,
        faltantes,
      });
      return;
    }

    // 2. Cobro de fiado
    if (tipo === 'cobro_fiado') {
      const nums = [...strippedText.matchAll(/\b(\d+(?:\.\d+)?)\b/g)]
        .map((m) => Number(m[1]))
        .filter((n) => !Number.isNaN(n) && n >= 10);
      const amount = !hasAmbiguous && nums.length > 0 ? nums[nums.length - 1] : 0;
      if (amount <= 0) faltantes.push('monto');
      if (!extractedCustomer) faltantes.push('cliente');

      const clienteDictado = extractedCustomer
        ? normalizeClientDictated(extractedCustomer)
        : undefined;

      operations.push({
        tempId: `op_${Date.now()}_${idx}`,
        tipo: 'cobro_fiado',
        textoCrudo: segment,
        productName: `Cobro de fiado${clienteDictado ? ` · ${clienteDictado}` : ''}`,
        category: 'Varios',
        quantity: 1,
        unitPrice: amount,
        totalAmount: amount,
        paymentMethod,
        ...(paymentMethodInferred ? { paymentMethodInferred: true } : {}),
        ...(clienteDictado
          ? {
              clienteDictado,
              clienteClave: normalizeClientKey(clienteDictado),
            }
          : {}),
        confianza: faltantes.length > 0 ? 0.58 : 0.92,
        faltantes,
      });
      return;
    }

    // 3. Pago a proveedor / Compra con remito / Gasto suelto
    if (tipo === 'pago_proveedor' || tipo === 'compra' || tipo === 'gasto') {
      const nums = [...strippedText.matchAll(/\b(\d+(?:\.\d+)?)\b/g)]
        .map((m) => Number(m[1]))
        .filter((n) => !Number.isNaN(n) && n >= 10);
      const amount = !hasAmbiguous && nums.length > 0 ? nums[nums.length - 1] : 0;
      if (amount <= 0 && tipo !== 'compra') faltantes.push('monto');

      const provMatch = strippedText.match(
        /\b(?:al\s+proveedor(?:\s+de)?|a\s+la\s+distribuidora|a\s+distribuidora|al\s+reparto(?:\s+de)?|a|de)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ0-9]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]+){0,2})/i
      );
      const proveedor =
        provMatch?.[1] && !/^(efectivo|caja|transferencia)$/i.test(provMatch[1])
          ? normalizeClientDictated(provMatch[1])
          : undefined;

      if (tipo === 'pago_proveedor' && !proveedor) {
        faltantes.push('proveedor');
      }

      const cleanedDesc = strippedText
        .replace(/\b(?:le\s+)?(?:pagu[eé]|pague|gast[eé]|gaste|recib[ií]|compra|en\s+efectivo|por\s+transferencia|mercado\s*pago|pesos|ars)\b/gi, '')
        .replace(amount > 0 ? new RegExp(`\\b${amount}\\b`, 'g') : /$^/, '')
        .replace(/^\s*(?:de|al?|para)\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();

      const title =
        tipo === 'pago_proveedor'
          ? `Proveedor: ${proveedor || cleanedDesc || 'Pago a proveedor'}`
          : tipo === 'compra'
          ? `Recepción: ${cleanedDesc || proveedor || 'Mercadería'}`
          : cleanedDesc
          ? cleanedDesc.charAt(0).toUpperCase() + cleanedDesc.slice(1)
          : 'Gasto de caja chica';

      operations.push({
        tempId: `op_${Date.now()}_${idx}`,
        tipo,
        textoCrudo: segment,
        productName: title,
        category: inferCategory(title),
        quantity: 1,
        unitPrice: amount,
        totalAmount: amount,
        paymentMethod,
        ...(paymentMethodInferred ? { paymentMethodInferred: true } : {}),
        ...(proveedor ? { proveedor } : {}),
        ...(comprobante ? { comprobante } : {}),
        confianza: faltantes.length > 0 ? 0.62 : 0.9,
        faltantes,
      });
      return;
    }

    // 4. Venta or Fiado
    let working = strippedText
      .replace(
        /\b(?:fiado|fiao|cuenta\s*corriente|anot[aá](?:le)?)\s+(?:a|para)\s+(?:la\s+se[ñn]ora\s+|el\s+se[ñn]or\s+|do[ñn]a\s+|don\s+)?[A-Za-zÁÉÍÓÚáéíóúÑñ]+/gi,
        ' '
      )
      .replace(
        /(?<![\p{L}])(?:venta\s+de|vend[ií]|anot[aá](?:me|melo|le)?|registr[aá](?:me)?|carg[aá](?:me)?|agreg[aá](?:me)?)(?![\p{L}])/giu,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    // Protect sizes like "2.25", "500ml", "1.5L" before searching prices/qty
    const sizeProtected = working.replace(
      /\b(\d+(?:\.\d+)?)\s*(ml|cc|l|lt|lts|litros?|gr?|kg)\b/gi,
      '$1$2'
    );

    let quantity = 1;
    let body = sizeProtected;
    const qtyPackMatch = sizeProtected.match(
      /^(\d+(?:\.\d+)?)\s+(pack|six|caj[oó]n(?:es)?|docenas?)\s+(?:de\s+)?(.+)$/i
    );
    const qtyUnitMatch = sizeProtected.match(
      new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${MEASURE_UNIT})\\s+(?:de\\s+)?(.+)$`, 'i')
    );
    const qtySimpleMatch = sizeProtected.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);

    if (qtyPackMatch) {
      const baseQty = Math.max(0.001, Number(qtyPackMatch[1]));
      const unitWord = qtyPackMatch[2].toLowerCase();
      const ratioKey = unitWord.startsWith('pack') || unitWord === 'six'
        ? 'pack'
        : unitWord.startsWith('doc')
        ? 'docena'
        : 'cajon';
      const unitsPerPack = config.envaseRatios[ratioKey] || 1;
      quantity = roundQuantity(baseQty);
      body = `${qtyPackMatch[2]} de ${qtyPackMatch[3]} (x${unitsPerPack} u.)`;
    } else if (qtyUnitMatch) {
      const candidateQty = Number(qtyUnitMatch[1]);
      if (candidateQty > 0 && candidateQty <= 10_000) {
        quantity = roundQuantity(candidateQty);
        body = qtyUnitMatch[3];
      }
    } else if (qtySimpleMatch) {
      const candidateQty = Number(qtySimpleMatch[1]);
      if (candidateQty > 0 && candidateQty <= 200) {
        quantity = roundQuantity(candidateQty);
        body = qtySimpleMatch[2];
      }
    }

    // Find price (not confusing 2.25 bottle size unless it's >= 10)
    const priceMatch =
      body.match(/(?:\ba\b|\bpor\b|\$)\s*(\d+(?:\.\d+)?)\b/i) ||
      body.match(/\s(\d{2,7})\s*(?:pesos|ars|cada\s+un[ao]|c\/u|en\s+total|total)?\s*(?:efectivo|mercado\s*pago|mp|qr|transferencia|tarjeta|fiado)?$/i);

    let unitPrice = 0;
    let prodText = body;
    if (!hasAmbiguous && priceMatch?.[1]) {
      const parsedVal = Number(priceMatch[1]);
      if (!Number.isNaN(parsedVal) && parsedVal >= 10) {
        const isTotal = /\b(en\s+total|por\s+todo|total)\b/i.test(body);
        unitPrice =
          isTotal && quantity > 1
            ? Math.round((parsedVal / quantity) * 100) / 100
            : parsedVal;
        prodText = body.replace(priceMatch[0], ' ');
      }
    }

    // If product has "de 2.25" or similar bottle size remaining cleanly keep it
    prodText = prodText
      .replace(/\b(?:en\s+)?(?:efectivo|mercado\s*pago|mp|qr|transferencia|tarjeta|debito|credito|fiado)\b/gi, '')
      .replace(/\b(?:cada\s+un[ao]|c\/u|pesos|ars)\b/gi, '')
      .replace(/^\s*(?:un|una|unos|unas|de)\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!prodText) return;

    const productName = prodText.charAt(0).toUpperCase() + prodText.slice(1);
    if (unitPrice <= 0) faltantes.push('monto');
    if (tipo === 'fiado' && !extractedCustomer) faltantes.push('cliente');

    const clienteDictado =
      tipo === 'fiado' && extractedCustomer
        ? normalizeClientDictated(extractedCustomer)
        : undefined;

    operations.push({
      tempId: `op_${Date.now()}_${idx}`,
      tipo,
      textoCrudo: segment,
      productName,
      category: inferCategory(productName),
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
      confianza:
        faltantes.length > 0 ? 0.6 : hasAmbiguous ? 0.55 : 0.92,
      faltantes,
    });
  });

  return {
    cleanedText: normalizedText,
    operations,
  };
}

export function structuredOpToParsedDraft(op: StructuredVoiceOperation): ParsedSaleDraft {
  const entryType =
    op.tipo === 'prestamo_envases'
      ? 'envase_cliente'
      : op.tipo === 'devolucion_envases'
      ? 'devolucion_envases'
      : op.tipo === 'cobro_fiado'
      ? 'cobro_fiado'
      : op.tipo === 'compra'
      ? 'compra'
      : op.tipo === 'pago_proveedor' || op.tipo === 'gasto'
      ? 'expense'
      : 'sale';

  return {
    productName: op.productName,
    category: op.category,
    quantity: Math.max(0.001, Math.round((Number(op.quantity) || 1) * 1000) / 1000),
    unitPrice: Math.max(0, Number(op.unitPrice) || 0),
    paymentMethod: op.tipo === 'fiado' ? 'Fiado' : op.paymentMethod,
    ...(op.paymentMethodInferred ? { paymentMethodInferred: true } : {}),
    entryType,
    operationType: op.tipo,
    ...(op.clienteDictado && normalizeClientDictated(op.clienteDictado)
      ? {
          customerName: normalizeClientDictated(op.clienteDictado),
          customerKey: op.clienteClave || normalizeClientKey(op.clienteDictado),
        }
      : {}),
    ...(op.proveedor ? { supplierName: op.proveedor } : {}),
    ...(op.comprobante ? { comprobante: op.comprobante } : {}),
    ...(op.envaseTipo ? { envaseTipo: op.envaseTipo } : {}),
    rawTranscript: op.textoCrudo,
    confianza: op.confianza,
  };
}
