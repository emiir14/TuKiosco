import type { CashSessionSummary } from '../types';

/**
 * Diferencia (contado vs esperado) a partir de la cual avisamos al dueño.
 * Se mantiene en un solo lugar para que UI, worker y tests coincidan.
 */
export const CASH_DIFFERENCE_ALERT_THRESHOLD_ARS = 5_000;

/** Billetes que se usan hoy en Argentina para el conteo rápido. */
export const CASH_BILL_DENOMINATIONS = [
  20_000, 10_000, 2_000, 1_000, 500, 200, 100, 50, 20, 10,
] as const;

export type CashBillDenomination = (typeof CASH_BILL_DENOMINATIONS)[number];

export interface CashExpectedInput {
  openingCash: number;
  cashSales: number;
  fiadoSettlements: number;
  fiadoCollections: number;
  cashExpenses: number;
  cashPurchases: number;
  withdrawals: number;
  deposits: number;
}

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function computeCashExpected(input: CashExpectedInput): CashSessionSummary {
  const openingCash = roundMoney(input.openingCash);
  const cashSales = roundMoney(input.cashSales);
  const fiadoSettlements = roundMoney(input.fiadoSettlements);
  const fiadoCollections = roundMoney(input.fiadoCollections);
  const cashExpenses = roundMoney(input.cashExpenses);
  const cashPurchases = roundMoney(input.cashPurchases);
  const withdrawals = roundMoney(input.withdrawals);
  const deposits = roundMoney(input.deposits);

  const expectedCash = roundMoney(
    openingCash +
      cashSales +
      fiadoSettlements +
      fiadoCollections +
      deposits -
      cashExpenses -
      cashPurchases -
      withdrawals
  );

  return {
    openingCash,
    cashSales,
    fiadoSettlements,
    fiadoCollections,
    cashExpenses,
    cashPurchases,
    withdrawals,
    deposits,
    expectedCash,
  };
}

export function computeCashDifference(
  countedCash: number,
  expectedCash: number
): number {
  return roundMoney(countedCash - expectedCash);
}

export type CashDifferenceStatus = 'exact' | 'surplus' | 'shortage';

export function describeCashDifference(
  difference: number
): { status: CashDifferenceStatus; label: string } {
  const rounded = roundMoney(difference);
  if (Math.abs(rounded) < 0.5) {
    return { status: 'exact', label: 'Caja exacta' };
  }
  if (rounded > 0) {
    return { status: 'surplus', label: 'Sobrante' };
  }
  return { status: 'shortage', label: 'Faltante' };
}

export function computeBillTotal(
  counts: Record<string, number | string | undefined | null>
): number {
  let total = 0;
  for (const denomination of CASH_BILL_DENOMINATIONS) {
    const raw = Number(counts[String(denomination)]);
    if (!Number.isFinite(raw) || raw <= 0) continue;
    total += denomination * Math.floor(raw);
  }
  return roundMoney(total);
}

export function isWithinCashWindow(
  iso: string,
  fromIso: string,
  toIso: string
): boolean {
  const t = Date.parse(iso);
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(t) || Number.isNaN(from) || Number.isNaN(to)) return false;
  return t >= from && t < to;
}

export interface CashAssistantSnapshot {
  openSession: {
    openedAt: string;
    openedByName: string;
    openingCash: number;
    expectedCash: number;
  } | null;
  lastClosed: {
    closedAt: string;
    closedByName: string;
    expectedCash: number;
    countedCash: number;
    difference: number;
    note?: string;
  } | null;
}
