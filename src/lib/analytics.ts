import type {
  CurrencyCode,
  PaymentMethod,
  ProductCategory,
  SaleItem,
  SaleSource,
  ShiftKey,
  TenantProfile,
} from '../types';
import { normalizeClientKey } from './voicePostprocess';

export const SALE_SOURCE_LABELS: Record<string, string> = {
  whatsapp_audio: 'Audio WhatsApp',
  whatsapp_texto: 'Texto WhatsApp',
  web_audio: 'Audio Web',
  web_texto: 'Texto Web',
  manual: '1 clic / Manual',
};

// Methods a fiado/envase can be settled with. Shared by the counter and the
// ledger so the three places that render them never drift apart.
export const SETTLE_PAYMENT_METHODS = [
  'Efectivo',
  'Mercado Pago',
  'Transferencia',
] as const;
export type SettlePaymentMethod = (typeof SETTLE_PAYMENT_METHODS)[number];

export function getInitials(name: string, fallback: string = 'TK'): string {
  const parts = name.replace(/\(.*\)/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export type TimeRangePreset = 'today' | 'week' | 'month' | 'custom';

export interface TimeRangeFilter {
  preset: TimeRangePreset;
  customFrom?: string;
  customTo?: string;
  nowMs?: number;
}

export interface TimeRangeBounds {
  startMs: number;
  endMs: number;
  label: string;
  rangeDetail: string;
  isSingleToday: boolean;
}

function formatInputDateArg(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
}

export function toLocalDateInputValue(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTimeRangeBounds(filter: TimeRangeFilter): TimeRangeBounds {
  const nowMs = filter.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (filter.preset === 'week') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 6);
    return {
      startMs: start.getTime(),
      endMs: endOfToday.getTime(),
      label: 'Esta semana',
      rangeDetail: `${formatInputDateArg(start.getTime())} al ${formatInputDateArg(endOfToday.getTime())} (7 días)`,
      isSingleToday: false,
    };
  }

  if (filter.preset === 'month') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 29);
    return {
      startMs: start.getTime(),
      endMs: endOfToday.getTime(),
      label: 'Este mes',
      rangeDetail: `${formatInputDateArg(start.getTime())} al ${formatInputDateArg(endOfToday.getTime())} (30 días)`,
      isSingleToday: false,
    };
  }

  if (filter.preset === 'custom') {
    const parseLocalYmd = (ymd: string | undefined, endOfDay: boolean): number | null => {
      if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
      const [y, m, d] = ymd.split('-').map(Number);
      const dt = new Date(y, m - 1, d, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
      return Number.isNaN(dt.getTime()) ? null : dt.getTime();
    };

    const parsedFrom = parseLocalYmd(filter.customFrom, false) ?? startOfToday.getTime();
    const parsedTo = parseLocalYmd(filter.customTo, true) ?? endOfToday.getTime();
    const startMs = Math.min(parsedFrom, parsedTo);
    const endMs = Math.max(parsedFrom, parsedTo);
    const sameDay =
      new Date(startMs).toDateString() === new Date(endMs).toDateString() &&
      new Date(startMs).toDateString() === now.toDateString();

    return {
      startMs,
      endMs,
      label: 'Rango personalizado',
      rangeDetail: `${formatInputDateArg(startMs)} al ${formatInputDateArg(endMs)}`,
      isSingleToday: sameDay,
    };
  }

  return {
    startMs: startOfToday.getTime(),
    endMs: endOfToday.getTime(),
    label: 'Hoy',
    rangeDetail: formatInputDateArg(startOfToday.getTime()),
    isSingleToday: true,
  };
}

export function filterSalesByTimeRange(
  items: SaleItem[],
  filter: TimeRangeFilter
): SaleItem[] {
  const { startMs, endMs } = getTimeRangeBounds(filter);
  return items.filter((item) => {
    const ts = Date.parse(item.createdAt);
    return !Number.isNaN(ts) && ts >= startMs && ts <= endMs;
  });
}

export interface DashboardMetrics {
  todayRevenue: number;
  todayCount: number;
  avgTicket: number;
  voiceAndWhatsappCount: number;
  voiceAndWhatsappShare: number;
  totalRevenueAll: number;
  totalUnitsAll: number;
  todayExpenses: number;
  totalExpensesAll: number;
  todayCashSales: number;
  todayCashExpenses: number;
  expectedCashToday: number;
  cashSalesAll: number;
  cashExpensesAll: number;
  expectedCashAll: number;
  pendingFiadoTotal: number;
  pendingFiadoCount: number;
}

export interface PeriodDashboardMetrics {
  periodRevenue: number;
  periodCount: number;
  avgTicket: number;
  periodExpenses: number;
  periodCashSales: number;
  periodCashExpenses: number;
  expectedCashPeriod: number;
  pendingFiadoTotal: number;
  pendingFiadoCount: number;
}

export interface TopProductStat {
  productName: string;
  unitsSold: number;
  revenue: number;
  category: string;
}

export interface HourlyBucket {
  hourLabel: string;
  rangeLabel: string;
  shiftHint: string;
  hour: number;
  revenue: number;
  count: number;
  avgTicket: number;
  sharePercent: number;
}

export function isExpenseItem(item: Pick<SaleItem, 'entryType'>): boolean {
  return item.entryType === 'expense' || item.entryType === 'compra';
}

export function isEnvaseItem(item: Pick<SaleItem, 'entryType'>): boolean {
  return item.entryType === 'envase_cliente' || item.entryType === 'devolucion_envases';
}

export function isCobroFiadoItem(item: Pick<SaleItem, 'entryType'>): boolean {
  return item.entryType === 'cobro_fiado';
}

export function isActualSaleItem(item: Pick<SaleItem, 'entryType'>): boolean {
  return !isExpenseItem(item) && !isEnvaseItem(item) && !isCobroFiadoItem(item);
}

export function isPendingFiado(
  item: Pick<SaleItem, 'entryType' | 'paymentMethod' | 'fiadoPaid'>
): boolean {
  return isActualSaleItem(item) && item.paymentMethod === 'Fiado' && !item.fiadoPaid;
}

export function isSameLocalDay(isoA: string, nowMs: number): boolean {
  const a = new Date(isoA);
  const b = new Date(nowMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function computeDashboardMetrics(
  items: SaleItem[],
  nowMs: number = Date.now()
): DashboardMetrics {
  const salesOnly = items.filter(isActualSaleItem);
  const expensesOnly = items.filter((item) => isExpenseItem(item));

  const todaySales = salesOnly.filter((item) => isSameLocalDay(item.createdAt, nowMs));
  const todayExpensesList = expensesOnly.filter((item) => isSameLocalDay(item.createdAt, nowMs));

  const todayRevenue = todaySales.reduce((acc, item) => acc + item.totalPrice, 0);
  const todayCount = todaySales.length;
  const avgTicket = todayCount > 0 ? Math.round(todayRevenue / todayCount) : 0;

  const voiceOrWaSources: SaleSource[] = [
    'whatsapp_audio',
    'whatsapp_texto',
    'web_audio',
  ];
  const voiceAndWhatsappCount = items.filter((i) =>
    voiceOrWaSources.includes(i.source)
  ).length;
  const voiceAndWhatsappShare =
    items.length > 0
      ? Math.round((voiceAndWhatsappCount / items.length) * 100)
      : 0;

  const totalRevenueAll = salesOnly.reduce((acc, item) => acc + item.totalPrice, 0);
  const totalUnitsAll = salesOnly.reduce((acc, item) => acc + item.quantity, 0);

  const todayExpenses = todayExpensesList.reduce((acc, item) => acc + item.totalPrice, 0);
  const totalExpensesAll = expensesOnly.reduce((acc, item) => acc + item.totalPrice, 0);

  const todayCashSales = todaySales
    .filter((i) => i.paymentMethod === 'Efectivo')
    .reduce((acc, i) => acc + i.totalPrice, 0);
  const todayCashExpenses = todayExpensesList
    .filter((i) => i.paymentMethod === 'Efectivo')
    .reduce((acc, i) => acc + i.totalPrice, 0);
  const expectedCashToday = todayCashSales - todayCashExpenses;

  const cashSalesAll = salesOnly
    .filter((i) => i.paymentMethod === 'Efectivo')
    .reduce((acc, i) => acc + i.totalPrice, 0);
  const cashExpensesAll = expensesOnly
    .filter((i) => i.paymentMethod === 'Efectivo')
    .reduce((acc, i) => acc + i.totalPrice, 0);
  const expectedCashAll = cashSalesAll - cashExpensesAll;

  const fiadosSummary = computeFiadoAccounts(items);
  const pendingFiadoTotal = fiadosSummary.totalPending;
  const pendingFiadoCount = fiadosSummary.pending.reduce((s, c) => s + c.items.length, 0);

  return {
    todayRevenue,
    todayCount,
    avgTicket,
    voiceAndWhatsappCount,
    voiceAndWhatsappShare,
    totalRevenueAll,
    totalUnitsAll,
    todayExpenses,
    totalExpensesAll,
    todayCashSales,
    todayCashExpenses,
    expectedCashToday,
    cashSalesAll,
    cashExpensesAll,
    expectedCashAll,
    pendingFiadoTotal,
    pendingFiadoCount,
  };
}

export function computePeriodMetrics(
  filteredItems: SaleItem[],
  allItemsForOpenFiado: SaleItem[] = filteredItems
): PeriodDashboardMetrics {
  const salesOnly = filteredItems.filter(isActualSaleItem);
  const cobrosOnly = filteredItems.filter(isCobroFiadoItem);
  const expensesOnly = filteredItems.filter((item) => isExpenseItem(item));

  const periodRevenue =
    salesOnly.reduce((acc, item) => acc + item.totalPrice, 0) +
    cobrosOnly.reduce((acc, item) => acc + item.totalPrice, 0);
  const periodCount = salesOnly.length + cobrosOnly.length;
  const avgTicket = periodCount > 0 ? Math.round(periodRevenue / periodCount) : 0;
  const periodExpenses = expensesOnly.reduce((acc, item) => acc + item.totalPrice, 0);

  const periodCashSales =
    salesOnly
      .filter((i) => i.paymentMethod === 'Efectivo')
      .reduce((acc, i) => acc + i.totalPrice, 0) +
    cobrosOnly
      .filter((i) => i.paymentMethod === 'Efectivo')
      .reduce((acc, i) => acc + i.totalPrice, 0);
  const periodCashExpenses = expensesOnly
    .filter((i) => i.paymentMethod === 'Efectivo')
    .reduce((acc, i) => acc + i.totalPrice, 0);
  const expectedCashPeriod = periodCashSales - periodCashExpenses;

  const fiadoAcc = computeFiadoAccounts(allItemsForOpenFiado);
  const pendingFiadoTotal = fiadoAcc.totalPending;
  const pendingFiadoCount = fiadoAcc.pending.reduce((s, c) => s + c.items.length, 0);

  return {
    periodRevenue,
    periodCount,
    avgTicket,
    periodExpenses,
    periodCashSales,
    periodCashExpenses,
    expectedCashPeriod,
    pendingFiadoTotal,
    pendingFiadoCount,
  };
}

export function computeTopProducts(
  items: SaleItem[],
  limit: number = 6,
  sortBy: 'revenue' | 'units' = 'revenue'
): TopProductStat[] {
  const map = new Map<string, TopProductStat>();

  for (const item of items) {
    if (!isActualSaleItem(item)) continue;
    const key = item.productName.trim().toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.unitsSold += item.quantity;
      existing.revenue += item.totalPrice;
    } else {
      map.set(key, {
        productName: item.productName.trim(),
        unitsSold: item.quantity,
        revenue: item.totalPrice,
        category: item.category,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) =>
      sortBy === 'revenue' ? b.revenue - a.revenue : b.unitsSold - a.unitsSold
    )
    .slice(0, limit);
}

export function computeHourlyPulse(
  items: SaleItem[],
  nowMs: number = Date.now(),
  options: { aggregateAllDays?: boolean } = {}
): HourlyBucket[] {
  const relevantSales = items.filter(
    (item) =>
      isActualSaleItem(item) &&
      (options.aggregateAllDays ? true : isSameLocalDay(item.createdAt, nowMs))
  );
  let minBucket = 8;
  for (const item of relevantSales) {
    const hr = new Date(item.createdAt).getHours();
    const b = Math.floor(hr / 2) * 2;
    if (b < minBucket) minBucket = b;
  }

  const hours: number[] = [];
  const endHour = 22;
  for (let h = minBucket; h <= endHour; h += 2) {
    hours.push(h);
  }

  const shiftHintFor = (h: number): string => {
    if (h < 13) return 'Mañana';
    if (h < 20) return 'Tarde';
    return 'Noche';
  };

  const buckets = new Map<number, HourlyBucket>();
  for (const h of hours) {
    const endSlot = h + 2 >= 24 ? '00' : String(h + 2).padStart(2, '0');
    buckets.set(h, {
      hour: h,
      hourLabel: `${String(h).padStart(2, '0')}h`,
      rangeLabel: `${String(h).padStart(2, '0')} a ${endSlot}h`,
      shiftHint: shiftHintFor(h),
      revenue: 0,
      count: 0,
      avgTicket: 0,
      sharePercent: 0,
    });
  }

  let totalRevenue = 0;
  for (const item of relevantSales) {
    const hr = new Date(item.createdAt).getHours();
    const bucketHour = Math.max(minBucket, Math.min(endHour, Math.floor(hr / 2) * 2));
    const bucket = buckets.get(bucketHour);
    if (bucket) {
      bucket.revenue += item.totalPrice;
      bucket.count += 1;
      totalRevenue += item.totalPrice;
    }
  }

  return Array.from(buckets.values()).map((bucket) => ({
    ...bucket,
    avgTicket: bucket.count > 0 ? Math.round(bucket.revenue / bucket.count) : 0,
    sharePercent: totalRevenue > 0 ? Math.round((bucket.revenue / totalRevenue) * 100) : 0,
  }));
}

export interface FrequentQuickItem {
  productName: string;
  unitPrice: number;
  category: ProductCategory;
  paymentMethod: PaymentMethod;
  frequency: number;
  lastSoldAt: string;
}

export function computeFrequentQuickItems(
  items: SaleItem[],
  limit: number = 6
): FrequentQuickItem[] {
  const sortedNewest = [...items]
    .filter((i) => isActualSaleItem(i) && i.paymentMethod !== 'Fiado')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const map = new Map<string, FrequentQuickItem>();

  for (const item of sortedNewest) {
    const key = item.productName.trim().toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.frequency += 1;
    } else {
      map.set(key, {
        productName: item.productName.trim(),
        unitPrice: item.unitPrice,
        category: item.category,
        paymentMethod: item.paymentMethod,
        frequency: 1,
        lastSoldAt: item.createdAt,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => {
      if (b.frequency !== a.frequency) return b.frequency - a.frequency;
      return Date.parse(b.lastSoldAt) - Date.parse(a.lastSoldAt);
    })
    .slice(0, limit);
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  revenue: number;
  count: number;
  sharePercent: number;
}

export function computePaymentBreakdown(items: SaleItem[]): PaymentBreakdownRow[] {
  const map = new Map<PaymentMethod, { revenue: number; count: number }>();
  let total = 0;

  for (const item of items) {
    if (!isActualSaleItem(item)) continue;
    total += item.totalPrice;
    const prev = map.get(item.paymentMethod) || { revenue: 0, count: 0 };
    prev.revenue += item.totalPrice;
    prev.count += 1;
    map.set(item.paymentMethod, prev);
  }

  return Array.from(map.entries())
    .map(([method, stat]) => ({
      method,
      revenue: stat.revenue,
      count: stat.count,
      sharePercent: total > 0 ? Math.round((stat.revenue / total) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

export interface FiadoCustomerSummary {
  customerKey: string;
  customerName: string;
  pendingTotal: number;
  partialPaymentsTotal: number;
  items: SaleItem[];
  lastAt: string;
}

export function computeFiadoAccounts(items: SaleItem[]): {
  pending: FiadoCustomerSummary[];
  settled: SaleItem[];
  totalPending: number;
} {
  const pendingMap = new Map<string, FiadoCustomerSummary>();
  const paymentsByKey = new Map<string, number>();
  const settled: SaleItem[] = [];

  const sorted = [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const item of sorted) {
    if (isCobroFiadoItem(item)) {
      const clean = (item.customerName || '').trim().replace(/\s+/g, ' ');
      const key = item.customerKey || normalizeClientKey(clean);
      if (key) {
        paymentsByKey.set(key, (paymentsByKey.get(key) || 0) + item.totalPrice);
      }
      settled.push(item);
      continue;
    }

    if (!isActualSaleItem(item)) continue;
    if (item.fiadoPaid) {
      settled.push(item);
      continue;
    }
    if (item.paymentMethod !== 'Fiado') continue;

    const cleanName = (item.customerName || 'Cliente sin nombre').trim().replace(/\s+/g, ' ');
    const key = item.customerKey || normalizeClientKey(cleanName);

    const existing = pendingMap.get(key);
    if (existing) {
      existing.pendingTotal += item.totalPrice;
      existing.items.push(item);
      if (Date.parse(item.createdAt) > Date.parse(existing.lastAt)) {
        existing.lastAt = item.createdAt;
      }
    } else {
      pendingMap.set(key, {
        customerKey: key,
        customerName: cleanName,
        pendingTotal: item.totalPrice,
        partialPaymentsTotal: 0,
        items: [item],
        lastAt: item.createdAt,
      });
    }
  }

  let totalPending = 0;
  const pending: FiadoCustomerSummary[] = [];
  for (const cust of pendingMap.values()) {
    const paid = paymentsByKey.get(cust.customerKey) || 0;
    const netPending = Math.max(0, Math.round((cust.pendingTotal - paid) * 100) / 100);
    if (netPending > 0) {
      cust.partialPaymentsTotal = paid;
      cust.pendingTotal = netPending;
      totalPending += netPending;
      pending.push(cust);
    }
  }

  pending.sort((a, b) => b.pendingTotal - a.pendingTotal);
  return { pending, settled, totalPending };
}

export interface ShiftComparisonRow {
  key: ShiftKey;
  label: string;
  hoursLabel: string;
  expectedStart: string;
  expectedEnd: string;
  firstSaleTime: string | null;
  lastSaleTime: string | null;
  openingStatus: string;
  openingStatusTone: 'ok' | 'late' | 'empty';
  revenue: number;
  count: number;
  avgTicket: number;
  sharePercent: number;
}

export interface CashierComparisonRow {
  cashierName: string;
  profileId?: string;
  expectedStart?: string;
  expectedEnd?: string;
  firstSaleTime: string | null;
  lastSaleTime: string | null;
  punctualityLabel: string;
  punctualityTone: 'ok' | 'late' | 'neutral';
  revenue: number;
  count: number;
  sharePercent: number;
}

export function getShiftForDate(isoString: string): ShiftKey {
  const hour = new Date(isoString).getHours();
  if (hour >= 6 && hour < 13) return 'manana';
  if (hour >= 13 && hour < 20) return 'tarde';
  return 'noche';
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function formatIsoTimeHhMm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function evaluateOpeningVsSchedule(
  firstIso: string | null,
  expectedStart: string
): { label: string; tone: 'ok' | 'late' | 'empty' } {
  if (!firstIso) {
    return { label: 'Sin movimientos hoy', tone: 'empty' };
  }
  const expectedMins = parseHhMmToMinutes(expectedStart);
  if (expectedMins === null) {
    return { label: `Abrió ${formatIsoTimeHhMm(firstIso)}`, tone: 'ok' };
  }
  const d = new Date(firstIso);
  const actualMins = d.getHours() * 60 + d.getMinutes();
  const diff = actualMins - expectedMins;
  if (diff > 15) {
    return { label: `Abrió +${diff}m tarde`, tone: 'late' };
  }
  return { label: 'A horario', tone: 'ok' };
}

export function computeShiftComparison(
  items: SaleItem[],
  nowMs: number = Date.now(),
  options: { aggregateAllDays?: boolean } = {}
): ShiftComparisonRow[] {
  const defs: Array<{
    key: ShiftKey;
    label: string;
    hoursLabel: string;
    expectedStart: string;
    expectedEnd: string;
  }> = [
    {
      key: 'manana',
      label: 'Mañana',
      hoursLabel: '07:00 a 13:00',
      expectedStart: '07:00',
      expectedEnd: '13:00',
    },
    {
      key: 'tarde',
      label: 'Tarde',
      hoursLabel: '13:00 a 20:00',
      expectedStart: '13:00',
      expectedEnd: '20:00',
    },
    {
      key: 'noche',
      label: 'Noche',
      hoursLabel: '20:00 a 00:00',
      expectedStart: '20:00',
      expectedEnd: '00:00',
    },
  ];

  const stats = new Map<
    ShiftKey,
    { revenue: number; count: number; firstMs: number | null; lastMs: number | null }
  >([
    ['manana', { revenue: 0, count: 0, firstMs: null, lastMs: null }],
    ['tarde', { revenue: 0, count: 0, firstMs: null, lastMs: null }],
    ['noche', { revenue: 0, count: 0, firstMs: null, lastMs: null }],
  ]);

  let totalRevenue = 0;
  for (const item of items) {
    if (!isActualSaleItem(item)) continue;
    const shift = getShiftForDate(item.createdAt);
    const prev = stats.get(shift)!;
    prev.revenue += item.totalPrice;
    prev.count += 1;
    totalRevenue += item.totalPrice;

    if (options.aggregateAllDays || isSameLocalDay(item.createdAt, nowMs)) {
      const ts = Date.parse(item.createdAt);
      if (prev.firstMs === null || ts < prev.firstMs) prev.firstMs = ts;
      if (prev.lastMs === null || ts > prev.lastMs) prev.lastMs = ts;
    }
  }

  return defs.map((d) => {
    const st = stats.get(d.key)!;
    const firstIso = st.firstMs !== null ? new Date(st.firstMs).toISOString() : null;
    const lastIso = st.lastMs !== null ? new Date(st.lastMs).toISOString() : null;
    const evalResult = options.aggregateAllDays
      ? st.count > 0
        ? { label: `${st.count} ventas en el rango`, tone: 'ok' as const }
        : { label: 'Sin movimientos', tone: 'empty' as const }
      : evaluateOpeningVsSchedule(firstIso, d.expectedStart);
    return {
      key: d.key,
      label: d.label,
      hoursLabel: d.hoursLabel,
      expectedStart: d.expectedStart,
      expectedEnd: d.expectedEnd,
      firstSaleTime: firstIso ? formatIsoTimeHhMm(firstIso) : null,
      lastSaleTime: lastIso ? formatIsoTimeHhMm(lastIso) : null,
      openingStatus: evalResult.label,
      openingStatusTone: evalResult.tone,
      revenue: st.revenue,
      count: st.count,
      avgTicket: st.count > 0 ? Math.round(st.revenue / st.count) : 0,
      sharePercent: totalRevenue > 0 ? Math.round((st.revenue / totalRevenue) * 100) : 0,
    };
  });
}

export function computeCashierComparison(
  items: SaleItem[],
  profiles: TenantProfile[] = [],
  nowMs: number = Date.now(),
  options: { aggregateAllDays?: boolean } = {}
): CashierComparisonRow[] {
  const profileById = new Map<string, TenantProfile>();
  const profileByCleanName = new Map<string, TenantProfile>();
  for (const p of profiles) {
    profileById.set(p.id, p);
    const clean = p.fullName.replace(/\s*\(.*\)$/, '').trim().toLowerCase();
    profileByCleanName.set(clean, p);
  }

  const map = new Map<
    string,
    {
      profileId?: string;
      revenue: number;
      count: number;
      firstMs: number | null;
      lastMs: number | null;
    }
  >();
  let total = 0;

  for (const item of items) {
    if (!isActualSaleItem(item)) continue;
    const name = (item.createdByName || 'Mostrador').replace(/\s*\(WhatsApp\)$/i, '').trim();
    const prev = map.get(name) || {
      profileId: item.createdByProfileId,
      revenue: 0,
      count: 0,
      firstMs: null,
      lastMs: null,
    };
    prev.revenue += item.totalPrice;
    prev.count += 1;
    if (options.aggregateAllDays || isSameLocalDay(item.createdAt, nowMs)) {
      const ts = Date.parse(item.createdAt);
      if (prev.firstMs === null || ts < prev.firstMs) prev.firstMs = ts;
      if (prev.lastMs === null || ts > prev.lastMs) prev.lastMs = ts;
    }
    map.set(name, prev);
    total += item.totalPrice;
  }

  return Array.from(map.entries())
    .map(([cashierName, st]) => {
      const matchedProfile =
        (st.profileId ? profileById.get(st.profileId) : undefined) ||
        profileByCleanName.get(cashierName.toLowerCase());
      const firstIso = st.firstMs !== null ? new Date(st.firstMs).toISOString() : null;
      const lastIso = st.lastMs !== null ? new Date(st.lastMs).toISOString() : null;
      const expectedStart = matchedProfile?.shiftStart;
      const expectedEnd = matchedProfile?.shiftEnd;

      let punctualityLabel = firstIso
        ? 'Actividad registrada'
        : options.aggregateAllDays
        ? 'Sin movimientos'
        : 'Sin ventas hoy';
      let punctualityTone: 'ok' | 'late' | 'neutral' = 'neutral';

      if (options.aggregateAllDays) {
        punctualityLabel = `${st.count} op(s) en período`;
        punctualityTone = st.count > 0 ? 'ok' : 'neutral';
      } else if (expectedStart && firstIso) {
        const res = evaluateOpeningVsSchedule(firstIso, expectedStart);
        punctualityLabel = res.label;
        punctualityTone = res.tone === 'late' ? 'late' : 'ok';
      }

      return {
        cashierName,
        profileId: st.profileId,
        expectedStart,
        expectedEnd,
        firstSaleTime: firstIso ? formatIsoTimeHhMm(firstIso) : null,
        lastSaleTime: lastIso ? formatIsoTimeHhMm(lastIso) : null,
        punctualityLabel,
        punctualityTone,
        revenue: st.revenue,
        count: st.count,
        sharePercent: total > 0 ? Math.round((st.revenue / total) * 100) : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export interface SalesLedgerPartitions {
  /** Ventas cobradas (incluye cobros de fiados; excluye fiados pendientes, gastos/compras y envases) */
  ventas: SaleItem[];
  /** Fiados: pendientes de cobro + cobros/cobrados para trazabilidad */
  fiados: SaleItem[];
  fiadosPendientes: SaleItem[];
  fiadosCobrados: SaleItem[];
  /** Pagos a proveedores, recepciones con remito y gastos de caja chica */
  proveedoresYGastos: SaleItem[];
  /** Envases retornables (clientes que nos deben envases) */
  envasesMeDeben: SaleItem[];
  summary: {
    ventasTotal: number;
    ventasCount: number;
    ventasEfectivo: number;
    ventasDigital: number;
    ventasTarjeta: number;
    fiadosPendientesTotal: number;
    fiadosPendientesCount: number;
    fiadosCobradosTotal: number;
    proveedoresTotal: number;
    proveedoresCount: number;
    envasesMeDebenUnits: number;
    envasesMeDebenPendingCount: number;
  };
}

export function computeSalesLedgerPartitions(items: SaleItem[]): SalesLedgerPartitions {
  const ventas: SaleItem[] = [];
  const fiados: SaleItem[] = [];
  const fiadosPendientes: SaleItem[] = [];
  const fiadosCobrados: SaleItem[] = [];
  const proveedoresYGastos: SaleItem[] = [];
  const envasesMeDeben: SaleItem[] = [];

  for (const item of items) {
    if (item.entryType === 'envase_cliente' || item.entryType === 'devolucion_envases') {
      envasesMeDeben.push(item);
      continue;
    }
    if (isExpenseItem(item)) {
      proveedoresYGastos.push(item);
      continue;
    }
    if (isCobroFiadoItem(item)) {
      fiados.push(item);
      fiadosCobrados.push(item);
      ventas.push(item);
      continue;
    }
    if (item.paymentMethod === 'Fiado' && !item.fiadoPaid) {
      fiados.push(item);
      fiadosPendientes.push(item);
      continue;
    }
    if (item.fiadoPaid) {
      fiados.push(item);
      fiadosCobrados.push(item);
      ventas.push(item);
      continue;
    }
    ventas.push(item);
  }

  let ventasTotal = 0;
  let ventasEfectivo = 0;
  let ventasDigital = 0;
  let ventasTarjeta = 0;
  for (const v of ventas) {
    ventasTotal += v.totalPrice;
    if (v.paymentMethod === 'Efectivo') ventasEfectivo += v.totalPrice;
    else if (v.paymentMethod === 'Mercado Pago' || v.paymentMethod === 'Transferencia') {
      ventasDigital += v.totalPrice;
    } else if (v.paymentMethod === 'Tarjeta') ventasTarjeta += v.totalPrice;
  }

  const fiadosAccounts = computeFiadoAccounts(items);
  const fiadosPendientesTotal = fiadosAccounts.totalPending;
  const fiadosCobradosTotal = fiadosCobrados.reduce((s, f) => s + f.totalPrice, 0);
  const proveedoresTotal = proveedoresYGastos.reduce((s, p) => s + p.totalPrice, 0);

  const pendingEnvClient = envasesMeDeben.filter(
    (e) => e.entryType === 'envase_cliente' && !e.envaseReturned
  );
  const envasesMeDebenUnits = pendingEnvClient.reduce((s, e) => s + e.quantity, 0);

  return {
    ventas,
    fiados,
    fiadosPendientes,
    fiadosCobrados,
    proveedoresYGastos,
    envasesMeDeben,
    summary: {
      ventasTotal,
      ventasCount: ventas.length,
      ventasEfectivo,
      ventasDigital,
      ventasTarjeta,
      fiadosPendientesTotal,
      fiadosPendientesCount: fiadosPendientes.length,
      fiadosCobradosTotal,
      proveedoresTotal,
      proveedoresCount: proveedoresYGastos.length,
      envasesMeDebenUnits,
      envasesMeDebenPendingCount: pendingEnvClient.length,
    },
  };
}

export function formatARS(amount: number, currency: CurrencyCode = 'ARS'): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'USD' ? 2 : 0,
  }).format(amount);
}
