import type {
  PaymentMethod,
  PlanTier,
  SaleItem,
  StockDeductionSummary,
  StockItem,
  TenantInfo,
  TenantProfile,
} from '../types';
import { getPlanDefinition, hasPlanCapability } from './plans';
import { formatARS } from './analytics';
import type { CashAssistantSnapshot } from './cash';

export interface BusinessAssistantContext {
  tenantName: string;
  planTier: PlanTier;
  generatedAt: string;
  todayCount: number;
  todaySalesTotal: number;
  todayByPayment: Record<PaymentMethod, number>;
  todayCashDrawerNet: number;
  todayExpensesTotal: number;
  todayComprasTotal: number;
  todayCobrosTotal: number;
  weekSalesTotal: number;
  monthSalesTotal: number;
  pendingFiadosCount: number;
  pendingFiadosTotal: number;
  topFiadoDebtors: Array<{ name: string; total: number }>;
  pendingEnvasesCount: number;
  pendingEnvasesUnits: number;
  topEnvaseDebtors: Array<{ name: string; units: number }>;
  topProductsToday: Array<{ name: string; quantity: number; total: number }>;
  topProductsMonth: Array<{ name: string; quantity: number; total: number }>;
  activeOperators: string[];
  stockItemsCount: number;
  lowStockItems: Array<{ name: string; quantity: number; minQuantity: number; unit: string }>;
  stockItemsSample: Array<{ name: string; quantity: number; unit: string }>;
  cash: CashAssistantSnapshot;
}

const AR_OFFSET_MS = -3 * 60 * 60 * 1000;

function toArgentinaDayKey(isoDate: string): string {
  const t = Date.parse(isoDate);
  if (Number.isNaN(t)) return '';
  return new Date(t + AR_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Detecta si un mensaje de WhatsApp es una consulta al bot (plan Asistente/Stock)
 * o una carga/dictado de operación de caja.
 */
export function isBusinessQuestion(rawText: string): boolean {
  const clean = rawText.trim().toLowerCase();
  if (!clean) return false;
  const ascii = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Si empieza con pregunta explícita o signos interrogativos
  if (clean.includes('?') || clean.includes('¿')) {
    return true;
  }

  // Palabras interrogativas o comandos claros de reporte
  const questionPatterns = [
    /^(?:cuanto|cuantos|cuanta|cuantas|como|cual|cuales|quien|quienes|que|dame|decime|mostrame|pasame|resumen|reporte|consulta|stock)\b/,
    /\b(?:cuanto\s+(?:vendi|vendimos|facture|entro|hay|tengo|debemos|me\s+deben|gaste|pague))\b/,
    /\b(?:como\s+(?:va|fue|cerro|anduvo)\s+(?:el\s+dia|la\s+caja|la\s+semana|el\s+mes|hoy))\b/,
    /\b(?:plata\s+en\s+(?:caja|cajon)|efectivo\s+en\s+cajon|cierre\s+de\s+caja|arqueo|cuadre|faltante|sobrante|resumen\s+(?:de\s+)?hoy)\b/,
    /\b(?:quien\s+(?:debe|me\s+debe)|fiados?\s+pendientes?|envases?\s+(?:pendientes?|prestados?))\b/,
    /\b(?:cuanto\s+stock|que\s+stock|stock\s+(?:de|bajo)|falta\s+reponer|producto\s+mas\s+vendido|lo\s+mas\s+vendido)\b/,
  ];

  // Si parece una venta con monto numérico al final ("una coca a 2500"), priorizamos venta salvo que empiece como pregunta
  if (/\b(?:a|por|\$)\s*\d{2,}/.test(ascii) && !/^(?:cuanto|como|quien|decime|pasame|dame)\b/.test(ascii)) {
    return false;
  }

  return questionPatterns.some((re) => re.test(ascii));
}

export function buildBusinessAssistantContext(params: {
  tenant: Pick<TenantInfo, 'name' | 'planTier'>;
  sales: SaleItem[];
  profiles?: TenantProfile[];
  stockItems?: StockItem[];
  cash?: CashAssistantSnapshot;
  now?: Date;
}): BusinessAssistantContext {
  const now = params.now || new Date();
  const todayKey = toArgentinaDayKey(now.toISOString());
  const weekCutoffMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const monthKey = todayKey.slice(0, 7);

  const todayByPayment: Record<PaymentMethod, number> = {
    Efectivo: 0,
    'Mercado Pago': 0,
    Transferencia: 0,
    Tarjeta: 0,
    Fiado: 0,
  };

  let todayCount = 0;
  let todaySalesTotal = 0;
  let todayCashDrawerNet = 0;
  let todayExpensesTotal = 0;
  let todayComprasTotal = 0;
  let todayCobrosTotal = 0;
  let weekSalesTotal = 0;
  let monthSalesTotal = 0;

  const fiadoMap = new Map<string, { name: string; total: number }>();
  const envaseMap = new Map<string, { name: string; units: number }>();
  const todayProdMap = new Map<string, { name: string; quantity: number; total: number }>();
  const monthProdMap = new Map<string, { name: string; quantity: number; total: number }>();

  for (const item of params.sales) {
    const entryType = item.entryType || 'sale';
    const dayKey = toArgentinaDayKey(item.createdAt);
    const ts = Date.parse(item.createdAt);
    const isToday = dayKey === todayKey;
    const isWeek = !Number.isNaN(ts) && ts >= weekCutoffMs;
    const isMonth = dayKey.startsWith(monthKey);

    if (entryType === 'sale') {
      if (isToday) {
        todayCount += 1;
        todaySalesTotal += item.totalPrice;
        todayByPayment[item.paymentMethod] =
          (todayByPayment[item.paymentMethod] || 0) + item.totalPrice;
        if (item.paymentMethod === 'Efectivo') {
          todayCashDrawerNet += item.totalPrice;
        }
        const pKey = item.productName.toLowerCase();
        const prev = todayProdMap.get(pKey) || {
          name: item.productName,
          quantity: 0,
          total: 0,
        };
        prev.quantity += item.quantity;
        prev.total += item.totalPrice;
        todayProdMap.set(pKey, prev);
      }
      if (isWeek) weekSalesTotal += item.totalPrice;
      if (isMonth) {
        monthSalesTotal += item.totalPrice;
        const pKey = item.productName.toLowerCase();
        const prev = monthProdMap.get(pKey) || {
          name: item.productName,
          quantity: 0,
          total: 0,
        };
        prev.quantity += item.quantity;
        prev.total += item.totalPrice;
        monthProdMap.set(pKey, prev);
      }

      if (item.paymentMethod === 'Fiado' && !item.fiadoPaid) {
        const cKey = (item.customerKey || item.customerName || 'cliente').toLowerCase();
        const prev = fiadoMap.get(cKey) || {
          name: item.customerName || 'Cliente sin nombre',
          total: 0,
        };
        prev.total += item.totalPrice;
        fiadoMap.set(cKey, prev);
      }
    } else if (entryType === 'cobro_fiado') {
      if (isToday) {
        todayCobrosTotal += item.totalPrice;
        if (item.paymentMethod === 'Efectivo') {
          todayCashDrawerNet += item.totalPrice;
        }
      }
    } else if (entryType === 'expense') {
      if (isToday) {
        todayExpensesTotal += item.totalPrice;
        if (item.paymentMethod === 'Efectivo') {
          todayCashDrawerNet -= item.totalPrice;
        }
      }
    } else if (entryType === 'compra') {
      if (isToday) {
        todayComprasTotal += item.totalPrice;
        if (item.paymentMethod === 'Efectivo') {
          todayCashDrawerNet -= item.totalPrice;
        }
      }
    } else if (entryType === 'envase_cliente' && !item.envaseReturned) {
      const cKey = (item.customerKey || item.customerName || 'cliente').toLowerCase();
      const prev = envaseMap.get(cKey) || {
        name: item.customerName || 'Cliente sin nombre',
        units: 0,
      };
      prev.units += item.quantity;
      envaseMap.set(cKey, prev);
    }
  }

  const topFiadoDebtors = Array.from(fiadoMap.values()).sort((a, b) => b.total - a.total);
  const topEnvaseDebtors = Array.from(envaseMap.values()).sort((a, b) => b.units - a.units);
  const topProductsToday = Array.from(todayProdMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  const topProductsMonth = Array.from(monthProdMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const stockList = params.stockItems || [];
  const lowStockItems = stockList
    .filter((s) => s.quantity <= s.minQuantity)
    .map((s) => ({
      name: s.name,
      quantity: s.quantity,
      minQuantity: s.minQuantity,
      unit: s.unit,
    }));

  const planTier = getPlanDefinition(params.tenant.planTier).id;

  return {
    tenantName: params.tenant.name,
    planTier,
    generatedAt: now.toISOString(),
    todayCount,
    todaySalesTotal,
    todayByPayment,
    todayCashDrawerNet,
    todayExpensesTotal,
    todayComprasTotal,
    todayCobrosTotal,
    weekSalesTotal,
    monthSalesTotal,
    pendingFiadosCount: topFiadoDebtors.length,
    pendingFiadosTotal: topFiadoDebtors.reduce((acc, f) => acc + f.total, 0),
    topFiadoDebtors: topFiadoDebtors.slice(0, 5),
    pendingEnvasesCount: topEnvaseDebtors.length,
    pendingEnvasesUnits: topEnvaseDebtors.reduce((acc, e) => acc + e.units, 0),
    topEnvaseDebtors: topEnvaseDebtors.slice(0, 5),
    topProductsToday,
    topProductsMonth,
    activeOperators: (params.profiles || []).filter((p) => p.active).map((p) => p.fullName),
    stockItemsCount: stockList.length,
    lowStockItems: lowStockItems.slice(0, 8),
    stockItemsSample: stockList.slice(0, 20).map((s) => ({
      name: s.name,
      quantity: s.quantity,
      unit: s.unit,
    })),
    cash: params.cash || { openSession: null, lastClosed: null },
  };
}

export function formatAssistantContextForPrompt(ctx: BusinessAssistantContext): string {
  const lines = [
    `Negocio: ${ctx.tenantName} (Plan: ${getPlanDefinition(ctx.planTier).name})`,
    `Ventas hoy: ${ctx.todayCount} operaciones por ${formatARS(ctx.todaySalesTotal, 'ARS')}`,
    `Desglose hoy -> Efectivo: ${formatARS(ctx.todayByPayment.Efectivo, 'ARS')}, Mercado Pago: ${formatARS(ctx.todayByPayment['Mercado Pago'], 'ARS')}, Transferencia: ${formatARS(ctx.todayByPayment.Transferencia, 'ARS')}, Tarjeta: ${formatARS(ctx.todayByPayment.Tarjeta, 'ARS')}, Fiado: ${formatARS(ctx.todayByPayment.Fiado, 'ARS')}`,
    `Efectivo neto estimado en cajón hoy (ventas efectivo + cobros - gastos/compras efectivo): ${formatARS(ctx.todayCashDrawerNet, 'ARS')}`,
    `Gastos/proveedores pagados hoy: ${formatARS(ctx.todayExpensesTotal, 'ARS')} | Compras mercadería hoy: ${formatARS(ctx.todayComprasTotal, 'ARS')} | Cobros de fiados hoy: ${formatARS(ctx.todayCobrosTotal, 'ARS')}`,
    `Acumulado últimos 7 días: ${formatARS(ctx.weekSalesTotal, 'ARS')} | Acumulado del mes: ${formatARS(ctx.monthSalesTotal, 'ARS')}`,
    `Fiados pendientes totales: ${formatARS(ctx.pendingFiadosTotal, 'ARS')} (${ctx.pendingFiadosCount} clientes)${
      ctx.topFiadoDebtors.length > 0
        ? ' -> ' + ctx.topFiadoDebtors.map((d) => `${d.name}: ${formatARS(d.total, 'ARS')}`).join(', ')
        : ''
    }`,
    `Envases sin devolver: ${ctx.pendingEnvasesUnits} unidades (${ctx.pendingEnvasesCount} clientes)${
      ctx.topEnvaseDebtors.length > 0
        ? ' -> ' + ctx.topEnvaseDebtors.map((e) => `${e.name}: ${e.units}`).join(', ')
        : ''
    }`,
    `Top vendidos hoy: ${
      ctx.topProductsToday.length > 0
        ? ctx.topProductsToday.map((p) => `${p.name} (${p.quantity} u., ${formatARS(p.total, 'ARS')})`).join('; ')
        : 'Todavía sin ventas hoy'
    }`,
  ];

  if (ctx.cash.openSession) {
    lines.push(
      `Turno de caja abierto por ${ctx.cash.openSession.openedByName} a las ${new Date(ctx.cash.openSession.openedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}: fondo ${formatARS(ctx.cash.openSession.openingCash, 'ARS')}, efectivo esperado ahora ${formatARS(ctx.cash.openSession.expectedCash, 'ARS')}.`
    );
  } else {
    lines.push('No hay turno de caja abierto en este momento.');
  }

  if (ctx.cash.lastClosed) {
    const c = ctx.cash.lastClosed;
    const diff = Math.round(c.difference);
    lines.push(
      `Último arqueo cerrado por ${c.closedByName} el ${new Date(c.closedAt).toLocaleDateString('es-AR')}: esperado ${formatARS(c.expectedCash, 'ARS')}, contado ${formatARS(c.countedCash, 'ARS')}, ${diff === 0 ? 'caja exacta' : diff > 0 ? `sobrante ${formatARS(diff, 'ARS')}` : `faltante ${formatARS(Math.abs(diff), 'ARS')}`}${c.note ? ` (nota: ${c.note})` : ''}.`
    );
  }

  if (hasPlanCapability(ctx.planTier, 'stock_sync')) {
    lines.push(
      `Stock cargado: ${ctx.stockItemsCount} productos. Alertas stock bajo (${ctx.lowStockItems.length}): ${
        ctx.lowStockItems.length > 0
          ? ctx.lowStockItems.map((s) => `${s.name}: ${s.quantity} ${s.unit} (mín ${s.minQuantity})`).join(', ')
          : 'ninguna'
      }`
    );
    if (ctx.stockItemsSample.length > 0) {
      lines.push(
        `Inventario actual: ${ctx.stockItemsSample.map((s) => `${s.name}: ${s.quantity} ${s.unit}`).join('; ')}`
      );
    }
  } else {
    lines.push('Módulo de stock automático: disponible en Plan Stock Total ($70.000/mes).');
  }

  return lines.join('\n');
}

export function answerBusinessQuestionLocally(
  question: string,
  ctx: BusinessAssistantContext
): string {
  const q = question
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Consulta puntual de stock
  if (/\b(?:stock|inventario|queda|quedan|reponer|faltante)\b/.test(q)) {
    if (!hasPlanCapability(ctx.planTier, 'stock_sync')) {
      return `El seguimiento de stock conectado está disponible en el Plan Stock Total ($ 70.000/mes). Mientras tanto podés seguir consultándome ventas, efectivo en cajón, fiados o envases.`;
    }
    if (ctx.stockItemsSample.length === 0) {
      return 'Todavía no cargaste productos en tu catálogo de Stock. Sumalos desde el módulo Stock para que se descuenten solos en cada venta.';
    }
    const matching = ctx.stockItemsSample.find((s) => {
      const sNorm = s.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return q.split(/\s+/).some((tok) => tok.length >= 3 && sNorm.includes(tok));
    });
    if (matching) {
      return `De ${matching.name} te quedan ${matching.quantity} ${matching.unit} en stock.`;
    }
    if (ctx.lowStockItems.length > 0) {
      return `Tenés ${ctx.lowStockItems.length} productos con stock bajo para reponer: ${ctx.lowStockItems
        .slice(0, 4)
        .map((s) => `${s.name} (${s.quantity} ${s.unit})`)
        .join(', ')}.`;
    }
    return `Tenés ${ctx.stockItemsCount} productos en stock y ninguno está por debajo del mínimo configurado.`;
  }

  if (/\b(?:fiado|fiados|debe|deben|deudor|deudores)\b/.test(q)) {
    if (ctx.pendingFiadosTotal <= 0) {
      return 'No tenés fiados pendientes de cobro en este momento.';
    }
    const top = ctx.topFiadoDebtors
      .slice(0, 3)
      .map((d) => `${d.name} (${formatARS(d.total, 'ARS')})`)
      .join(', ');
    return `Tenés ${formatARS(ctx.pendingFiadosTotal, 'ARS')} pendientes en fiados de ${ctx.pendingFiadosCount} cliente(s). Principales: ${top}.`;
  }

  if (/\b(?:arqueo|cuadre|cierre\s+de\s+(?:caja|turno)|faltante|sobrante)\b/.test(q)) {
    if (!ctx.cash.openSession && !ctx.cash.lastClosed) {
      return 'Todavía no hay arqueos de caja registrados. Podés abrir un turno y cerrarlo desde la pestaña Arqueo de Caja.';
    }
    const parts: string[] = [];
    if (ctx.cash.lastClosed) {
      const c = ctx.cash.lastClosed;
      const diff = Math.round(c.difference);
      parts.push(
        `Último cierre (${new Date(c.closedAt).toLocaleDateString('es-AR')}, ${c.closedByName}): esperado ${formatARS(c.expectedCash, 'ARS')}, contado ${formatARS(c.countedCash, 'ARS')}, ${
          diff === 0
            ? 'caja exacta'
            : diff > 0
            ? `sobrante ${formatARS(diff, 'ARS')}`
            : `faltante ${formatARS(Math.abs(diff), 'ARS')}`
        }`
      );
    }
    if (ctx.cash.openSession) {
      parts.push(
        `Turno abierto por ${ctx.cash.openSession.openedByName}: fondo ${formatARS(ctx.cash.openSession.openingCash, 'ARS')} y efectivo esperado ahora ${formatARS(ctx.cash.openSession.expectedCash, 'ARS')}`
      );
    }
    return `${parts.join('. ')}.`;
  }

  if (/\b(?:efectivo|caja\s+chica|plata\s+en\s+(?:caja|el\s+cajon)|en\s+el\s+cajon)\b/.test(q)) {
    return `En ${ctx.tenantName} hoy entraron ${formatARS(ctx.todayByPayment.Efectivo, 'ARS')} por ventas en efectivo${
      ctx.todayCobrosTotal > 0 ? ` y ${formatARS(ctx.todayCobrosTotal, 'ARS')} en cobros` : ''
    }. Descontando salidas en efectivo, el neto estimado en el cajón es ${formatARS(ctx.todayCashDrawerNet, 'ARS')}.`;
  }

  if (/\b(?:envase|envases|cajones|botella|retornable|sifon|canasta)\b/.test(q) || /\bcajon\s+de\b/.test(q)) {
    if (ctx.pendingEnvasesUnits <= 0) {
      return 'No tenés envases retornables pendientes de devolución.';
    }
    const top = ctx.topEnvaseDebtors
      .slice(0, 3)
      .map((e) => `${e.name} (${e.units})`)
      .join(', ');
    return `Hay ${ctx.pendingEnvasesUnits} envases prestados sin devolver (${ctx.pendingEnvasesCount} clientes): ${top}.`;
  }

  if (/\b(?:gasto|gastos|proveedor|proveedores|pague|egreso|compra|compras)\b/.test(q)) {
    return `Hoy registraste ${formatARS(ctx.todayExpensesTotal, 'ARS')} en pagos/gastos a proveedores y ${formatARS(ctx.todayComprasTotal, 'ARS')} en compras de mercadería.`;
  }

  if (/\b(?:semana|semanal)\b/.test(q)) {
    return `En los últimos 7 días ${ctx.tenantName} lleva vendidos ${formatARS(ctx.weekSalesTotal, 'ARS')}.`;
  }

  if (/\b(?:mes|mensual)\b/.test(q)) {
    return `En lo que va del mes llevás vendidos ${formatARS(ctx.monthSalesTotal, 'ARS')}.${
      ctx.topProductsMonth.length > 0
        ? ` Lo más vendido del mes es ${ctx.topProductsMonth[0].name} (${formatARS(ctx.topProductsMonth[0].total, 'ARS')}).`
        : ''
    }`;
  }

  if (/\b(?:mas\s+vendido|top|estrella|ranking)\b/.test(q)) {
    const list = ctx.topProductsToday.length > 0 ? ctx.topProductsToday : ctx.topProductsMonth;
    if (list.length === 0) {
      return 'Todavía no hay suficientes ventas registradas para armar el ranking de productos.';
    }
    const label = ctx.topProductsToday.length > 0 ? 'hoy' : 'este mes';
    return `Lo más vendido ${label}: ${list
      .slice(0, 3)
      .map((p) => `${p.name} (${p.quantity} u. / ${formatARS(p.total, 'ARS')})`)
      .join(', ')}.`;
  }

  // Resumen general / "¿cómo va hoy?" / "¿cuánto vendí hoy?"
  return `Hoy ${ctx.tenantName} lleva ${ctx.todayCount} venta(s) por ${formatARS(ctx.todaySalesTotal, 'ARS')} (Efectivo en cajón: ${formatARS(ctx.todayCashDrawerNet, 'ARS')}, Mercado Pago: ${formatARS(ctx.todayByPayment['Mercado Pago'], 'ARS')}). Fiados pendientes totales: ${formatARS(ctx.pendingFiadosTotal, 'ARS')}.`;
}

export function formatWhatsappOperationReply(params: {
  summaryLines: string[];
  stockUpdates?: StockDeductionSummary[];
}): string {
  const base =
    params.summaryLines.length === 1
      ? `Listo, anotado: ${params.summaryLines[0]}.`
      : `Listo, anoté ${params.summaryLines.length} movimientos:\n• ${params.summaryLines.join('\n• ')}`;

  if (!params.stockUpdates || params.stockUpdates.length === 0) {
    return base;
  }

  const stockLines = params.stockUpdates.map(
    (s) =>
      `Stock ${s.stockItemName}: ${s.newQuantity} ${s.unit}${s.lowStock ? ' (stock bajo)' : ''}`
  );
  return `${base}\n${stockLines.join(' | ')}`;
}
