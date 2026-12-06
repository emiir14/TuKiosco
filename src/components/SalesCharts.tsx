import { useEffect, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  computeCashierComparison,
  computeHourlyPulse,
  computePaymentBreakdown,
  computeShiftComparison,
  computeTopProducts,
  formatARS,
  getInitials,
  isEnvaseItem,
  isExpenseItem,
} from '../lib/analytics';
import {
  DEFAULT_SUMMARY_VISIBILITY,
  type SummaryVisibilityConfig,
} from '../lib/summaryConfig';
import { Badge, Card } from './ui/Surface';
import type { CurrencyCode, SaleItem, TenantProfile } from '../types';

interface SalesChartsProps {
  sales: SaleItem[];
  profiles?: TenantProfile[];
  nowMs?: number;
  periodLabel?: string;
  aggregateAllDays?: boolean;
  visibility?: SummaryVisibilityConfig;
  currency?: CurrencyCode;
}

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

export function SalesCharts({
  sales,
  profiles = [],
  nowMs,
  periodLabel = 'Hoy',
  aggregateAllDays = false,
  visibility = DEFAULT_SUMMARY_VISIBILITY,
  currency = 'ARS',
}: SalesChartsProps) {
  const fmt = (amount: number) => formatARS(amount, currency);
  const prefersReducedMotion = useReducedMotion();
  const [rankBy, setRankBy] = useState<'revenue' | 'units'>('revenue');
  const [selectedHourIdx, setSelectedHourIdx] = useState<number | null>(null);
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [chartLoading, setChartLoading] = useState(!prefersReducedMotion);

  useEffect(() => {
    if (prefersReducedMotion) {
      setChartLoading(false);
      return;
    }
    setChartLoading(true);
    setSelectedHourIdx(null);
    const timer = window.setTimeout(() => {
      setChartLoading(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [periodLabel, sales.length, prefersReducedMotion]);

  const topProducts = computeTopProducts(sales, 5, rankBy);
  const maxTopValue = Math.max(
    1,
    ...topProducts.map((p) => (rankBy === 'revenue' ? p.revenue : p.unitsSold))
  );

  const hourly = computeHourlyPulse(sales, nowMs, { aggregateAllDays });
  const totalHourlyRevenue = hourly.reduce((sum, h) => sum + h.revenue, 0);
  const totalHourlyOps = hourly.reduce((sum, h) => sum + h.count, 0);
  const maxHourlyRevenue = Math.max(1000, ...hourly.map((h) => h.revenue));

  const peakBucket = hourly.reduce(
    (best, curr) => (curr.revenue > best.revenue ? curr : best),
    hourly[0] || {
      hour: 0,
      hourLabel: '—',
      rangeLabel: '—',
      shiftHint: '',
      revenue: 0,
      count: 0,
      avgTicket: 0,
      sharePercent: 0,
    }
  );
  const activeHourBucket =
    selectedHourIdx !== null && hourly[selectedHourIdx]
      ? hourly[selectedHourIdx]
      : null;
  const readoutBucket = activeHourBucket || (peakBucket.revenue > 0 ? peakBucket : null);

  const shifts = computeShiftComparison(sales, nowMs, { aggregateAllDays });
  const maxShiftRevenue = Math.max(1000, ...shifts.map((s) => s.revenue));
  const cashiers = computeCashierComparison(sales, profiles, nowMs, { aggregateAllDays });
  const paymentBreakdown = computePaymentBreakdown(sales);
  const totalSalesRevenue = paymentBreakdown.reduce((sum, p) => sum + p.revenue, 0);

  const recentFeed = sales.slice(0, 5);

  const formatCompactK = (v: number) =>
    v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${Math.round(v)}`;

  // Hourly SVG Area + Line + Column geometry
  const svgW = 640;
  const svgH = 224;
  const padL = 52;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baselineY = padT + plotH;

  const chartPoints = hourly.map((bucket, idx) => {
    const step = hourly.length > 1 ? plotW / (hourly.length - 1) : plotW;
    const x = hourly.length > 1 ? padL + idx * step : padL + plotW / 2;
    const ratio = maxHourlyRevenue > 0 ? bucket.revenue / maxHourlyRevenue : 0;
    const barH = bucket.revenue > 0 ? Math.max(6, ratio * plotH) : 0;
    const y = baselineY - ratio * plotH;
    return {
      ...bucket,
      idx,
      x,
      y,
      barH,
    };
  });

  const smoothLinePath = chartPoints.reduce((acc, pt, idx, arr) => {
    if (idx === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = arr[idx - 1];
    const cpX = ((prev.x + pt.x) / 2).toFixed(1);
    return `${acc} C ${cpX} ${prev.y.toFixed(1)}, ${cpX} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');

  const areaPath =
    chartPoints.length > 0
      ? `${smoothLinePath} L ${chartPoints[chartPoints.length - 1].x.toFixed(1)} ${baselineY} L ${chartPoints[0].x.toFixed(1)} ${baselineY} Z`
      : '';

  // Donut Chart geometry (circumference-based arcs)
  const radius = 64;
  const strokeW = 22;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;
  const donutSlices = paymentBreakdown.map((row, idx) => {
    const pct = totalSalesRevenue > 0 ? row.revenue / totalSalesRevenue : 0;
    const rawLen = pct * circumference;
    const gap = paymentBreakdown.length > 1 ? 4 : 0;
    const dashLen = Math.max(0, rawLen - gap);
    const slice = {
      ...row,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
      dashArray: `${dashLen.toFixed(2)} ${(circumference - dashLen).toFixed(2)}`,
      dashOffset: -cumulativeOffset,
    };
    cumulativeOffset += rawLen;
    return slice;
  });

  const activeSlice =
    hoveredSliceIdx !== null && donutSlices[hoveredSliceIdx]
      ? donutSlices[hoveredSliceIdx]
      : null;

  const showHourly = visibility.hourlyChart;
  const showRecentFeed = visibility.recentFeed;
  const showRow1 = showHourly || showRecentFeed;

  const showShifts = visibility.shiftsAndAttendance;
  const showDonut = visibility.paymentDonut;
  const showTop = visibility.topProducts;
  const showRightColRow2 = showDonut || showTop;
  const showRow2 = showShifts || showRightColRow2;

  const showCashierPerf = visibility.cashierPerformance && cashiers.length > 0;

  if (!showRow1 && !showRow2 && !showCashierPerf) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Row 1: Animated Hourly SVG Area/Bar Chart + Recent Sales */}
      {showRow1 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {showHourly && (
            <Card
              className={`p-5 sm:p-6 ${
                showRecentFeed ? 'lg:col-span-7' : 'lg:col-span-12'
              }`}
            >
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                      Movimiento de caja por hora
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Evolución horaria de recaudación · {periodLabel}
                    </p>
                  </div>
                </div>

                {readoutBucket ? (
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-right">
                    <Flame className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <div>
                      <p className="text-[0.625rem] font-medium text-muted-foreground">
                        {activeHourBucket
                          ? `Franja ${readoutBucket.rangeLabel}`
                          : `Hora pico · ${readoutBucket.rangeLabel}`}
                      </p>
                      <p className="font-mono-num text-xs font-semibold text-foreground">
                        {fmt(readoutBucket.revenue)} · {readoutBucket.count} op(s) ·{' '}
                        {readoutBucket.sharePercent}%
                      </p>
                    </div>
                  </div>
                ) : (
                  <Badge variant="outline">Sin ventas en el período</Badge>
                )}
              </div>

              {/* Compact 3-stat strip */}
              <div className="mb-3 grid grid-cols-3 gap-2 rounded-xl border border-border/80 bg-muted/25 p-2.5 text-xs">
                <div className="px-1">
                  <span className="block text-[0.625rem] text-muted-foreground">
                    Franja pico
                  </span>
                  <span className="font-mono-num font-semibold text-foreground">
                    {peakBucket.revenue > 0 ? peakBucket.rangeLabel : '—'}
                  </span>
                </div>
                <div className="border-x border-border/80 px-2">
                  <span className="block text-[0.625rem] text-muted-foreground">
                    Operaciones
                  </span>
                  <span className="font-mono-num font-semibold text-foreground">
                    {totalHourlyOps} ventas
                  </span>
                </div>
                <div className="px-1 text-right">
                  <span className="block text-[0.625rem] text-muted-foreground">
                    Total del gráfico
                  </span>
                  <span className="font-mono-num font-semibold text-primary">
                    {fmt(totalHourlyRevenue)}
                  </span>
                </div>
              </div>

              {/* Interactive Animated Hourly Chart with Loading Skeleton */}
              <div
                className="rounded-xl border border-border/75 bg-muted/20 p-3"
                role="region"
                aria-label="Gráfico de movimiento de caja por hora"
              >
                {chartLoading ? (
                  <div
                    className="flex h-56 flex-col justify-between p-2"
                    aria-label="Cargando gráfico de movimiento por hora"
                  >
                    <div className="flex flex-1 items-end gap-3 pt-4">
                      {[32, 58, 42, 76, 52, 88, 64, 40].map((h, i) => (
                        <div
                          key={i}
                          className="flex-1 animate-pulse rounded-t-md bg-primary/20"
                          style={{
                            height: `${h}%`,
                            animationDelay: `${i * 60}ms`,
                          }}
                        />
                      ))}
                    </div>
                    <div className="mt-3 flex justify-between gap-2">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                        <span
                          key={n}
                          className="h-2.5 w-8 animate-pulse rounded bg-muted"
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="h-56 w-full select-none overflow-visible"
                      role="img"
                      aria-label={`Gráfico de movimiento de caja por hora en ${periodLabel}`}
                    >
                      <defs>
                        <linearGradient id="tk-hourly-area" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.34" />
                          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>

                      {/* Horizontal grid lines + Y-axis labels */}
                      {[0, 0.5, 1].map((tick) => {
                        const y = baselineY - tick * plotH;
                        const tickVal = Math.round(maxHourlyRevenue * tick);
                        return (
                          <g key={tick}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={svgW - padR}
                              y2={y}
                              stroke="var(--border)"
                              strokeDasharray={tick === 0 ? undefined : '4 4'}
                              strokeWidth="1"
                            />
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="var(--muted-foreground)"
                              className="font-mono-num text-[0.625rem]"
                            >
                              {formatCompactK(tickVal)}
                            </text>
                          </g>
                        );
                      })}

                      {/* Soft gradient area under spline */}
                      {areaPath && (
                        <motion.path
                          key={`area-${periodLabel}-${totalHourlyRevenue}`}
                          d={areaPath}
                          fill="url(#tk-hourly-area)"
                          initial={prefersReducedMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.45,
                            delay: 0.15,
                          }}
                        />
                      )}

                      {/* Background subtle bars growing from baseline */}
                      {chartPoints.map((pt, idx) => {
                        const isPeak =
                          peakBucket.revenue > 0 && pt.hour === peakBucket.hour;
                        const isSelected = selectedHourIdx === idx;
                        const barW = 24;
                        return (
                          <motion.rect
                            key={`bar-${periodLabel}-${pt.hour}`}
                            x={pt.x - barW / 2}
                            y={baselineY - pt.barH}
                            width={barW}
                            height={pt.barH}
                            rx="5"
                            fill={
                              isPeak || isSelected ? 'var(--chart-1)' : 'var(--chart-2)'
                            }
                            fillOpacity={isSelected ? 0.38 : isPeak ? 0.28 : 0.16}
                            style={{ transformOrigin: `${pt.x}px ${baselineY}px` }}
                            initial={prefersReducedMotion ? false : { scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={
                              prefersReducedMotion
                                ? { duration: 0 }
                                : {
                                    duration: 0.4,
                                    delay: idx * 0.045,
                                    ease: [0.16, 1, 0.3, 1],
                                  }
                            }
                          />
                        );
                      })}

                      {/* Animated smooth spline stroke */}
                      {smoothLinePath && (
                        <motion.path
                          key={`line-${periodLabel}-${totalHourlyRevenue}`}
                          d={smoothLinePath}
                          fill="none"
                          stroke="var(--chart-1)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          initial={
                            prefersReducedMotion ? false : { pathLength: 0, opacity: 0.3 }
                          }
                          animate={{ pathLength: 1, opacity: 1 }}
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { duration: 0.65, ease: [0.16, 1, 0.3, 1] }
                          }
                        />
                      )}

                      {/* Data points, X labels & invisible hover columns */}
                      {chartPoints.map((pt, idx) => {
                        const isPeak =
                          peakBucket.revenue > 0 && pt.hour === peakBucket.hour;
                        const isSelected = selectedHourIdx === idx;
                        const hitW = plotW / Math.max(1, chartPoints.length);
                        return (
                          <g
                            key={`pt-${pt.hour}`}
                            className="cursor-pointer"
                            onMouseEnter={() => setSelectedHourIdx(idx)}
                            onMouseLeave={() => setSelectedHourIdx(null)}
                            onClick={() =>
                              setSelectedHourIdx((curr) => (curr === idx ? null : idx))
                            }
                          >
                            <rect
                              x={pt.x - hitW / 2}
                              y={padT}
                              width={hitW}
                              height={plotH + padB}
                              fill="transparent"
                            />
                            {(isSelected || isPeak) && (
                              <line
                                x1={pt.x}
                                y1={pt.y}
                                x2={pt.x}
                                y2={baselineY}
                                stroke="var(--chart-1)"
                                strokeOpacity="0.45"
                                strokeDasharray="3 3"
                              />
                            )}
                            <motion.circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isSelected ? 6 : isPeak ? 5 : pt.revenue > 0 ? 3.8 : 2.5}
                              fill={
                                isSelected || isPeak || pt.revenue > 0
                                  ? 'var(--chart-1)'
                                  : 'var(--muted-foreground)'
                              }
                              stroke="var(--card)"
                              strokeWidth="2"
                              initial={prefersReducedMotion ? false : { scale: 0 }}
                              animate={{ scale: 1 }}
                              transition={
                                prefersReducedMotion
                                  ? { duration: 0 }
                                  : { duration: 0.25, delay: 0.25 + idx * 0.04 }
                              }
                            />
                            {isPeak && (
                              <text
                                x={pt.x}
                                y={Math.max(12, pt.y - 11)}
                                textAnchor="middle"
                                fill="var(--primary)"
                                className="text-[0.625rem] font-bold"
                              >
                                Pico
                              </text>
                            )}
                            <text
                              x={pt.x}
                              y={svgH - 8}
                              textAnchor="middle"
                              fill={
                                isSelected || isPeak
                                  ? 'var(--foreground)'
                                  : 'var(--muted-foreground)'
                              }
                              className={`font-mono-num text-[0.65625rem] ${
                                isSelected || isPeak ? 'font-bold' : 'font-medium'
                              }`}
                            >
                              {pt.hourLabel}
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[0.6875rem] text-muted-foreground">
                      <span>
                        {readoutBucket
                          ? `Franja ${readoutBucket.rangeLabel} (${readoutBucket.shiftHint}): ${fmt(readoutBucket.revenue)} en ${readoutBucket.count} venta(s)`
                          : 'Pasá o tocá cualquier horario del gráfico para ver su detalle'}
                      </span>
                      {readoutBucket && readoutBucket.avgTicket > 0 && (
                        <span className="font-mono-num font-medium text-foreground">
                          Ticket prom. {fmt(readoutBucket.avgTicket)}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            </Card>
          )}

          {showRecentFeed && (
            <Card
              className={`p-5 sm:p-6 ${
                showHourly ? 'lg:col-span-5' : 'lg:col-span-12'
              }`}
            >
              <div className="mb-4 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                    Ventas recientes
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Últimos movimientos · {periodLabel}
                  </p>
                </div>
                <Badge variant="outline" className="font-mono-num">
                  {sales.length} total
                </Badge>
              </div>

              {recentFeed.length === 0 ? (
                <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Sin movimientos en {periodLabel.toLowerCase()}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recentFeed.map((item, idx) => {
                    const expense = isExpenseItem(item);
                    const envase = isEnvaseItem(item);
                    const isPendingFiado = item.paymentMethod === 'Fiado' && !item.fiadoPaid;
                    const cashier = item.createdByName.replace(/\s*\(.*\)$/, '').trim();
                    const dateShort = !aggregateAllDays
                      ? ''
                      : `${new Date(item.createdAt).toLocaleDateString('es-AR', {
                          day: '2-digit',
                          month: '2-digit',
                        })} · `;
                    const titleText =
                      item.entryType === 'envase_cliente'
                        ? `Me debe envase (${item.customerName || 'Cliente'}): ${item.quantity}x ${item.productName}`
                        : item.entryType === 'devolucion_envases'
                        ? `Devolvió envases (${item.customerName || 'Cliente'}): ${item.quantity}x ${item.productName}`
                        : item.entryType === 'cobro_fiado'
                        ? `Cobro fiado (${item.customerName || 'Cliente'})`
                        : expense
                        ? `Proveedor / Gasto: ${item.productName}`
                        : isPendingFiado
                        ? `Fiado a ${item.customerName || 'Cliente'}: ${item.quantity}x ${item.productName}`
                        : `${item.quantity}x ${item.productName}`;
                    return (
                      <motion.div
                        key={item.id}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { duration: 0.2, delay: idx * 0.04 }
                        }
                        className="flex items-center justify-between gap-3 rounded-lg p-2 transition-colors hover:bg-muted/40"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-primary/10 font-mono-num text-xs font-semibold text-primary">
                            {getInitials(cashier)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground sm:text-sm">
                              {titleText}
                            </p>
                            <p className="truncate text-[0.6875rem] text-muted-foreground">
                              {dateShort}
                              {cashier}
                              {!envase
                                ? ` · ${item.paymentMethod}${item.paymentMethodInferred ? ' (asumido)' : ''}`
                                : ''}
                              {envase ? (item.envaseReturned ? ' · Devuelto' : ' · Pendiente') : ''}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`font-mono-num shrink-0 text-xs font-semibold sm:text-sm ${
                            expense || isPendingFiado || envase
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-foreground'
                          }`}
                        >
                          {envase
                            ? `${item.quantity} u.`
                            : expense
                            ? `-${fmt(item.totalPrice)}`
                            : `+${fmt(item.totalPrice)}`}
                        </span>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* Row 2: Shift Comparison + Donut Payment Breakdown & Top Products */}
      {showRow2 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {showShifts && (
            <Card
              className={`p-5 sm:p-6 ${
                showRightColRow2 ? 'lg:col-span-7' : 'lg:col-span-12'
              }`}
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                    Turnos y control horario real
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {aggregateAllDays
                      ? `Comparativa de turnos acumulada · ${periodLabel}`
                      : 'Primera y última venta del día comparadas con el horario de cada turno'}
                  </p>
                </div>
                <Badge variant="outline" className="gap-1.5">
                  <Clock className="h-3 w-3 text-primary" />
                  <span>{aggregateAllDays ? periodLabel : 'Control horario de hoy'}</span>
                </Badge>
              </div>

              {/* Hatched SVG Bar Summary strip */}
              <div className="mb-5 rounded-lg border border-border bg-muted/25 p-3">
                <svg
                  viewBox="0 0 420 112"
                  className="h-28 w-full overflow-visible"
                  role="img"
                  aria-label="Comparativa de recaudación por turno"
                >
                  <defs>
                    <pattern
                      id="kv-hatch-bar"
                      width="6"
                      height="6"
                      patternTransform="rotate(45 0 0)"
                      patternUnits="userSpaceOnUse"
                    >
                      <rect width="6" height="6" fill="var(--chart-1)" fillOpacity="0.88" />
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="6"
                        stroke="var(--card)"
                        strokeOpacity="0.35"
                        strokeWidth="2"
                      />
                    </pattern>
                    <pattern
                      id="kv-hatch-bar-2"
                      width="6"
                      height="6"
                      patternTransform="rotate(45 0 0)"
                      patternUnits="userSpaceOnUse"
                    >
                      <rect width="6" height="6" fill="var(--chart-2)" fillOpacity="0.85" />
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="6"
                        stroke="var(--card)"
                        strokeOpacity="0.35"
                        strokeWidth="2"
                      />
                    </pattern>
                  </defs>

                  {shifts.map((shift, idx) => {
                    const slotW = 420 / shifts.length;
                    const centerX = slotW * idx + slotW / 2;
                    const revH = Math.max(8, Math.round((shift.revenue / maxShiftRevenue) * 68));
                    const opsMax = Math.max(1, ...shifts.map((s) => s.count));
                    const opsH = Math.max(6, Math.round((shift.count / opsMax) * 52));
                    return (
                      <g key={shift.key}>
                        <rect
                          x={centerX - 28}
                          y={80 - revH}
                          width="24"
                          height={revH}
                          rx="4"
                          fill="url(#kv-hatch-bar)"
                        />
                        <rect
                          x={centerX + 4}
                          y={80 - opsH}
                          width="24"
                          height={opsH}
                          rx="4"
                          fill="url(#kv-hatch-bar-2)"
                        />
                        <text
                          x={centerX}
                          y={98}
                          textAnchor="middle"
                          fill="var(--foreground)"
                          className="text-[0.6875rem] font-medium"
                        >
                          {shift.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <div className="mt-1 flex items-center justify-center gap-5 text-[0.6875rem] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: 'var(--chart-1)' }}
                    />
                    Plata vendida
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: 'var(--chart-2)' }}
                    />
                    Cantidad de ventas
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {shifts.map((shift) => {
                  const badgeVariant =
                    shift.openingStatusTone === 'late'
                      ? 'warning'
                      : shift.openingStatusTone === 'ok'
                      ? 'success'
                      : 'secondary';
                  return (
                    <div
                      key={shift.key}
                      className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">{shift.label}</span>
                          <span className="font-mono-num text-xs font-medium text-foreground/80">
                            Turno {shift.hoursLabel}
                          </span>
                          <Badge variant={badgeVariant}>{shift.openingStatus}</Badge>
                        </div>
                        <div className="flex items-baseline gap-3 font-mono-num text-xs">
                          <span className="text-muted-foreground">{shift.count} ventas</span>
                          <span className="font-semibold text-foreground">
                            {fmt(shift.revenue)}
                          </span>
                          <span className="font-semibold text-primary">{shift.sharePercent}%</span>
                        </div>
                      </div>

                      {!aggregateAllDays && shift.firstSaleTime && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-[0.6875rem] text-muted-foreground">
                          <span>
                            1.ª venta (apertura real):{' '}
                            <strong className="text-foreground">{shift.firstSaleTime}</strong>
                          </span>
                          {shift.lastSaleTime && (
                            <span>
                              Última venta:{' '}
                              <strong className="text-foreground">{shift.lastSaleTime}</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Right Column: Donut Payment Breakdown + Top Products */}
          {showRightColRow2 && (
            <div
              className={
                showShifts
                  ? 'space-y-4 lg:col-span-5'
                  : 'grid grid-cols-1 gap-4 lg:col-span-12 lg:grid-cols-2'
              }
            >
              {showDonut && (
                <Card className="p-5 sm:p-6">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                        Medios de pago
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Distribución por forma de cobro · {periodLabel}
                      </p>
                    </div>
                    <Badge variant="outline" className="font-mono-num">
                      {fmt(totalSalesRevenue)}
                    </Badge>
                  </div>

                  {donutSlices.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      Sin cobros en {periodLabel.toLowerCase()}.
                    </p>
                  ) : (
                    <div className="flex flex-col items-center gap-4 sm:flex-row">
                      <div className="relative flex shrink-0 items-center justify-center">
                        <svg viewBox="0 0 180 180" className="h-40 w-40 -rotate-90">
                          {donutSlices.map((slice, idx) => (
                            <circle
                              key={slice.method}
                              cx="90"
                              cy="90"
                              r={radius}
                              fill="transparent"
                              stroke={slice.color}
                              strokeWidth={hoveredSliceIdx === idx ? strokeW + 3 : strokeW}
                              strokeDasharray={slice.dashArray}
                              strokeDashoffset={slice.dashOffset}
                              strokeLinecap="round"
                              className="cursor-pointer transition-all duration-200"
                              onMouseEnter={() => setHoveredSliceIdx(idx)}
                              onMouseLeave={() => setHoveredSliceIdx(null)}
                              onClick={() => setHoveredSliceIdx(idx)}
                            />
                          ))}
                        </svg>
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                          <span className="text-[0.6875rem] font-medium text-muted-foreground">
                            {activeSlice ? activeSlice.method : 'Total ventas'}
                          </span>
                          <span className="font-mono-num text-sm font-bold text-foreground">
                            {activeSlice
                              ? `${activeSlice.sharePercent}%`
                              : formatCompactK(totalSalesRevenue)}
                          </span>
                        </div>
                      </div>

                      <div className="w-full min-w-0 flex-1 space-y-2">
                        {donutSlices.map((slice, idx) => (
                          <div
                            key={slice.method}
                            onMouseEnter={() => setHoveredSliceIdx(idx)}
                            onMouseLeave={() => setHoveredSliceIdx(null)}
                            className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs transition-colors hover:bg-muted/50"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: slice.color }}
                              />
                              <span className="truncate font-medium text-foreground">
                                {slice.method}
                              </span>
                            </span>
                            <span className="font-mono-num shrink-0 text-muted-foreground">
                              <strong className="text-foreground">{fmt(slice.revenue)}</strong>{' '}
                              ({slice.sharePercent}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {showTop && (
                <Card className="p-5 sm:p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                        Lo más vendido
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Ranking real · {periodLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-1">
                      <button
                        type="button"
                        onClick={() => setRankBy('revenue')}
                        className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          rankBy === 'revenue'
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Por plata ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setRankBy('units')}
                        className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          rankBy === 'units'
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Unidades
                      </button>
                    </div>
                  </div>

                  {topProducts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      Sin ventas cargadas en {periodLabel.toLowerCase()}.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {topProducts.map((prod, idx) => {
                        const value = rankBy === 'revenue' ? prod.revenue : prod.unitsSold;
                        const ratio = maxTopValue > 0 ? Math.max(0.06, value / maxTopValue) : 0;
                        return (
                          <div key={prod.productName} className="space-y-1">
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <div className="flex min-w-0 items-baseline gap-1.5">
                                <span className="font-mono-num text-muted-foreground">
                                  {idx + 1}.
                                </span>
                                <span className="truncate font-medium text-foreground">
                                  {prod.productName}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-baseline gap-2 font-mono-num">
                                <span className="text-muted-foreground">{prod.unitsSold} u.</span>
                                <span className="font-semibold text-foreground">
                                  {fmt(prod.revenue)}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <motion.div
                                key={`${periodLabel}-${rankBy}-${prod.productName}`}
                                initial={prefersReducedMotion ? false : { scaleX: 0 }}
                                animate={{ scaleX: ratio }}
                                transition={
                                  prefersReducedMotion
                                    ? { duration: 0 }
                                    : { duration: 0.3, delay: idx * 0.04, ease: 'easeOut' }
                                }
                                style={{
                                  transformOrigin: 'left',
                                  backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                                }}
                                className="h-full w-full rounded-full"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}
        </div>
      )}

      {/* Cashier Attendance & Performance Card */}
      {showCashierPerf && (
        <Card className="p-5 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">
                Rendimiento y asistencia por cajero
              </h3>
              <p className="text-xs text-muted-foreground">
                {aggregateAllDays
                  ? `Ventas acumuladas por persona · ${periodLabel}`
                  : 'Primera y última venta frente al horario asignado de cada persona'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {cashiers.map((c) => {
              const toneVariant =
                c.punctualityTone === 'late'
                  ? 'warning'
                  : c.punctualityTone === 'ok'
                  ? 'success'
                  : 'secondary';
              return (
                <div
                  key={c.cashierName}
                  className="space-y-2 rounded-lg border border-border bg-muted/20 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono-num text-xs font-semibold text-primary">
                        {getInitials(c.cashierName)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{c.cashierName}</p>
                        <p className="text-muted-foreground">
                          {c.count} venta(s) · {c.sharePercent}% del total
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num shrink-0 font-semibold text-foreground">
                      {fmt(c.revenue)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[0.6875rem]">
                    <span className="font-mono-num text-foreground/80">
                      {aggregateAllDays
                        ? `Participación del rango: ${c.sharePercent}%`
                        : c.firstSaleTime
                        ? `1.ª ${c.firstSaleTime} · Últ. ${c.lastSaleTime}`
                        : 'Sin ventas hoy'}
                      {!aggregateAllDays && c.expectedStart
                        ? ` (Turno ${c.expectedStart}–${c.expectedEnd || ''})`
                        : ''}
                    </span>
                    <Badge variant={toneVariant}>{c.punctualityLabel}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
