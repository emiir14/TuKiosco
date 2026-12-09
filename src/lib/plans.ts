import type {
  BillingCycle,
  BillingCycleOption,
  PlanCapability,
  PlanDefinition,
  PlanPriceBreakdown,
  PlanTier,
} from '../types';

export const BILLING_CYCLES: BillingCycleOption[] = [
  {
    id: 'monthly',
    label: 'Mensual (1 mes)',
    shortLabel: 'Mensual',
    months: 1,
    discountPercent: 0,
  },
  {
    id: 'semiannual',
    label: '6 meses',
    shortLabel: '6 meses',
    months: 6,
    discountPercent: 15,
    badge: '15% OFF',
  },
  {
    id: 'annual',
    label: '12 meses (1 año)',
    shortLabel: 'Anual · 12 meses',
    months: 12,
    discountPercent: 25,
    badge: '25% OFF · 3 meses gratis',
  },
];

export const PLAN_CATALOG: PlanDefinition[] = [
  {
    id: 'base',
    name: 'Plan Base',
    shortName: 'Base',
    priceArs: 30000,
    tagline: 'Todo lo que ya ofrece TuKiosco para ordenar tu caja sin frenar el mostrador.',
    features: [
      'Dictado por voz o texto en mostrador y por WhatsApp (ingesta silenciosa)',
      'Ventas por unidad, gramos y kilos (ej. 700 g de salame o 1,5 kg de pan)',
      'Control de fiados, cobros, envases retornables y pagos a proveedores',
      'Cierre diario, semanal o mensual y respaldo en Excel',
      'Cajeros con ventana de 1 hora para corregir errores y auditoría para el dueño',
    ],
    capabilities: ['core'],
  },
  {
    id: 'asistente',
    name: 'Plan Bot Asistente',
    shortName: 'Bot Asistente',
    priceArs: 40000,
    badge: 'Más elegido',
    highlighted: true,
    tagline: 'Conversá con el bot desde el panel o por WhatsApp y consultá los números de tu negocio al instante.',
    includesPreviousLabel: 'Incluye todo el Plan Base +',
    features: [
      'Chat vivo en el panel con respuestas basadas en tu caja real',
      'El bot responde tus consultas por WhatsApp (ventas de hoy, efectivo, fiados, gastos)',
      'Consultas en lenguaje natural: "¿cuánto efectivo hay en el cajón?" o "¿quién debe fiado?"',
      'Confirmación automática por WhatsApp cuando cargás una operación',
    ],
    capabilities: ['core', 'bot_chat', 'whatsapp_reply'],
  },
  {
    id: 'stock',
    name: 'Plan Stock Total',
    shortName: 'Stock Total',
    priceArs: 70000,
    tagline: 'Conectá tus ventas y compras al inventario con descuento automático por producto y gramaje.',
    includesPreviousLabel: 'Incluye Base y Bot Asistente +',
    features: [
      'Descuento automático de stock en cada venta por voz, texto o WhatsApp',
      'Reconoce tamaños y equivalencias (ej. "una coca de litro y medio" resta 1 de Coca Cola 1.5L)',
      'Suma automática al cargar compras a proveedores y reversa si anulás o editás',
      'Alertas de reposición cuando un producto llega al mínimo y consultas de stock al bot',
    ],
    capabilities: ['core', 'bot_chat', 'whatsapp_reply', 'stock_sync'],
  },
];

export const PLAN_COMPARISON_ROWS: Array<{
  label: string;
  base: string;
  asistente: string;
  stock: string;
}> = [
  {
    label: 'Mostrador por voz / texto y WhatsApp',
    base: 'Incluido',
    asistente: 'Incluido',
    stock: 'Incluido',
  },
  {
    label: 'Fiados, envases, proveedores y Excel',
    base: 'Incluido',
    asistente: 'Incluido',
    stock: 'Incluido',
  },
  {
    label: 'Cajeros y regla de bloqueo 1 hora',
    base: 'Incluido',
    asistente: 'Incluido',
    stock: 'Incluido',
  },
  {
    label: 'Bot que responde y analiza tu negocio',
    base: '—',
    asistente: 'Panel + WhatsApp',
    stock: 'Panel + WhatsApp',
  },
  {
    label: 'Inventario con descuento automático',
    base: '—',
    asistente: '—',
    stock: 'Automático en tiempo real',
  },
  {
    label: 'Alertas de stock bajo y movimientos',
    base: '—',
    asistente: '—',
    stock: 'Incluido',
  },
];

export function normalizePlanTier(raw?: string | null): PlanTier {
  if (raw === 'asistente' || raw === 'stock' || raw === 'base') {
    return raw;
  }
  return 'base';
}

export function normalizeBillingCycle(raw?: string | null): BillingCycle {
  if (raw === 'semiannual' || raw === 'annual' || raw === 'monthly') {
    return raw;
  }
  return 'monthly';
}

export function getBillingCycleOption(cycle?: BillingCycle | string | null): BillingCycleOption {
  const normalized = normalizeBillingCycle(cycle);
  return BILLING_CYCLES.find((c) => c.id === normalized) || BILLING_CYCLES[0];
}

export function calculatePlanPricing(
  regularMonthlyArs: number,
  cycle?: BillingCycle | string | null
): PlanPriceBreakdown {
  const opt = getBillingCycleOption(cycle);
  const effectiveMonthlyArs = Math.round(
    regularMonthlyArs * (1 - opt.discountPercent / 100)
  );
  const regularTotalArs = regularMonthlyArs * opt.months;
  const totalArs = effectiveMonthlyArs * opt.months;
  const savingsArs = Math.max(0, regularTotalArs - totalArs);
  return {
    cycle: opt.id,
    months: opt.months,
    discountPercent: opt.discountPercent,
    regularMonthlyArs,
    effectiveMonthlyArs,
    regularTotalArs,
    totalArs,
    savingsArs,
  };
}

export function getPlanDefinition(tier?: PlanTier | string | null): PlanDefinition {
  const normalized = normalizePlanTier(tier);
  return PLAN_CATALOG.find((p) => p.id === normalized) || PLAN_CATALOG[0];
}

export function hasPlanCapability(
  tier: PlanTier | string | null | undefined,
  capability: PlanCapability
): boolean {
  const def = getPlanDefinition(tier);
  return def.capabilities.includes(capability);
}

export function formatPlanPriceArs(priceArs: number): string {
  return `$ ${priceArs.toLocaleString('es-AR')}`;
}

