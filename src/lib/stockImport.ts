import * as XLSX from 'xlsx';
import { inferCategory } from './salesParser';
import type { ProductCategory, StockUnit } from '../types';

export interface ParsedStockImportRow {
  rowNumber: number;
  name: string;
  category: ProductCategory;
  unit: StockUnit;
  quantity: number;
  minQuantity: number;
  salePrice?: number;
  costPrice?: number;
  aliases: string[];
}

export interface StockImportParseResult {
  rows: ParsedStockImportRow[];
  skippedRows: number;
  warnings: string[];
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Parsea números en formato argentino o internacional:
 * "$ 2.850,50" -> 2850.5 | "1.200" -> 1200 | "12,5" -> 12.5 | "15.5" -> 15.5
 */
export function parseFlexibleNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  const str = String(raw ?? '')
    .replace(/[$€£\s]/g, '')
    .replace(/(?:ars|pesos?|u\.?)/gi, '')
    .trim();
  if (!str) return undefined;

  let normalized = str;
  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    // El último separador suele ser el decimal
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      normalized = str.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = str.replace(',', '.');
  } else if (hasDot) {
    // Si tiene punto seguido de exactamente 3 dígitos al final (ej: "2.800" o "12.500"), es separador de miles AR
    if (/^\d{1,3}(?:\.\d{3})+$/.test(str)) {
      normalized = str.replace(/\./g, '');
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : undefined;
}

export function normalizeImportedUnit(raw: unknown, productName = ''): StockUnit {
  const token = normalizeHeader(raw);
  if (token) {
    if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(token)) return 'kg';
    if (['g', 'gr', 'grs', 'gramo', 'gramos'].includes(token)) return 'g';
    if (['l', 'lt', 'lts', 'litro', 'litros'].includes(token)) return 'litro';
    if (
      [
        'u',
        'un',
        'uni',
        'unidad',
        'unidades',
        'botella',
        'lata',
        'paquete',
        'caja',
        'atado',
        'bolsa',
      ].includes(token)
    ) {
      return 'unidad';
    }
  }

  // Inferencia suave solo si el título marca explícitamente venta por peso ("x kg", "(por kg)")
  const cleanName = normalizeHeader(productName);
  if (/\b(?:por kg|x kg|por kilo|x kilo)\b/.test(cleanName)) return 'kg';
  if (/\b(?:por 100g|x 100g|por gramo|x gramo)\b/.test(cleanName)) return 'g';
  return 'unidad';
}

export function normalizeImportedCategory(raw: unknown, productName: string): ProductCategory {
  const token = normalizeHeader(raw);
  if (token) {
    if (token.includes('bebid') || token.includes('gaseos') || token.includes('cervez') || token.includes('agua')) {
      return 'Bebidas';
    }
    if (token.includes('golos') || token.includes('alfaj') || token.includes('caram') || token.includes('chocol')) {
      return 'Golosinas';
    }
    if (token.includes('cigarr') || token.includes('tabac')) {
      return 'Cigarrillos';
    }
    if (token.includes('snack') || token.includes('papas') || token.includes('gallet')) {
      return 'Snacks';
    }
    if (
      token.includes('almac') ||
      token.includes('fiamb') ||
      token.includes('lact') ||
      token.includes('panad') ||
      token.includes('yerba') ||
      token.includes('fiambr')
    ) {
      return 'Almacén';
    }
    if (token.includes('vario') || token.includes('limp') || token.includes('kiosco')) {
      return 'Varios';
    }
  }
  return inferCategory(productName);
}

function defaultMinForUnit(unit: StockUnit): number {
  if (unit === 'kg') return 2;
  if (unit === 'g') return 500;
  return 5;
}

type ColumnKey =
  | 'name'
  | 'category'
  | 'unit'
  | 'quantity'
  | 'minQuantity'
  | 'salePrice'
  | 'costPrice'
  | 'aliases';

function detectColumnKey(header: string): ColumnKey | null {
  if (!header) return null;
  if (
    /^(?:producto|nombre|descripcion|detalle|articulo|mercaderia|item|product|name|title)$/.test(
      header
    ) ||
    header.includes('nombre del producto') ||
    header.includes('producto')
  ) {
    return 'name';
  }
  if (/^(?:rubro|categoria|familia|grupo|sector|category|depto)$/.test(header)) {
    return 'category';
  }
  if (/^(?:unidad|medida|um|u m|unit|presentacion)$/.test(header) || header.includes('unidad')) {
    return 'unit';
  }
  if (
    /^(?:minimo|min|stock minimo|alerta|reposicion|min qty|min_quantity|minimo alerta)$/.test(
      header
    ) ||
    header.includes('minimo') ||
    header.includes('reponer')
  ) {
    return 'minQuantity';
  }
  if (
    /^(?:stock|cantidad|cant|existencia|actual|disponible|qty|quantity|stock actual)$/.test(
      header
    ) ||
    header.includes('stock actual')
  ) {
    return 'quantity';
  }
  if (
    /^(?:costo|precio costo|compra|precio compra|cost|cost_price)$/.test(header) ||
    header.includes('costo')
  ) {
    return 'costPrice';
  }
  if (
    /^(?:precio|pvp|venta|precio venta|precio de venta|importe|valor|price|sale_price)$/.test(
      header
    ) ||
    header.includes('precio')
  ) {
    return 'salePrice';
  }
  if (/^(?:alias|aliases|dictado|palabras clave|sinonimos)$/.test(header) || header.includes('alias')) {
    return 'aliases';
  }
  return null;
}

function parseAliasesCell(raw: unknown): string[] {
  const str = String(raw ?? '').trim();
  if (!str) return [];
  return Array.from(
    new Set(
      str
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 15);
}

/**
 * Convierte una matriz tabular (de Excel/CSV/TSV) en filas de Stock validadas.
 */
export function parseStockImportMatrix(
  matrix: unknown[][],
  options: { defaultMinQuantity?: number } = {}
): StockImportParseResult {
  const warnings: string[] = [];
  const rows: ParsedStockImportRow[] = [];
  let skippedRows = 0;

  const nonEmptyRows = matrix.filter((r) =>
    Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
  );

  if (nonEmptyRows.length === 0) {
    return {
      rows: [],
      skippedRows: 0,
      warnings: ['El archivo no contiene filas con datos.'],
    };
  }

  // Buscamos fila de encabezados entre las primeras 5 filas
  let headerRowIdx = -1;
  let colMap: Partial<Record<ColumnKey, number>> = {};

  for (let i = 0; i < Math.min(5, nonEmptyRows.length); i++) {
    const candidate = nonEmptyRows[i];
    const mapped: Partial<Record<ColumnKey, number>> = {};
    let hits = 0;
    candidate.forEach((cell, colIdx) => {
      const key = detectColumnKey(normalizeHeader(cell));
      if (key && mapped[key] === undefined) {
        mapped[key] = colIdx;
        hits += 1;
      }
    });
    if (mapped.name !== undefined && (hits >= 2 || nonEmptyRows.length > 1)) {
      headerRowIdx = i;
      colMap = mapped;
      break;
    }
  }

  const startDataIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  if (headerRowIdx < 0) {
    // Modo sin encabezados: Col 0 = Producto, Col 1 = Cantidad (si numérica), Col 2 = Precio (opcional)
    colMap = { name: 0, quantity: 1, salePrice: 2, minQuantity: 3 };
    warnings.push(
      'No se detectó fila de encabezados; se tomó columna 1 como Nombre, columna 2 como Stock y columna 3 como Precio.'
    );
  }

  const seenNames = new Map<string, number>();

  for (let i = startDataIdx; i < nonEmptyRows.length; i++) {
    const rawRow = nonEmptyRows[i];
    const nameRaw = String(rawRow[colMap.name ?? 0] ?? '').trim();
    if (!nameRaw || nameRaw.length < 2) {
      skippedRows += 1;
      continue;
    }

    // Descartamos filas totales típicos de planillas de cierre ("TOTAL", "SUBTOTAL")
    if (/^(?:total|subtotal|totales|resumen)$/i.test(nameRaw)) {
      skippedRows += 1;
      continue;
    }

    const unit = normalizeImportedUnit(
      colMap.unit !== undefined ? rawRow[colMap.unit] : undefined,
      nameRaw
    );
    const category = normalizeImportedCategory(
      colMap.category !== undefined ? rawRow[colMap.category] : undefined,
      nameRaw
    );

    const parsedQty =
      colMap.quantity !== undefined ? parseFlexibleNumber(rawRow[colMap.quantity]) : undefined;
    const quantity = Math.max(0, Math.round((parsedQty ?? 0) * 1000) / 1000);

    const parsedMin =
      colMap.minQuantity !== undefined ? parseFlexibleNumber(rawRow[colMap.minQuantity]) : undefined;
    const fallbackMin =
      typeof options.defaultMinQuantity === 'number' && options.defaultMinQuantity >= 0
        ? options.defaultMinQuantity
        : defaultMinForUnit(unit);
    const minQuantity = Math.max(0, Math.round((parsedMin ?? fallbackMin) * 1000) / 1000);

    const parsedSale =
      colMap.salePrice !== undefined ? parseFlexibleNumber(rawRow[colMap.salePrice]) : undefined;
    const salePrice =
      parsedSale !== undefined && parsedSale >= 0 ? Math.round(parsedSale * 100) / 100 : undefined;

    const parsedCost =
      colMap.costPrice !== undefined ? parseFlexibleNumber(rawRow[colMap.costPrice]) : undefined;
    const costPrice =
      parsedCost !== undefined && parsedCost >= 0 ? Math.round(parsedCost * 100) / 100 : undefined;

    const aliases =
      colMap.aliases !== undefined ? parseAliasesCell(rawRow[colMap.aliases]) : [];

    const dedupeKey = nameRaw.toLowerCase();
    const rowObj: ParsedStockImportRow = {
      rowNumber: i + 1,
      name: nameRaw.slice(0, 120),
      category,
      unit,
      quantity,
      minQuantity,
      ...(salePrice !== undefined ? { salePrice } : {}),
      ...(costPrice !== undefined ? { costPrice } : {}),
      aliases,
    };

    const existingIdx = seenNames.get(dedupeKey);
    if (existingIdx !== undefined) {
      // Si el documento repite el mismo producto, consolidamos sumando stock y actualizando precios
      const prev = rows[existingIdx];
      rows[existingIdx] = {
        ...prev,
        quantity: Math.round((prev.quantity + rowObj.quantity) * 1000) / 1000,
        ...(rowObj.salePrice !== undefined ? { salePrice: rowObj.salePrice } : {}),
        ...(rowObj.costPrice !== undefined ? { costPrice: rowObj.costPrice } : {}),
        aliases: Array.from(new Set([...prev.aliases, ...rowObj.aliases])).slice(0, 15),
      };
    } else {
      seenNames.set(dedupeKey, rows.length);
      rows.push(rowObj);
    }

    if (rows.length >= 500) {
      warnings.push('Se alcanzó el máximo de 500 productos por importación.');
      break;
    }
  }

  return { rows, skippedRows, warnings };
}

/**
 * Parsea texto plano (.csv, .tsv o lista simple .txt).
 */
export function parseStockImportText(
  text: string,
  options: { defaultMinQuantity?: number } = {}
): StockImportParseResult {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) {
    return { rows: [], skippedRows: 0, warnings: ['El archivo está vacío.'] };
  }

  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const sample = lines.slice(0, 5).join('\n');
  const delimiter = sample.includes('\t')
    ? '\t'
    : sample.split(';').length > sample.split(',').length
      ? ';'
      : ',';

  // Si hay delimitadores tab/;/,, parseamos celdas respetando comillas
  if (lines.some((l) => l.includes(delimiter))) {
    const matrix = lines.map((line) => {
      const cells: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      cells.push(current.trim());
      return cells;
    });
    return parseStockImportMatrix(matrix, options);
  }

  // Lista simple de texto: "Coca Cola 1.5L - 12 - $2800" o un producto por línea
  const matrix = lines.map((line) => {
    const parts = line
      .split(/\s+[-–|]\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.length >= 2 ? parts : [line.trim()];
  });
  return parseStockImportMatrix(matrix, options);
}

/**
 * Lee un File (.xlsx, .xls, .ods, .csv, .tsv, .txt) en el navegador.
 */
export async function parseStockImportFile(
  file: File,
  options: { defaultMinQuantity?: number } = {}
): Promise<StockImportParseResult> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
    const text = await file.text();
    return parseStockImportText(text, options);
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return {
      rows: [],
      skippedRows: 0,
      warnings: ['No se encontraron hojas legibles en el archivo.'],
    };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });
  return parseStockImportMatrix(matrix, options);
}

export function downloadStockImportTemplate(): void {
  const sampleRows = [
    ['Producto', 'Rubro', 'Unidad', 'Stock', 'Mínimo alerta', 'Precio venta', 'Costo', 'Aliases'],
    ['Coca Cola 1.5L', 'Bebidas', 'unidad', 24, 6, 2800, 1950, 'coca de litro y medio, coca 1.5'],
    ['Agua Villavicencio 500ml', 'Bebidas', 'unidad', 30, 8, 1200, 750, 'agua 500, villavicencio'],
    ['Salame Milán', 'Almacén', 'kg', 3.5, 1, 14500, 9800, 'salame, salame por kilo'],
    ['Marlboro Box 20', 'Cigarrillos', 'unidad', 14, 5, 4300, 3550, 'marlboro box, marlboro'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Stock');
  XLSX.writeFile(wb, 'plantilla-stock-tukiosco.xlsx');
}
