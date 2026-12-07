import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  PackageCheck,
  Pencil,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  UserCog,
  Wallet,
} from 'lucide-react';
import {
  SETTLE_PAYMENT_METHODS,
  computeSalesLedgerPartitions,
  filterSalesByTimeRange,
  formatARS,
  getTimeRangeBounds,
  toLocalDateInputValue,
  type SettlePaymentMethod,
  type TimeRangePreset,
} from '../lib/analytics';
import { canDeleteSaleItem, canEditSaleItem } from '../lib/permissions';
import { Button } from './ui/Button';
import { CompactFilterBar } from './ui/CompactFilterBar';
import { Badge, Card, Input, Select } from './ui/Surface';
import type { CurrencyCode, SaleItem, UserRole } from '../types';

export type SalesPeriodPreset = TimeRangePreset | 'all';
export type LedgerSectionFilter =
  | 'all'
  | 'ventas'
  | 'fiados'
  | 'proveedores'
  | 'envases';

interface SalesTablesViewProps {
  sales: SaleItem[];
  tenantName: string;
  userRole: UserRole;
  isPaused: boolean;
  nowMs: number;
  sourceLabels: Record<string, string>;
  currency?: CurrencyCode;
  settlingFiadoId: string | null;
  returningEnvaseId: string | null;
  onEditSale: (item: SaleItem) => void;
  onDeleteSale: (item: SaleItem) => void;
  onSettleFiado: (
    items: SaleItem[],
    paidMethod: SettlePaymentMethod
  ) => void;
  onReturnEnvase: (item: SaleItem) => void;
  onManageFiadoCustomer?: (customerName: string, customerKey: string) => void;
  /** False while the list only contains the recent sync window. */
  historyComplete?: boolean;
  historyLoading?: boolean;
  onLoadHistory?: () => void;
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
  })} · ${d.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function formatTimeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SalesTablesView({
  sales,
  tenantName,
  userRole,
  isPaused,
  nowMs,
  sourceLabels,
  currency = 'ARS',
  settlingFiadoId,
  returningEnvaseId,
  onEditSale,
  onDeleteSale,
  onSettleFiado,
  onReturnEnvase,
  onManageFiadoCustomer,
  historyComplete = true,
  historyLoading = false,
  onLoadHistory,
}: SalesTablesViewProps) {
  const fmt = (amount: number) => formatARS(amount, currency);
  const [periodPreset, setPeriodPreset] = useState<SalesPeriodPreset>('today');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toLocalDateInputValue(d.getTime());
  });
  const [customTo, setCustomTo] = useState<string>(() => toLocalDateInputValue(Date.now()));
  const [searchQuery, setSearchQuery] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<string>('ALL');
  const [activeSection, setActiveSection] = useState<LedgerSectionFilter>('all');
  const [exportingExcel, setExportingExcel] = useState(false);

  async function handleDownloadExcel() {
    if (filteredItems.length === 0 || exportingExcel) return;
    setExportingExcel(true);
    try {
      const { exportSalesToExcel } = await import('../utils/excelExport');
      exportSalesToExcel(filteredItems, tenantName);
    } finally {
      setExportingExcel(false);
    }
  }

  const periodLabel = useMemo(() => {
    if (periodPreset === 'all') return 'Todo';
    return getTimeRangeBounds({
      preset: periodPreset,
      customFrom,
      customTo,
      nowMs,
    }).label;
  }, [periodPreset, customFrom, customTo, nowMs]);

  const filteredItems = useMemo(() => {
    const byTime =
      periodPreset === 'all'
        ? sales
        : filterSalesByTimeRange(sales, {
            preset: periodPreset,
            customFrom,
            customTo,
            nowMs,
          });

    const q = searchQuery.trim().toLowerCase();
    return byTime.filter((item) => {
      if (paymentFilter !== 'ALL') {
        if (item.entryType === 'envase_cliente' || item.entryType === 'devolucion_envases') {
          return false;
        }
        if (item.paymentMethod !== paymentFilter) return false;
      }
      if (q) {
        const haystack = `${item.productName} ${item.category} ${item.createdByName} ${
          item.customerName || ''
        } ${item.supplierName || ''} ${item.comprobante || ''} ${item.paymentMethod} ${
          item.rawTranscript || ''
        }`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [sales, periodPreset, customFrom, customTo, nowMs, searchQuery, paymentFilter]);

  const partitions = useMemo(
    () => computeSalesLedgerPartitions(filteredItems),
    [filteredItems]
  );

  const hasActiveFilters =
    periodPreset !== 'today' || searchQuery.trim() !== '' || paymentFilter !== 'ALL';

  function resetFilters() {
    setPeriodPreset('today');
    setSearchQuery('');
    setPaymentFilter('ALL');
    setActiveSection('all');
  }

  const allowDelete = canDeleteSaleItem(userRole);
  const envasesCount = partitions.envasesMeDeben.length;

  const showVentas = activeSection === 'all' || activeSection === 'ventas';
  const showFiados = activeSection === 'all' || activeSection === 'fiados';
  const showProveedores = activeSection === 'all' || activeSection === 'proveedores';
  const showEnvases = activeSection === 'all' || activeSection === 'envases';

  return (
    <div className="space-y-5">
      {/* Header + Compact Filters + Excel Download */}
      <Card className="space-y-3 p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base font-semibold text-foreground sm:text-lg">
              Movimientos y descarga en Excel
            </h2>
            <p className="text-xs text-muted-foreground">
              {userRole === 'operador'
                ? 'Perfil Cajero: podés editar lo cargado en la última hora.'
                : 'Ventas, fiados, proveedores/compras y envases separados sin mezclar nada.'}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleDownloadExcel()}
            disabled={filteredItems.length === 0 || exportingExcel}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingExcel ? 'Generando...' : `Excel (${filteredItems.length})`}</span>
          </Button>
        </div>

        {periodPreset === 'all' && !historyComplete && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
            <span className="text-xs text-amber-800 dark:text-amber-200">
              Estás viendo los movimientos recientes (últimos meses). Para ver el
              historial completo, cargalo una vez.
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onLoadHistory?.()}
              disabled={historyLoading}
            >
              <span>{historyLoading ? 'Cargando...' : 'Cargar historial'}</span>
            </Button>
          </div>
        )}

        <CompactFilterBar
          ariaLabel="Filtrar planilla por fecha"
          label="Cuándo:"
          showCalendarIcon
          value={periodPreset}
          onChange={setPeriodPreset}
          options={[
            { id: 'today', label: 'Hoy' },
            { id: 'week', label: 'Semana' },
            { id: 'month', label: 'Mes' },
            { id: 'all', label: 'Todo' },
            { id: 'custom', label: 'Rango' },
          ]}
          rightSlot={
            <div className="flex items-center gap-1.5">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  aria-label="Limpiar filtros"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="hidden sm:inline">Limpiar</span>
                </button>
              )}
              <Badge variant="outline" className="font-mono-num text-[0.6875rem]">
                {periodLabel} · {filteredItems.length}
              </Badge>
            </div>
          }
          customDateRange={{
            open: periodPreset === 'custom',
            from: customFrom,
            to: customTo,
            onFromChange: setCustomFrom,
            onToChange: setCustomTo,
            fromAriaLabel: 'Fecha desde en planilla',
            toAriaLabel: 'Fecha hasta en planilla',
          }}
          className="border-border/80 bg-muted/20 p-2 sm:p-2.5"
        />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className="relative sm:col-span-7">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Buscar producto, cliente, proveedor o cajero"
              placeholder="Buscar producto, cliente, proveedor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 pl-8 text-xs sm:text-sm"
            />
          </div>
          <div className="sm:col-span-5">
            <Select
              aria-label="Filtrar por medio de pago"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="h-9 text-xs sm:text-sm"
            >
              <option value="ALL">Todos los medios</option>
              <option value="Efectivo">Efectivo</option>
              <option value="Mercado Pago">Mercado Pago</option>
              <option value="Transferencia">Transferencia</option>
              <option value="Tarjeta">Tarjeta</option>
              <option value="Fiado">Fiado</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Category Switcher Bar (Mobile-Compact Horizontal Strip) */}
      <CompactFilterBar
        ariaLabel="Elegir qué tabla ver"
        value={activeSection}
        onChange={setActiveSection}
        options={[
          { id: 'all', label: 'Las 4 tablas', count: filteredItems.length },
          { id: 'ventas', label: 'Ventas', count: partitions.ventas.length },
          { id: 'fiados', label: 'Fiados', count: partitions.fiados.length },
          { id: 'proveedores', label: 'Proveedores', count: partitions.proveedoresYGastos.length },
          { id: 'envases', label: 'Envases', count: envasesCount },
        ]}
      />

      {/* Contextual Mini-Summary Strip (aligned with selected ledger section, saving mobile scroll) */}
      {activeSection === 'all' ? (
        <div
          aria-label="Mini-resumen general de la planilla"
          className="grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-xl border border-border bg-card md:grid-cols-4 md:divide-y-0"
        >
          <div className="px-3 py-2.5 sm:px-4">
            <p className="text-[0.6875rem] font-medium text-muted-foreground">
              Ventas ({partitions.summary.ventasCount})
            </p>
            <p className="font-mono-num mt-0.5 text-sm font-bold text-foreground sm:text-base">
              {fmt(partitions.summary.ventasTotal)}
            </p>
          </div>
          <div className="px-3 py-2.5 sm:px-4">
            <p className="text-[0.6875rem] font-medium text-muted-foreground">
              Fiados pend. ({partitions.summary.fiadosPendientesCount})
            </p>
            <p className="font-mono-num mt-0.5 text-sm font-bold text-amber-600 dark:text-amber-400 sm:text-base">
              {fmt(partitions.summary.fiadosPendientesTotal)}
            </p>
          </div>
          <div className="px-3 py-2.5 sm:px-4">
            <p className="text-[0.6875rem] font-medium text-muted-foreground">
              Proveedores ({partitions.summary.proveedoresCount})
            </p>
            <p className="font-mono-num mt-0.5 text-sm font-bold text-foreground sm:text-base">
              {fmt(partitions.summary.proveedoresTotal)}
            </p>
          </div>
          <div className="px-3 py-2.5 sm:px-4">
            <p className="text-[0.6875rem] font-medium text-muted-foreground">
              Envases ({partitions.summary.envasesMeDebenPendingCount} pend.)
            </p>
            <p className="font-mono-num mt-0.5 text-sm font-bold text-primary sm:text-base">
              {partitions.summary.envasesMeDebenUnits} u.
            </p>
          </div>
        </div>
      ) : (
        <div
          aria-label="Mini-resumen de la solapa elegida"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs sm:px-4"
        >
          {activeSection === 'ventas' && (
            <>
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 shrink-0 text-primary" />
                <span className="font-medium text-foreground">
                  Ventas ({partitions.summary.ventasCount})
                </span>
                <span className="font-mono-num font-bold text-foreground">
                  {fmt(partitions.summary.ventasTotal)}
                </span>
              </div>
              <p className="font-mono-num text-[0.6875rem] text-muted-foreground">
                Efvo {fmt(partitions.summary.ventasEfectivo)} · Dig {fmt(partitions.summary.ventasDigital)}
              </p>
            </>
          )}
          {activeSection === 'fiados' && (
            <>
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 shrink-0 text-amber-500" />
                <span className="font-medium text-foreground">
                  Fiados pendientes ({partitions.summary.fiadosPendientesCount})
                </span>
                <span className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                  {fmt(partitions.summary.fiadosPendientesTotal)}
                </span>
              </div>
              <p className="font-mono-num text-[0.6875rem] text-muted-foreground">
                Ya cobrado: <strong className="text-foreground">{fmt(partitions.summary.fiadosCobradosTotal)}</strong>
              </p>
            </>
          )}
          {activeSection === 'proveedores' && (
            <>
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 shrink-0 text-primary" />
                <span className="font-medium text-foreground">
                  Salidas ({partitions.summary.proveedoresCount})
                </span>
                <span className="font-mono-num font-bold text-foreground">
                  {fmt(partitions.summary.proveedoresTotal)}
                </span>
              </div>
              <p className="text-[0.6875rem] text-muted-foreground">
                Pagos a proveedores, remitos y gastos
              </p>
            </>
          )}
          {activeSection === 'envases' && (
            <>
              <div className="flex items-center gap-2">
                <PackageCheck className="h-4 w-4 shrink-0 text-primary" />
                <span className="font-medium text-foreground">
                  Envases que nos deben ({partitions.summary.envasesMeDebenPendingCount} pend.)
                </span>
                <span className="font-mono-num font-bold text-primary">
                  {partitions.summary.envasesMeDebenUnits} u.
                </span>
              </div>
              <p className="text-[0.6875rem] text-muted-foreground">
                Solo clientes que deben devolver
              </p>
            </>
          )}
        </div>
      )}

      {/* TABLE 1: VENTAS */}
      {showVentas && (
        <Card className="space-y-4 p-4 sm:p-6" aria-label="Tabla de ventas cobradas">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ShoppingBag className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  1. Ventas cobradas
                </h3>
                <p className="text-xs text-muted-foreground">
                  Detalle de qué se vendió, cantidad, precio y medio de pago.
                </p>
              </div>
            </div>
            <Badge variant="success" className="font-mono-num">
              Total: {fmt(partitions.summary.ventasTotal)}
            </Badge>
          </div>

          {partitions.ventas.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
              No hay ventas cobradas con los filtros actuales.
            </p>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {partitions.ventas.map((item) => {
                  const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border bg-muted/20 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground">
                            {item.quantity}x {item.productName}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {fmt(item.unitPrice)} c/u · {item.paymentMethod}
                            {item.paymentMethodInferred ? (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="No se dictó el medio de pago; se usó el valor por defecto."
                              >
                                {' '}
                                · asumido
                              </span>
                            ) : null}
                            {item.fiadoPaid ? ` · Ex-fiado de ${item.customerName}` : ''}
                          </p>
                        </div>
                        <p className="font-mono-num shrink-0 text-sm font-bold text-foreground">
                          {fmt(item.totalPrice)}
                        </p>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between border-t border-border pt-2 text-xs">
                        <span className="text-muted-foreground">
                          {formatDateTimeShort(item.createdAt)} · {item.createdByName}
                        </span>
                        <div className="flex items-center gap-2">
                          {perm.allowed ? (
                            <button
                              type="button"
                              onClick={() => onEditSale(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>
                                {userRole === 'operador' ? `${perm.remainingMinutes}m` : 'Editar'}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Lock className="h-3 w-3" />
                              <span>&gt;1h</span>
                            </span>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={() => onDeleteSale(item)}
                              aria-label={`Eliminar ${item.productName}`}
                              className="p-1 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-3">Fecha y Hora</th>
                      <th className="py-2.5 pr-3">Qué se vendió</th>
                      <th className="py-2.5 pr-3 text-right">Cant.</th>
                      <th className="py-2.5 pr-3 text-right">Unit.</th>
                      <th className="py-2.5 pr-3 text-right">Total</th>
                      <th className="py-2.5 pr-3">Cobro</th>
                      <th className="py-2.5 pr-3">Canal / Cajero</th>
                      <th className="py-2.5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {partitions.ventas.map((item) => {
                      const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                      return (
                        <tr key={item.id} className="hover:bg-muted/30">
                          <td className="py-2.5 pr-3 font-mono-num text-xs text-muted-foreground">
                            {formatDateTimeShort(item.createdAt)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-foreground">{item.productName}</p>
                            <p className="text-xs text-muted-foreground">
                              {item.category}
                              {item.fiadoPaid && item.customerName
                                ? ` · Fiado cobrado a ${item.customerName}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-foreground">
                            {item.quantity}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-foreground">
                            {fmt(item.unitPrice)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-foreground">
                            {fmt(item.totalPrice)}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-foreground">
                            {item.paymentMethod}
                            {item.paymentMethodInferred ? (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="No se dictó el medio de pago; se usó el valor por defecto."
                              >
                                {' '}
                                · asumido
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                            <p className="text-foreground">
                              {sourceLabels[item.source] || item.source}
                            </p>
                            <p>{item.createdByName}</p>
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {perm.allowed ? (
                                <button
                                  type="button"
                                  onClick={() => onEditSale(item)}
                                  aria-label={`Editar ${item.productName}`}
                                  title={perm.reason}
                                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>
                                    {userRole === 'operador'
                                      ? `${perm.remainingMinutes}m`
                                      : 'Editar'}
                                  </span>
                                </button>
                              ) : (
                                <span
                                  className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                                  title={perm.reason}
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                  <span>&gt;1h</span>
                                </span>
                              )}
                              {allowDelete && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteSale(item)}
                                  aria-label={`Eliminar ${item.productName}`}
                                  className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {/* TABLE 2: FIADOS */}
      {showFiados && (
        <Card
          className="space-y-4 p-4 sm:p-6"
          aria-label="Tabla de fiados y quién me debe plata"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  2. Fiados · Quién me debe plata
                </h3>
                <p className="text-xs text-muted-foreground">
                  Cuentas abiertas y fiados ya cobrados. Podés cobrar cualquiera en 1 clic.
                </p>
              </div>
            </div>
            <Badge variant="warning" className="font-mono-num">
              Pendiente: {fmt(partitions.summary.fiadosPendientesTotal)}
            </Badge>
          </div>

          {partitions.fiados.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
              No hay fiados registrados con estos filtros.
            </p>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {partitions.fiados.map((item) => {
                  const isBusy = settlingFiadoId === item.id;
                  const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                  return (
                    <div
                      key={item.id}
                      className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-foreground">
                              {item.customerName || 'Cliente sin nombre'}
                            </p>
                            {userRole === 'owner' && onManageFiadoCustomer && item.customerName && (
                              <button
                                type="button"
                                onClick={() =>
                                  onManageFiadoCustomer(
                                    item.customerName!,
                                    item.customerKey || item.customerName!.trim().toLowerCase()
                                  )
                                }
                                title="Renombrar o gestionar privacidad"
                                className="rounded p-0.5 text-muted-foreground hover:text-primary"
                              >
                                <UserCog className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <Badge variant={item.entryType === 'cobro_fiado' || item.fiadoPaid ? 'success' : 'warning'}>
                              {item.entryType === 'cobro_fiado'
                                ? `Abono (${item.paymentMethod})`
                                : item.fiadoPaid
                                ? `Cobrado (${item.paymentMethod})`
                                : 'Pendiente'}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.quantity}x {item.productName} · {formatDateTimeShort(item.createdAt)}
                          </p>
                        </div>
                        <p className="font-mono-num shrink-0 text-sm font-bold text-amber-600 dark:text-amber-400">
                          {fmt(item.totalPrice)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                        {!item.fiadoPaid && item.entryType !== 'cobro_fiado' ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[0.6875rem] text-muted-foreground">Cobrar:</span>
                            {SETTLE_PAYMENT_METHODS.map(
                              (method) => (
                                <button
                                  key={method}
                                  type="button"
                                  disabled={isBusy || isPaused}
                                  onClick={() => onSettleFiado([item], method)}
                                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[0.6875rem] font-medium text-foreground hover:border-primary hover:text-primary disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3 w-3 text-primary" />
                                  <span>{method}</span>
                                </button>
                              )
                            )}
                          </div>
                        ) : (
                          <span className="text-[0.6875rem] text-muted-foreground">
                            Anotó: {item.createdByName}
                          </span>
                        )}
                        <div className="flex items-center gap-1.5">
                          {perm.allowed && (
                            <button
                              type="button"
                              onClick={() => onEditSale(item)}
                              aria-label={`Editar fiado de ${item.customerName || item.productName}`}
                              className="rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-accent"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                          {allowDelete && (
                            <button
                              type="button"
                              onClick={() => onDeleteSale(item)}
                              aria-label={`Eliminar fiado de ${item.customerName || item.productName}`}
                              className="p-1 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-3">Cliente</th>
                      <th className="py-2.5 pr-3">Qué llevó</th>
                      <th className="py-2.5 pr-3">Fecha</th>
                      <th className="py-2.5 pr-3 text-right">Monto</th>
                      <th className="py-2.5 pr-3">Estado</th>
                      <th className="py-2.5 pr-3">Anotó</th>
                      <th className="py-2.5 text-right">Cobrar / Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {partitions.fiados.map((item) => {
                      const isBusy = settlingFiadoId === item.id;
                      const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                      return (
                        <tr key={item.id} className="hover:bg-muted/30">
                          <td className="py-2.5 pr-3 font-semibold text-foreground">
                            <div className="flex items-center gap-1.5">
                              <span>{item.customerName || 'Cliente sin nombre'}</span>
                              {userRole === 'owner' && onManageFiadoCustomer && item.customerName && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onManageFiadoCustomer(
                                      item.customerName!,
                                      item.customerKey || item.customerName!.trim().toLowerCase()
                                    )
                                  }
                                  title="Unificar o exportar datos del cliente"
                                  className="rounded p-0.5 text-muted-foreground hover:text-primary"
                                >
                                  <UserCog className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-foreground">
                            {item.quantity}x {item.productName}
                          </td>
                          <td className="py-2.5 pr-3 font-mono-num text-xs text-muted-foreground">
                            {formatDateTimeShort(item.createdAt)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-amber-600 dark:text-amber-400">
                            {fmt(item.totalPrice)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {item.entryType === 'cobro_fiado' ? (
                              <Badge variant="success">Abono ({item.paymentMethod})</Badge>
                            ) : item.fiadoPaid ? (
                              <Badge variant="success">
                                Cobrado ({item.paymentMethod})
                              </Badge>
                            ) : (
                              <Badge variant="warning">Pendiente</Badge>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                            {item.createdByName}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!item.fiadoPaid &&
                                item.entryType !== 'cobro_fiado' &&
                                SETTLE_PAYMENT_METHODS.map(
                                  (method) => (
                                    <button
                                      key={method}
                                      type="button"
                                      disabled={isBusy || isPaused}
                                      onClick={() => onSettleFiado([item], method)}
                                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3 w-3 text-primary" />
                                      <span>{method === 'Mercado Pago' ? 'MP' : method}</span>
                                    </button>
                                  )
                                )}
                              {perm.allowed && (
                                <button
                                  type="button"
                                  onClick={() => onEditSale(item)}
                                  aria-label={`Editar fiado ${item.customerName || item.productName}`}
                                  className="rounded-md border border-border p-1.5 text-foreground hover:bg-accent"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                              {allowDelete && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteSale(item)}
                                  aria-label={`Eliminar fiado ${item.customerName || item.productName}`}
                                  className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {/* TABLE 3: PROVEEDORES Y GASTOS */}
      {showProveedores && (
        <Card
          className="space-y-4 p-4 sm:p-6"
          aria-label="Tabla de pagos a proveedores y gastos"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Truck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  3. Pagos a Proveedores y Gastos
                </h3>
                <p className="text-xs text-muted-foreground">
                  Todo lo que pagaste a proveedores, repartos y salidas de caja chica.
                </p>
              </div>
            </div>
            <Badge variant="outline" className="font-mono-num">
              Total pagado: -{fmt(partitions.summary.proveedoresTotal)}
            </Badge>
          </div>

          {partitions.proveedoresYGastos.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
              No hay pagos a proveedores ni gastos registrados con estos filtros.
            </p>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {partitions.proveedoresYGastos.map((item) => {
                  const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border bg-muted/20 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-medium text-foreground">{item.productName}</p>
                            {item.comprobante && (
                              <Badge variant="outline">{item.comprobante}</Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.paymentMethod} · {formatDateTimeShort(item.createdAt)} ·{' '}
                            {item.createdByName}
                          </p>
                        </div>
                        <p className="font-mono-num shrink-0 text-sm font-bold text-amber-600 dark:text-amber-400">
                          -{fmt(item.totalPrice)}
                        </p>
                      </div>
                      <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-border pt-2">
                        {perm.allowed && (
                          <button
                            type="button"
                            onClick={() => onEditSale(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Editar</span>
                          </button>
                        )}
                        {allowDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteSale(item)}
                            aria-label={`Eliminar pago ${item.productName}`}
                            className="p-1 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-3">Fecha y Hora</th>
                      <th className="py-2.5 pr-3">Proveedor / Concepto</th>
                      <th className="py-2.5 pr-3">Medio de pago</th>
                      <th className="py-2.5 pr-3 text-right">Monto pagado</th>
                      <th className="py-2.5 pr-3">Registró</th>
                      <th className="py-2.5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {partitions.proveedoresYGastos.map((item) => {
                      const perm = canEditSaleItem(userRole, item.createdAt, nowMs);
                      return (
                        <tr key={item.id} className="hover:bg-muted/30">
                          <td className="py-2.5 pr-3 font-mono-num text-xs text-muted-foreground">
                            {formatDateTimeShort(item.createdAt)}
                          </td>
                          <td className="py-2.5 pr-3 font-medium text-foreground">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{item.productName}</span>
                              {item.comprobante && (
                                <Badge variant="outline">{item.comprobante}</Badge>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-foreground">
                            {item.paymentMethod}
                            {item.paymentMethodInferred ? (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="No se dictó el medio de pago; se usó el valor por defecto."
                              >
                                {' '}
                                · asumido
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num font-semibold text-amber-600 dark:text-amber-400">
                            -{fmt(item.totalPrice)}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                            {item.createdByName}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {perm.allowed ? (
                                <button
                                  type="button"
                                  onClick={() => onEditSale(item)}
                                  aria-label={`Editar pago ${item.productName}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Editar</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                  <Lock className="h-3.5 w-3.5" />
                                  <span>&gt;1h</span>
                                </span>
                              )}
                              {allowDelete && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteSale(item)}
                                  aria-label={`Eliminar pago ${item.productName}`}
                                  className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {/* TABLE 4: ENVASES (SOLO CLIENTES QUE NOS DEBEN) */}
      {showEnvases && (
        <Card className="space-y-4 p-4 sm:p-6" aria-label="Control de envases retornables">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <PackageCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  4. Envases retornables · Quién nos debe
                </h3>
                <p className="text-xs text-muted-foreground">
                  Cajones, canastas, botellones o sifones prestados a clientes y sus devoluciones.
                </p>
              </div>
            </div>
            <Badge variant="outline" className="font-mono-num">
              Pendientes: {partitions.summary.envasesMeDebenUnits} u.
            </Badge>
          </div>

          {partitions.envasesMeDeben.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
              Ningún cliente nos debe envases en este filtro.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {partitions.envasesMeDeben.map((item) => {
                const isBusy = returningEnvaseId === item.id;
                const isReturnEntry = item.entryType === 'devolucion_envases';
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/15 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-semibold text-foreground sm:text-sm">
                          {item.customerName || 'Cliente'}
                        </p>
                        <Badge
                          variant={
                            isReturnEntry || item.envaseReturned ? 'success' : 'warning'
                          }
                        >
                          {isReturnEntry
                            ? 'Devolución'
                            : item.envaseReturned
                            ? 'Devuelto'
                            : 'Pendiente'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <strong className="font-mono-num text-foreground">
                          {item.quantity} u.
                        </strong>{' '}
                        · {item.productName} · {formatTimeOnly(item.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!isReturnEntry && !item.envaseReturned && (
                        <button
                          type="button"
                          disabled={isBusy || isPaused}
                          onClick={() => onReturnEnvase(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3 text-primary" />
                          <span>Marcar devuelto</span>
                        </button>
                      )}
                      {allowDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteSale(item)}
                          aria-label={`Eliminar envase de ${item.customerName || 'cliente'}`}
                          className="rounded-md p-1 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
