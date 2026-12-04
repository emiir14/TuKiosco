export type SummaryWidgetId =
  | 'quickCapture'
  | 'kpis'
  | 'hourlyChart'
  | 'recentFeed'
  | 'shiftsAndAttendance'
  | 'paymentDonut'
  | 'topProducts'
  | 'cashierPerformance'
  | 'fiado';

export type SummaryVisibilityConfig = Record<SummaryWidgetId, boolean>;

export const DEFAULT_SUMMARY_VISIBILITY: SummaryVisibilityConfig = {
  quickCapture: true,
  kpis: true,
  hourlyChart: true,
  recentFeed: true,
  shiftsAndAttendance: true,
  paymentDonut: true,
  topProducts: true,
  cashierPerformance: false,
  fiado: true,
};

export interface SummaryWidgetMeta {
  id: SummaryWidgetId;
  label: string;
  description: string;
  group: 'caja' | 'graficos' | 'equipo';
}

export const SUMMARY_WIDGET_OPTIONS: SummaryWidgetMeta[] = [
  {
    id: 'quickCapture',
    label: 'Botón "Anotar producto"',
    description: 'Acceso directo arriba del Resumen para ir a Modo Mostrador (voz, texto y caja rápida).',
    group: 'caja',
  },
  {
    id: 'kpis',
    label: 'Tarjetas del día',
    description: 'Totales de ventas, efectivo esperado en cajón, gastos y fiado.',
    group: 'caja',
  },
  {
    id: 'hourlyChart',
    label: 'Movimiento de caja por hora',
    description: 'Gráfico horario interactivo con recaudación y hora pico.',
    group: 'graficos',
  },
  {
    id: 'recentFeed',
    label: 'Ventas recientes (panel lateral)',
    description: 'Vista compacta de los últimos 5 movimientos del turno.',
    group: 'graficos',
  },
  {
    id: 'paymentDonut',
    label: 'Distribución por forma de cobro',
    description: 'Gráfico circular con porcentajes de cobro.',
    group: 'graficos',
  },
  {
    id: 'topProducts',
    label: 'Ranking de lo más vendido',
    description: 'Productos líderes por plata vendida o unidades.',
    group: 'graficos',
  },
  {
    id: 'shiftsAndAttendance',
    label: 'Turnos y control horario real',
    description: 'Comparativa mañana, tarde y noche con hora de primera venta.',
    group: 'equipo',
  },
  {
    id: 'cashierPerformance',
    label: 'Rendimiento y asistencia por cajero',
    description: 'Ventas por persona con horario pactado vs apertura real (opcional).',
    group: 'equipo',
  },
  {
    id: 'fiado',
    label: 'Fiado por cobrar',
    description: 'Cuentas abiertas de vecinos listas para marcar cobradas.',
    group: 'equipo',
  },
];

export function sanitizeSummaryVisibility(raw: unknown): SummaryVisibilityConfig {
  const result: SummaryVisibilityConfig = { ...DEFAULT_SUMMARY_VISIBILITY };
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    (Object.keys(DEFAULT_SUMMARY_VISIBILITY) as SummaryWidgetId[]).forEach((key) => {
      if (typeof record[key] === 'boolean') {
        result[key] = record[key];
      }
    });
  }

  const anyVisible = Object.values(result).some(Boolean);
  if (!anyVisible) {
    return { ...DEFAULT_SUMMARY_VISIBILITY };
  }
  return result;
}

export function countVisibleSummaryWidgets(config: SummaryVisibilityConfig): number {
  return Object.values(config).filter(Boolean).length;
}

export function getSummaryStorageKey(tenantId: string, profileId: string): string {
  return `tukiosco_summary_prefs_v2:${tenantId}:${profileId}`;
}
