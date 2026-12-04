import { useEffect, useState } from 'react';
import { Banknote, Calculator, RotateCcw } from 'lucide-react';
import { formatARS } from '../lib/analytics';
import { CHANGE_BILL_PRESETS, computeChangeDue } from '../lib/counterMode';
import type { CurrencyCode } from '../types';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { Input } from './ui/Surface';

interface ChangeCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  currency: CurrencyCode;
  pendingCashTotal: number;
}

export function ChangeCalculatorModal({
  open,
  onClose,
  currency,
  pendingCashTotal,
}: ChangeCalculatorModalProps) {
  const fmt = (amount: number) => formatARS(amount, currency);
  const [totalInput, setTotalInput] = useState<string>('');
  const [paidInput, setPaidInput] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setTotalInput(pendingCashTotal > 0 ? String(pendingCashTotal) : '');
    setPaidInput('');
  }, [open, pendingCashTotal]);

  const totalNum = Math.max(0, Number(totalInput) || 0);
  const paidNum = Math.max(0, Number(paidInput) || 0);
  const result = computeChangeDue(totalNum, paidNum);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Calculadora de vuelto"
      subtitle="Cargá el total y tocá un billete para calcular el vuelto al instante."
      titleId="change-calculator-title"
      closeLabel="Cerrar calculadora de vuelto"
      size="sm"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setTotalInput('');
              setPaidInput('');
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Limpiar</span>
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            Listo
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="calc-total-input"
                className="text-xs font-medium text-foreground"
              >
                Total a cobrar
              </label>
              {pendingCashTotal > 0 && totalNum !== pendingCashTotal && (
                <button
                  type="button"
                  onClick={() => setTotalInput(String(pendingCashTotal))}
                  className="text-[0.6875rem] font-semibold text-primary underline underline-offset-2 hover:opacity-80"
                >
                  Usar caja ({fmt(pendingCashTotal)})
                </button>
              )}
            </div>
            <Input
              id="calc-total-input"
              type="number"
              inputMode="decimal"
              min={0}
              placeholder="Ej: 5500"
              value={totalInput}
              onChange={(e) => setTotalInput(e.target.value)}
              className="font-mono-num min-h-11 text-base font-semibold"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="calc-paid-input"
                className="text-xs font-medium text-foreground"
              >
                Paga con
              </label>
              {totalNum > 0 && (
                <button
                  type="button"
                  onClick={() => setPaidInput(String(totalNum))}
                  className="text-[0.6875rem] font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Pago justo
                </button>
              )}
            </div>
            <Input
              id="calc-paid-input"
              type="number"
              inputMode="decimal"
              min={0}
              autoFocus
              placeholder="Ej: 10000"
              value={paidInput}
              onChange={(e) => setPaidInput(e.target.value)}
              className="font-mono-num min-h-11 text-base font-semibold"
            />
          </div>
        </div>

        {/* Quick Argentine bill presets */}
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Banknote className="h-3.5 w-3.5 text-primary" />
            <span>Toques rápidos de billetes:</span>
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {CHANGE_BILL_PRESETS.map((bill) => {
              const active = paidNum === bill;
              return (
                <button
                  key={bill}
                  type="button"
                  onClick={() => setPaidInput(String(bill))}
                  className={`font-mono-num min-h-11 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors active:scale-[0.98] ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                      : 'border-border bg-muted/40 text-foreground hover:border-primary/40 hover:bg-accent'
                  }`}
                >
                  {fmt(bill)}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPaidInput(String(paidNum + 1000))}
              className="font-mono-num inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              + {fmt(1000)}
            </button>
            <button
              type="button"
              onClick={() => setPaidInput(String(paidNum + 500))}
              className="font-mono-num inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              + {fmt(500)}
            </button>
          </div>
        </div>

        {/* Instant Change Result */}
        <div
          aria-live="polite"
          className={`rounded-xl border p-4 transition-colors ${
            result.status === 'change' || result.status === 'exact'
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : result.status === 'short'
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-border bg-muted/25'
          }`}
        >
          {result.status === 'change' && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  Vuelto a entregar
                </p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  Cobraste {fmt(totalNum)} · Recibiste {fmt(paidNum)}
                </p>
              </div>
              <p className="font-mono-num text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-300">
                {fmt(result.changeAmount)}
              </p>
            </div>
          )}

          {result.status === 'exact' && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  Pago justo · sin vuelto
                </p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  Cobraste {fmt(totalNum)} exactos
                </p>
              </div>
              <p className="font-mono-num text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-300">
                {fmt(0)}
              </p>
            </div>
          )}

          {result.status === 'short' && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Falta cobrar
                </p>
                <p className="text-[0.6875rem] text-muted-foreground">
                  Total {fmt(totalNum)} · Pagó {fmt(paidNum)}
                </p>
              </div>
              <p className="font-mono-num text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-300">
                {fmt(result.missingAmount)}
              </p>
            </div>
          )}

          {result.status === 'empty' && (
            <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <Calculator className="h-4 w-4 shrink-0 text-primary" />
              <span>
                Cargá el total y tocá un billete para calcular el vuelto al instante.
              </span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
