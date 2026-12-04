import { Plus, Zap } from 'lucide-react';
import { formatARS, type FrequentQuickItem } from '../lib/analytics';
import {
  COUNTER_PAYMENT_OPTIONS,
  type CounterPaymentMethod,
} from '../lib/counterMode';
import type { CurrencyCode } from '../types';

interface CounterModePanelProps {
  paymentMethod: CounterPaymentMethod;
  onChangePaymentMethod: (method: CounterPaymentMethod) => void;
  currency: CurrencyCode;
  frequentQuickItems: FrequentQuickItem[];
  disabled?: boolean;
  onPrepareQuickItem: (item: FrequentQuickItem) => void;
}

export function CounterModePanel({
  paymentMethod,
  onChangePaymentMethod,
  currency,
  frequentQuickItems,
  disabled = false,
  onPrepareQuickItem,
}: CounterModePanelProps) {
  const fmt = (amount: number) => formatARS(amount, currency);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Zap className="h-4 w-4" />
            </span>
            <h2 className="text-base font-semibold text-foreground">
              Tu caja rápida
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Elegí el medio de pago y tocá un producto frecuente para armar el borrador en 1 toque antes de confirmar.
          </p>
        </div>

        <div
          role="group"
          aria-label="Medio de pago rápido para Modo Mostrador"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/30 p-1"
        >
          {COUNTER_PAYMENT_OPTIONS.map((opt) => {
            const active = paymentMethod === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-label={opt.label}
                disabled={disabled}
                onClick={() => onChangePaymentMethod(opt.id)}
                className={`min-h-8 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="sm:hidden">{opt.shortLabel}</span>
                <span className="hidden sm:inline">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {frequentQuickItems.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {frequentQuickItems.map((item) => (
            <button
              key={item.productName}
              type="button"
              disabled={disabled}
              onClick={() => onPrepareQuickItem(item)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate">{item.productName}</span>
              <span className="font-mono-num text-muted-foreground">
                {fmt(item.unitPrice)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-muted/20 px-3.5 py-3 text-xs text-muted-foreground">
          Anotá tus primeras ventas por voz o texto para que acá aparezcan tus productos más vendidos en 1 toque.
        </p>
      )}
    </div>
  );
}
