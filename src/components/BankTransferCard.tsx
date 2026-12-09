import { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Landmark,
  MessageCircle,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  calculatePlanPricing,
  formatPlanPriceArs,
  getBillingCycleOption,
  getPlanDefinition,
} from '../lib/plans';
import type { BankTransferConfig, BillingCycle, PlanTier, UserRole } from '../types';

interface BankTransferCardProps {
  planTier: PlanTier;
  billingCycle: BillingCycle;
  bankTransfer?: BankTransferConfig | null;
  kioscoName?: string;
  compact?: boolean;
  authToken?: string;
  role?: UserRole;
  onNotified?: () => void;
}

export function BankTransferCard({
  planTier,
  billingCycle,
  bankTransfer: providedConfig,
  kioscoName,
  compact = false,
  authToken,
  role,
  onNotified,
}: BankTransferCardProps) {
  const [fetchedConfig, setFetchedConfig] = useState<BankTransferConfig | null>(null);
  const [copiedField, setCopiedField] = useState<'alias' | 'cbu' | 'amount' | null>(null);
  const [reference, setReference] = useState('');
  const [sendingNotice, setSendingNotice] = useState(false);
  const [noticeSent, setNoticeSent] = useState<string | null>(null);
  const [noticeError, setNoticeError] = useState<string | null>(null);

  useEffect(() => {
    if (providedConfig) return;
    let cancelled = false;
    fetch('/api/billing/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const data = raw as { bankTransfer?: BankTransferConfig } | null;
        if (!cancelled && data?.bankTransfer) {
          setFetchedConfig(data.bankTransfer);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [providedConfig]);

  const config = providedConfig || fetchedConfig;
  const plan = getPlanDefinition(planTier);
  const cycleOpt = getBillingCycleOption(billingCycle);
  const pricing = calculatePlanPricing(plan.priceArs, billingCycle);

  const handleCopy = async (value: string, field: 'alias' | 'cbu' | 'amount') => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2200);
    } catch {
      // Ignore clipboard denials in restricted iframes
    }
  };

  const whatsappHref = config?.whatsappDigits
    ? `https://wa.me/${config.whatsappDigits}?text=${encodeURIComponent(
        [
          `Hola! Quiero activar ${plan.name} (${cycleOpt.label}) en TuKiosco`,
          kioscoName ? `para "${kioscoName}"` : '',
          `por ${formatPlanPriceArs(pricing.totalArs)}. Te paso el comprobante de transferencia.`,
        ]
          .filter(Boolean)
          .join(' ')
      )}`
    : null;

  const handleNotifyTransfer = async () => {
    if (!authToken || role !== 'owner' || sendingNotice) return;
    setSendingNotice(true);
    setNoticeError(null);
    setNoticeSent(null);
    try {
      const res = await fetch('/api/billing/notify-transfer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          planTier,
          billingCycle,
          reference: reference.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos registrar el aviso de transferencia.');
      }
      setReference('');
      setNoticeSent(
        `Aviso registrado para ${plan.name} (${cycleOpt.shortLabel}). Validamos tu transferencia y queda activo.`
      );
      onNotified?.();
    } catch (err) {
      setNoticeError(err instanceof Error ? err.message : 'Error al enviar el aviso.');
    } finally {
      setSendingNotice(false);
    }
  };

  const hasAliasOrCbu = Boolean(config?.alias || config?.cbu);

  return (
    <div
      data-testid="bank-transfer-box"
      className={`rounded-xl border border-border bg-card text-foreground ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Landmark className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold tracking-tight text-foreground sm:text-sm">
              Pago por transferencia bancaria / billetera virtual
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
              Transferís desde tu homebanking o billetera virtual y enviás el comprobante para activar.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-semibold text-foreground whitespace-nowrap shrink-0">
          Transferencia / Alias
        </span>
      </div>

      {/* Monto exacto calculado */}
      <div
        className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        }`}
      >
        <div>
          <p className="text-[11px] font-medium text-muted-foreground">
            {plan.name} · {cycleOpt.label}
            {pricing.discountPercent > 0 ? ` (${pricing.discountPercent}% OFF)` : ''}
          </p>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono-num text-lg font-extrabold text-foreground sm:text-xl">
              {formatPlanPriceArs(pricing.totalArs)}
            </span>
            {pricing.months > 1 && (
              <span className="text-xs text-muted-foreground">
                ({formatPlanPriceArs(pricing.effectiveMonthlyArs)}/mes)
              </span>
            )}
            {pricing.savingsArs > 0 && (
              <span className="text-[11px] font-semibold text-primary">
                Ahorrás {formatPlanPriceArs(pricing.savingsArs)}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy(String(pricing.totalArs), 'amount')}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-accent"
        >
          {copiedField === 'amount' ? (
            <>
              <Check className="h-3 w-3 text-primary" />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copiar monto</span>
            </>
          )}
        </button>
      </div>

      {/* Alias / CBU / Titular */}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Alias bancario / billetera
            </p>
            <p
              className={`truncate font-mono-num text-xs font-bold ${
                config?.alias ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              {config?.alias || 'Pendiente de configurar por el dueño'}
            </p>
          </div>
          {config?.alias && (
            <button
              type="button"
              onClick={() => void handleCopy(config.alias, 'alias')}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-accent"
            >
              {copiedField === 'alias' ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedField === 'alias' ? 'Listo' : 'Copiar'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              CBU / CVU
            </p>
            <p
              className={`truncate font-mono-num text-xs font-bold ${
                config?.cbu ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              {config?.cbu || 'Disponible vía WhatsApp al confirmar'}
            </p>
          </div>
          {config?.cbu && (
            <button
              type="button"
              onClick={() => void handleCopy(config.cbu, 'cbu')}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-accent"
            >
              {copiedField === 'cbu' ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedField === 'cbu' ? 'Listo' : 'Copiar'}</span>
            </button>
          )}
        </div>

        {(config?.holderName || config?.bankName || config?.cuit) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground sm:col-span-2">
            {config.bankName && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5 text-primary" />
                <strong className="text-foreground">{config.bankName}</strong>
              </span>
            )}
            {config.holderName && (
              <span>
                Titular: <strong className="text-foreground">{config.holderName}</strong>
              </span>
            )}
            {config.cuit && (
              <span className="font-mono-num">
                CUIT/CUIL: <strong className="text-foreground">{config.cuit}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {!hasAliasOrCbu && (
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Si todavía no ves el Alias en pantalla, pedilo o enviá tu comprobante directo por WhatsApp y te pasamos los datos en el momento.
        </p>
      )}

      {/* Aviso dentro del panel (solo dueño autenticado) */}
      {authToken && role === 'owner' && !compact && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="N° de operación o últimos 4 dígitos del comprobante (opcional)"
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            disabled={sendingNotice}
            onClick={() => void handleNotifyTransfer()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sendingNotice ? 'Enviando aviso...' : 'Avisar que ya transferí'}</span>
          </button>
        </div>
      )}

      {noticeSent && (
        <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{noticeSent}</span>
        </div>
      )}
      {noticeError && (
        <p className="mt-2 text-xs font-medium text-destructive">{noticeError}</p>
      )}

      {whatsappHref && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
          <span className="text-muted-foreground">
            ¿Ya transferiste o querés consultar?
          </span>
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>Enviar comprobante por WhatsApp</span>
          </a>
        </div>
      )}
    </div>
  );
}
