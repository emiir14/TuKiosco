import React, { useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Layers,
  MessageSquareText,
  PackageCheck,
  Sparkles,
} from 'lucide-react';
import {
  BILLING_CYCLES,
  calculatePlanPricing,
  formatPlanPriceArs,
  getBillingCycleOption,
  getPlanDefinition,
  normalizeBillingCycle,
  normalizePlanTier,
  PLAN_CATALOG,
  PLAN_COMPARISON_ROWS,
} from '../lib/plans';
import { BankTransferCard } from './BankTransferCard';
import type { BillingCycle, PlanTier, TenantInfo, UserRole } from '../types';

interface PlansModuleProps {
  tenant: TenantInfo;
  role: UserRole;
  authToken?: string;
  onChangePlan: (nextTier: PlanTier, nextCycle: BillingCycle) => Promise<void>;
  onNavigateTab?: (tab: 'assistant' | 'stock') => void;
  onTransferNotified?: () => void;
}

export const PlansModule: React.FC<PlansModuleProps> = ({
  tenant,
  role,
  authToken,
  onChangePlan,
  onNavigateTab,
  onTransferNotified,
}) => {
  const activeTier = normalizePlanTier(tenant.planTier);
  const activeCycle = normalizeBillingCycle(tenant.billingCycle);
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>(activeCycle);
  const [transferPlanTier, setTransferPlanTier] = useState<PlanTier>(activeTier);
  const [updatingTier, setUpdatingTier] = useState<PlanTier | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCycle(normalizeBillingCycle(tenant.billingCycle));
    setTransferPlanTier(normalizePlanTier(tenant.planTier));
  }, [tenant.planTier, tenant.billingCycle]);

  const activePlan = getPlanDefinition(activeTier);
  const activeCycleOpt = getBillingCycleOption(activeCycle);
  const activePricing = calculatePlanPricing(activePlan.priceArs, activeCycle);

  const handleSelect = async (tier: PlanTier, cycle: BillingCycle) => {
    setTransferPlanTier(tier);
    setErrorMsg(null);
    setFeedback(null);

    // Los planes pagos no se activan solos: se eligen y se abona por
    // transferencia. El operador activa el plan al validar el pago.
    if (tier !== 'base') {
      const next = getPlanDefinition(tier);
      const nextCycleOpt = getBillingCycleOption(cycle);
      const nextPricing = calculatePlanPricing(next.priceArs, cycle);
      setFeedback(
        `Para activar ${next.name} (${nextCycleOpt.shortLabel} · ${formatPlanPriceArs(nextPricing.totalArs)}) transferí el monto y avisá el pago. Se habilita cuando validamos la transferencia.`
      );
      document
        .getElementById('bank-transfer-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    // Volver al Plan Base es una baja inmediata y gratuita.
    if (activeTier === 'base') {
      setFeedback('Ya estás en el Plan Base.');
      return;
    }
    if (updatingTier) return;
    setUpdatingTier(tier);
    try {
      await onChangePlan('base', 'monthly');
      setFeedback('Plan actualizado al Plan Base. Podés reactivar un plan pago cuando quieras.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No pudimos cambiar el plan en este momento.'
      );
    } finally {
      setUpdatingTier(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner plan activo */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              Módulo de Planes y Tiers
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Plan activo: {activePlan.name} ·{' '}
              <span className="tabular-nums">
                {formatPlanPriceArs(activePricing.effectiveMonthlyArs)}/mes
              </span>
              {activePricing.months > 1 && (
                <span className="ml-2 inline-flex items-center rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {activeCycleOpt.label} · {activePricing.discountPercent}% OFF
                </span>
              )}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {activePricing.months > 1
                ? `Total del período: ${formatPlanPriceArs(activePricing.totalArs)} (ahorrás ${formatPlanPriceArs(activePricing.savingsArs)} frente al pago mensual).`
                : activePlan.tagline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(activeTier === 'asistente' || activeTier === 'stock') && onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('assistant')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <MessageSquareText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Abrir Bot Asistente
              </button>
            )}
            {activeTier === 'stock' && onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('stock')}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                <PackageCheck className="h-4 w-4" />
                Ir al Stock
              </button>
            )}
          </div>
        </div>

        {/* Selector de período con descuentos */}
        <div className="mt-5 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Elegí cómo querés contratar:
          </div>
          <div
            role="group"
            aria-label="Período de contratación"
            className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            {BILLING_CYCLES.map((cycle) => {
              const isSelected = selectedCycle === cycle.id;
              return (
                <button
                  key={cycle.id}
                  type="button"
                  data-testid={`plans-cycle-${cycle.id}`}
                  onClick={() => setSelectedCycle(cycle.id)}
                  className={`flex flex-col items-center justify-center rounded-lg px-3 py-2 text-center transition-colors ${
                    isSelected
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <span className="text-xs font-bold leading-tight whitespace-nowrap">
                    {cycle.id === 'monthly'
                      ? 'Mensual'
                      : cycle.id === 'semiannual'
                      ? '6 meses'
                      : '12 meses'}
                  </span>
                  {cycle.badge ? (
                    <span className="mt-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {cycle.badge}
                    </span>
                  ) : (
                    <span className="mt-0.5 text-[10px] text-slate-400 whitespace-nowrap">
                      Precio lista
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {feedback && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            {feedback}
          </div>
        )}
        {errorMsg && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Grid de 3 Tiers */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {PLAN_CATALOG.map((plan) => {
          const isCurrentTier = plan.id === activeTier;
          const isExactActive = isCurrentTier && selectedCycle === activeCycle;
          const isBaseCurrent = plan.id === 'base' && activeTier === 'base';
          const isLoading = updatingTier === plan.id;
          const pricing = calculatePlanPricing(plan.priceArs, selectedCycle);
          const cycleOpt = getBillingCycleOption(selectedCycle);

          const PlanIcon =
            plan.id === 'base'
              ? Layers
              : plan.id === 'asistente'
              ? Sparkles
              : PackageCheck;

          return (
            <div
              key={plan.id}
              data-testid={`plan-card-${plan.id}`}
              className={`relative flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                isCurrentTier
                  ? 'border-emerald-500 bg-white ring-1 ring-emerald-500/30 dark:border-emerald-500 dark:bg-slate-900'
                  : plan.highlighted
                  ? 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                        isCurrentTier || plan.highlighted
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <PlanIcon className="h-4.5 w-4.5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {plan.name}
                      </h3>
                      {plan.badge && (
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                          {plan.badge}
                        </p>
                      )}
                    </div>
                  </div>
                  {isCurrentTier && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0">
                      <Crown className="h-3 w-3" />
                      Activo
                    </span>
                  )}
                </div>

                <div className="mt-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
                      {formatPlanPriceArs(pricing.effectiveMonthlyArs)}
                    </span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      / mes
                    </span>
                    {pricing.discountPercent > 0 && (
                      <span className="text-xs font-medium text-slate-400 line-through tabular-nums">
                        {formatPlanPriceArs(pricing.regularMonthlyArs)}
                      </span>
                    )}
                  </div>
                  {pricing.months > 1 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                        Total {cycleOpt.label}: {formatPlanPriceArs(pricing.totalArs)}
                      </span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        Ahorrás {formatPlanPriceArs(pricing.savingsArs)}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Renovación mensual por transferencia
                    </p>
                  )}
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {plan.tagline}
                </p>

                {plan.includesPreviousLabel && (
                  <p className="mt-4 text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    {plan.includesPreviousLabel}
                  </p>
                )}

                <ul className="mt-3 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="leading-snug">{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-3">
                <button
                  type="button"
                  disabled={isExactActive || isBaseCurrent || role !== 'owner' || updatingTier !== null}
                  onClick={() => handleSelect(plan.id, selectedCycle)}
                  className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isExactActive || isBaseCurrent
                      ? 'cursor-default border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : role !== 'owner'
                      ? 'cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-500'
                      : plan.id === 'base'
                      ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                      : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500'
                  }`}
                >
                  {isLoading
                    ? 'Actualizando...'
                    : isBaseCurrent
                    ? 'Plan Base actual'
                    : isExactActive
                    ? 'Plan y período actual'
                    : role !== 'owner'
                    ? 'Solo disponible para dueño'
                    : plan.id === 'base'
                    ? 'Volver al Plan Base'
                    : isCurrentTier
                    ? `Transferir para renovar (${cycleOpt.shortLabel})`
                    : `Elegir y transferir ${plan.shortName}`}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Datos bancarios y Alias para pagar el plan elegido */}
      <section id="bank-transfer-section" className="space-y-3 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Datos para abonar por transferencia
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Elegí el plan, transferí el monto y avisá el pago. El plan se activa cuando validamos la transferencia.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {PLAN_CATALOG.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setTransferPlanTier(p.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  transferPlanTier === p.id
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {p.shortName}
              </button>
            ))}
          </div>
        </div>

        <BankTransferCard
          planTier={transferPlanTier}
          billingCycle={selectedCycle}
          kioscoName={tenant.name}
          authToken={authToken}
          role={role}
          onNotified={onTransferNotified}
        />
      </section>

      {/* Tabla comparativa */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Comparativa de funcionalidades por tier
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
            <thead className="bg-slate-50 dark:bg-slate-950/50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Módulo / Función
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Base ({formatPlanPriceArs(calculatePlanPricing(30000, selectedCycle).effectiveMonthlyArs)}/mes)
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Bot Asistente ({formatPlanPriceArs(calculatePlanPricing(40000, selectedCycle).effectiveMonthlyArs)}/mes)
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Stock Total ({formatPlanPriceArs(calculatePlanPricing(70000, selectedCycle).effectiveMonthlyArs)}/mes)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {PLAN_COMPARISON_ROWS.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                    {row.label}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{row.base}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {row.asistente}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {row.stock}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
