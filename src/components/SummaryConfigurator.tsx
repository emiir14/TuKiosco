import type { ReactNode } from 'react';
import {
  ArrowRight,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  SUMMARY_WIDGET_OPTIONS,
  countVisibleSummaryWidgets,
  type SummaryVisibilityConfig,
  type SummaryWidgetId,
} from '../lib/summaryConfig';
import { Button } from './ui/Button';
import { Card } from './ui/Surface';

interface SummaryConfiguratorProps {
  visibility: SummaryVisibilityConfig;
  onToggleWidget: (id: SummaryWidgetId) => void;
  onResetAll: () => void;
  onGoToOverview: () => void;
}

function getWidgetMeta(id: SummaryWidgetId) {
  return (
    SUMMARY_WIDGET_OPTIONS.find((w) => w.id === id) || {
      id,
      label: id,
      description: '',
      group: 'caja' as const,
    }
  );
}

function SingleScreenWireframeModule({
  id,
  active,
  canRemove,
  colSpanClass = '',
  onToggle,
  children,
}: {
  id: SummaryWidgetId;
  active: boolean;
  canRemove: boolean;
  colSpanClass?: string;
  onToggle: (id: SummaryWidgetId) => void;
  children: ReactNode;
}) {
  const meta = getWidgetMeta(id);
  const isLastEnabled = active && !canRemove;

  return (
    <div
      className={`flex flex-col justify-between rounded-xl border p-3.5 transition-all sm:p-4 ${colSpanClass} ${
        active
          ? 'border-primary/35 bg-card shadow-2xs'
          : 'border-dashed border-border bg-muted/20 opacity-65 hover:opacity-95'
      }`}
    >
      {/* Checkbox right at the top of each module card */}
      <label
        className={`flex items-start justify-between gap-3 border-b pb-2.5 ${
          isLastEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
        } ${active ? 'border-border' : 'border-dashed border-border/80'}`}
        title={
          isLastEnabled
            ? 'Debe quedar al menos 1 módulo visible en tu Resumen'
            : active
            ? `Destildar para ocultar ${meta.label}`
            : `Tildar para mostrar ${meta.label}`
        }
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <input
            type="checkbox"
            checked={active}
            disabled={isLastEnabled}
            onChange={() => onToggle(id)}
            aria-label={meta.label}
            className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          />
          <div className="min-w-0">
            <span
              className={`block truncate text-xs font-semibold sm:text-sm ${
                active ? 'text-foreground' : 'text-muted-foreground line-through'
              }`}
            >
              {meta.label}
            </span>
            <span className="block text-[0.6875rem] leading-snug text-muted-foreground">
              {meta.description}
            </span>
          </div>
        </div>

        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-semibold ${
            active
              ? 'bg-primary/12 text-primary'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {active ? 'Visible' : 'Oculto'}
        </span>
      </label>

      {/* Wireframe visual placeholder inside each module card */}
      <div className="mt-3">
        {active ? (
          children
        ) : (
          <div className="flex items-center justify-center rounded-lg border border-dashed border-border/80 bg-background/40 py-4 text-xs text-muted-foreground">
            {id === 'cashierPerformance'
              ? 'Desactivado por defecto · Tildá arriba si querés verlo en tu Resumen'
              : 'Oculto en tu Resumen · Tildá arriba para volver a mostrarlo'}
          </div>
        )}
      </div>
    </div>
  );
}

export function SummaryConfigurator({
  visibility,
  onToggleWidget,
  onResetAll,
  onGoToOverview,
}: SummaryConfiguratorProps) {
  const visibleCount = countVisibleSummaryWidgets(visibility);
  const totalCount = SUMMARY_WIDGET_OPTIONS.length;
  const canRemove = visibleCount > 1;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <Card className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  Módulos visibles en el Resumen
                </h3>
                <span className="font-mono-num text-xs text-muted-foreground">
                  · {visibleCount} de {totalCount} activos
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Tocá el casillero arriba de cada bloque para mostrarlo u ocultarlo en tu pantalla
                principal.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button variant="secondary" size="sm" onClick={onResetAll}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar todo</span>
            </Button>
            <Button variant="primary" size="sm" onClick={onGoToOverview}>
              <span>Ver mi Resumen</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Single Unified Full-Width Wireframe Screen */}
      <div className="space-y-4 rounded-xl border border-border bg-muted/25 p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <p className="text-xs font-semibold text-foreground">
            Vista previa interactiva de tu Resumen
          </p>
          <span className="text-[0.6875rem] text-muted-foreground">
            Se guarda automáticamente en este dispositivo
          </span>
        </div>
        {/* 1. Quick Capture Bar */}
        <SingleScreenWireframeModule
          id="quickCapture"
          active={visibility.quickCapture}
          canRemove={canRemove}
          onToggle={onToggleWidget}
        >
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="h-7 flex-1 rounded-md border border-border bg-muted/45" />
              <div className="h-7 w-20 rounded-md bg-muted" />
              <div className="h-7 w-24 rounded-md bg-primary/80" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="h-5 w-24 rounded bg-muted/70" />
              <span className="h-5 w-28 rounded bg-muted/70" />
              <span className="h-5 w-20 rounded bg-muted/70" />
            </div>
          </div>
        </SingleScreenWireframeModule>

        {/* 2. KPI 4-card Grid */}
        <SingleScreenWireframeModule
          id="kpis"
          active={visibility.kpis}
          canRemove={canRemove}
          onToggle={onToggleWidget}
        >
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {['Ventas del período', 'Efectivo en cajón', 'Gastos / Pagos', 'Fiado por cobrar'].map(
              (kpiLabel) => (
                <div
                  key={kpiLabel}
                  className="rounded-lg border border-border bg-muted/30 p-2.5"
                >
                  <p className="truncate text-[0.625rem] text-muted-foreground">{kpiLabel}</p>
                  <div className="mt-2 h-3.5 w-16 rounded bg-foreground/20" />
                </div>
              )
            )}
          </div>
        </SingleScreenWireframeModule>

        {/* 3. Row 1: Hourly Chart (7 cols) + Recent Feed (5 cols) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SingleScreenWireframeModule
            id="hourlyChart"
            active={visibility.hourlyChart}
            canRemove={canRemove}
            colSpanClass="lg:col-span-7"
            onToggle={onToggleWidget}
          >
            <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
              <div className="flex h-20 items-end gap-2">
                {[30, 56, 44, 78, 52, 92, 62, 38].map((pct, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-t bg-primary/55"
                    style={{ height: `${pct}%` }}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between font-mono-num text-[0.6rem] text-muted-foreground">
                <span>08h</span>
                <span>12h</span>
                <span>16h</span>
                <span>20h</span>
              </div>
            </div>
          </SingleScreenWireframeModule>

          <SingleScreenWireframeModule
            id="recentFeed"
            active={visibility.recentFeed}
            canRemove={canRemove}
            colSpanClass="lg:col-span-5"
            onToggle={onToggleWidget}
          >
            <div className="space-y-2">
              {[1, 2, 3, 4].map((r) => (
                <div
                  key={r}
                  className="flex items-center justify-between rounded-md bg-muted/30 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="h-4 w-4 rounded-full bg-primary/25" />
                    <span className="h-2.5 w-24 rounded bg-foreground/20" />
                  </div>
                  <span className="h-2.5 w-10 rounded bg-primary/45" />
                </div>
              ))}
            </div>
          </SingleScreenWireframeModule>
        </div>

        {/* 5. Row 2: Shifts (7 cols) + Donut & Top Products (5 cols) */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <SingleScreenWireframeModule
            id="shiftsAndAttendance"
            active={visibility.shiftsAndAttendance}
            canRemove={canRemove}
            colSpanClass="lg:col-span-7"
            onToggle={onToggleWidget}
          >
            <div className="space-y-2">
              {['Turno Mañana (07–13h)', 'Turno Tarde (13–20h)', 'Turno Noche (20–00h)'].map((t) => (
                <div
                  key={t}
                  className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/25 px-3 py-2"
                >
                  <span className="text-[0.6875rem] font-medium text-muted-foreground">{t}</span>
                  <span className="h-2.5 w-24 rounded bg-primary/35" />
                </div>
              ))}
            </div>
          </SingleScreenWireframeModule>

          <div className="space-y-4 lg:col-span-5">
            <SingleScreenWireframeModule
              id="paymentDonut"
              active={visibility.paymentDonut}
              canRemove={canRemove}
              onToggle={onToggleWidget}
            >
              <div className="flex items-center gap-4 py-1">
                <div className="h-12 w-12 shrink-0 rounded-full border-[5px] border-primary/65 border-r-amber-500/70" />
                <div className="flex-1 space-y-2">
                  <div className="h-2.5 w-full rounded bg-muted" />
                  <div className="h-2.5 w-3/4 rounded bg-muted" />
                </div>
              </div>
            </SingleScreenWireframeModule>

            <SingleScreenWireframeModule
              id="topProducts"
              active={visibility.topProducts}
              canRemove={canRemove}
              onToggle={onToggleWidget}
            >
              <div className="space-y-2">
                <div className="h-2.5 w-11/12 rounded bg-primary/60" />
                <div className="h-2.5 w-8/12 rounded bg-primary/40" />
                <div className="h-2.5 w-5/12 rounded bg-primary/25" />
              </div>
            </SingleScreenWireframeModule>
          </div>
        </div>

        {/* 6. Cashier Performance */}
        <SingleScreenWireframeModule
          id="cashierPerformance"
          active={visibility.cashierPerformance}
          canRemove={canRemove}
          onToggle={onToggleWidget}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {['Cajero Turno Mañana', 'Cajero Turno Tarde'].map((c) => (
              <div
                key={c}
                className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/25 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className="h-5 w-5 rounded-full bg-primary/25" />
                  <span className="text-[0.6875rem] text-muted-foreground">{c}</span>
                </div>
                <span className="h-2.5 w-12 rounded bg-emerald-500/35" />
              </div>
            ))}
          </div>
        </SingleScreenWireframeModule>

        {/* 7. Fiado */}
        <SingleScreenWireframeModule
          id="fiado"
          active={visibility.fiado}
          canRemove={canRemove}
          onToggle={onToggleWidget}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {['Juan (Taller)', 'Marta (Vecina)'].map((cl) => (
              <div
                key={cl}
                className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/25 px-3 py-2"
              >
                <span className="text-[0.6875rem] text-muted-foreground">{cl}</span>
                <span className="h-4 w-16 rounded bg-amber-500/30" />
              </div>
            ))}
          </div>
        </SingleScreenWireframeModule>

      </div>
    </div>
  );
}
