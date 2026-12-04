import type { FrequentQuickItem } from './analytics';
import type { PaymentMethod, StructuredVoiceOperation } from '../types';

export type CounterPaymentMethod = Exclude<PaymentMethod, 'Fiado'>;

export const COUNTER_PAYMENT_OPTIONS: Array<{
  id: CounterPaymentMethod;
  label: string;
  shortLabel: string;
}> = [
  { id: 'Efectivo', label: 'Efectivo', shortLabel: 'Efvo' },
  { id: 'Mercado Pago', label: 'Mercado Pago', shortLabel: 'MP' },
  { id: 'Transferencia', label: 'Transferencia', shortLabel: 'Transf.' },
  { id: 'Tarjeta', label: 'Tarjeta', shortLabel: 'Tarjeta' },
];

export function buildQuickItemDraftOperation(
  item: FrequentQuickItem,
  paymentOverride?: CounterPaymentMethod,
  idSeed: string = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
): StructuredVoiceOperation {
  const chosenPayment: PaymentMethod =
    paymentOverride ||
    (item.paymentMethod === 'Fiado' ? 'Efectivo' : item.paymentMethod);

  return {
    tempId: `mostrador_item_${idSeed}`,
    tipo: 'venta',
    textoCrudo: `Modo Mostrador: 1x ${item.productName}`,
    productName: item.productName,
    category: item.category,
    quantity: 1,
    unitPrice: item.unitPrice,
    totalAmount: item.unitPrice,
    paymentMethod: chosenPayment,
    confianza: 1,
    faltantes: item.unitPrice > 0 ? [] : ['monto'],
  };
}

export const CHANGE_BILL_PRESETS = [1000, 2000, 5000, 10000, 20000] as const;

export interface ChangeDueResult {
  status: 'empty' | 'exact' | 'change' | 'short';
  changeAmount: number;
  missingAmount: number;
}

export function computeChangeDue(
  totalToCharge: number,
  amountPaid: number
): ChangeDueResult {
  const total = Math.max(0, Number.isFinite(totalToCharge) ? totalToCharge : 0);
  const paid = Math.max(0, Number.isFinite(amountPaid) ? amountPaid : 0);

  if (total <= 0 || paid <= 0) {
    return { status: 'empty', changeAmount: 0, missingAmount: 0 };
  }

  const diff = Math.round((paid - total) * 100) / 100;
  if (Math.abs(diff) < 0.005) {
    return { status: 'exact', changeAmount: 0, missingAmount: 0 };
  }
  if (diff > 0) {
    return { status: 'change', changeAmount: diff, missingAmount: 0 };
  }
  return { status: 'short', changeAmount: 0, missingAmount: Math.abs(diff) };
}

export function computePendingCashTotal(
  operations: StructuredVoiceOperation[]
): number {
  const sum = operations.reduce((acc, op) => {
    const isIncomingCash =
      op.paymentMethod === 'Efectivo' &&
      (op.tipo === 'venta' || op.tipo === 'cobro_fiado');
    if (!isIncomingCash) return acc;
    return acc + Math.max(0, Number(op.totalAmount) || 0);
  }, 0);
  return Math.round(sum * 100) / 100;
}
