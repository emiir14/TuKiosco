import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { formatARS } from '../lib/analytics';
import {
  CASH_BILL_DENOMINATIONS,
  CASH_DIFFERENCE_ALERT_THRESHOLD_ARS,
  computeBillTotal,
  computeCashDifference,
  describeCashDifference,
} from '../lib/cash';
import type { CashMovement, CashPanelData, CashSession } from '../types';

interface CashReconciliationPanelProps {
  token: string;
  tenantName: string;
  onExported?: () => void;
}

const moneyInputClass =
  'mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white';

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toLocaleDateString('es-AR')} ${date.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function differenceTone(difference: number): string {
  const { status } = describeCashDifference(difference);
  if (status === 'exact') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'surplus') return 'text-sky-700 dark:text-sky-400';
  return 'text-red-600 dark:text-red-400';
}

export function CashReconciliationPanel({
  token,
  tenantName,
  onExported,
}: CashReconciliationPanelProps) {
  const [data, setData] = useState<CashPanelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [openingInput, setOpeningInput] = useState('');
  const [movementType, setMovementType] = useState<'withdrawal' | 'deposit'>('withdrawal');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementNote, setMovementNote] = useState('');

  const [countMode, setCountMode] = useState<'total' | 'bills'>('total');
  const [totalInput, setTotalInput] = useState('');
  const [billCounts, setBillCounts] = useState<Record<string, string>>({});
  const [closeNote, setCloseNote] = useState('');

  const loadCash = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cash', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await res.json().catch(() => ({}))) as
        | CashPanelData
        | { error?: string };
      if (!res.ok) {
        throw new Error(
          (payload as { error?: string }).error || 'No pudimos cargar el arqueo de caja.'
        );
      }
      setData(payload as CashPanelData);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadCash();
  }, [loadCash]);

  const session = data?.session || null;
  const expected = data?.expected || null;
  const movements = data?.movements || [];
  const sessions = data?.sessions || [];

  const billsTotal = useMemo(() => computeBillTotal(billCounts), [billCounts]);
  const countedCash = countMode === 'bills' ? billsTotal : Number(totalInput) || 0;
  const liveDifference = expected
    ? computeCashDifference(countedCash, expected.expectedCash)
    : 0;
  const alertsOwner =
    expected && Math.abs(liveDifference) >= CASH_DIFFERENCE_ALERT_THRESHOLD_ARS;

  async function handleOpen(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/cash/open', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ openingCash: Number(openingInput) || 0 }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        session?: CashSession;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || 'No se pudo abrir la caja.');
      setOpeningInput('');
      setFeedback('Turno de caja abierto. Ya podés registrar ventas en efectivo.');
      await loadCash();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error de conexión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMovement(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/cash/movements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          type: movementType,
          amount: Number(movementAmount) || 0,
          note: movementNote.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        movement?: CashMovement;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || 'No se pudo registrar el movimiento.');
      setMovementAmount('');
      setMovementNote('');
      setFeedback(
        movementType === 'withdrawal'
          ? 'Retiro registrado. Ya no cuenta como faltante en el cierre.'
          : 'Ingreso de cambio registrado.'
      );
      await loadCash();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error de conexión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleClose(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    if (countMode === 'bills' && billsTotal <= 0) {
      setErrorMsg('Cargá al menos un billete o moneda para cerrar con conteo.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/cash/close', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sessionId: session.id,
          countedCash,
          billBreakdown: countMode === 'bills' ? billCounts : undefined,
          note: closeNote.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        session?: CashSession;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error || 'No se pudo cerrar la caja.');
      setTotalInput('');
      setBillCounts({});
      setCloseNote('');
      setFeedback('Arqueo cerrado y sellado. Ya queda guardado en el historial.');
      await loadCash();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error de conexión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    try {
      const { exportCashToExcel } = await import('../utils/excelExport');
      exportCashToExcel({
        tenantName,
        sessions,
        movements,
      });
      onExported?.();
    } catch {
      setErrorMsg('No pudimos generar el Excel de arqueos.');
    }
  }

  if (loading && !data) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Cargando arqueo de caja…
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <Wallet className="h-5 w-5 text-emerald-600" />
              Arqueo de caja
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Abrí el turno con el fondo inicial, registrá retiros y cerrá contando el
              efectivo. Los cierres quedan sellados.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadCash()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className="h-4 w-4" />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              Excel de arqueos
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
          >
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div
            role="status"
            className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            {feedback}
          </div>
        )}
      </section>

      {!session ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Abrir turno de caja
          </h3>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Contá el efectivo con el que arranca la caja (fondo para vueltos). Ese monto
            no es una venta.
          </p>
          <form onSubmit={handleOpen} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full sm:max-w-xs">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Fondo inicial en efectivo ($) *
              </label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                placeholder="10000"
                className={moneyInputClass}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              Abrir caja
            </button>
          </form>
        </section>
      ) : (
        <>
          <section className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-5 dark:border-emerald-800 dark:bg-emerald-950/25">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                  Turno abierto
                </p>
                <p className="mt-0.5 text-sm text-emerald-900 dark:text-emerald-200">
                  Abrió {session.openedByName} · {formatDateTime(session.openedAt)}
                </p>
              </div>
              <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                Fondo inicial: {formatARS(session.openingCash, 'ARS')}
              </p>
            </div>
            {expected && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-emerald-200 bg-white p-3.5 dark:border-emerald-900 dark:bg-slate-900">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Efectivo esperado ahora
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatARS(expected.expectedCash, 'ARS')}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-white p-3.5 dark:border-emerald-900 dark:bg-slate-900">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Ventas en efectivo
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatARS(expected.cashSales, 'ARS')}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-white p-3.5 dark:border-emerald-900 dark:bg-slate-900">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Retiros del turno
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatARS(expected.withdrawals, 'ARS')}
                  </p>
                </div>
              </div>
            )}
            {expected && (
              <p className="mt-3 text-xs text-emerald-900/80 dark:text-emerald-200/70">
                Calculado con fondo inicial + ventas en efectivo + cobros de fiado + ingresos
                de cambio − gastos, compras y retiros. Cobros de fiado:{' '}
                {formatARS(expected.fiadoSettlements + expected.fiadoCollections, 'ARS')} ·
                Gastos en efectivo:{' '}
                {formatARS(expected.cashExpenses + expected.cashPurchases, 'ARS')}.
              </p>
            )}
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Retiro o ingreso de efectivo
              </h3>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                Anotá la plata que sacás de la caja para depositar o pagar, así el cierre no
                marca faltante.
              </p>
              <form onSubmit={handleMovement} className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType('withdrawal')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      movementType === 'withdrawal'
                        ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <ArrowUpFromLine className="h-4 w-4" />
                    Retiro
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('deposit')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      movementType === 'deposit'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <ArrowDownToLine className="h-4 w-4" />
                    Ingreso de cambio
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Monto ($) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={movementAmount}
                      onChange={(e) => setMovementAmount(e.target.value)}
                      className={moneyInputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nota (opcional)
                    </label>
                    <input
                      type="text"
                      value={movementNote}
                      onChange={(e) => setMovementNote(e.target.value)}
                      maxLength={300}
                      placeholder="Ej. depósito banco"
                      className={moneyInputClass}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Registrar movimiento
                </button>
              </form>

              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Movimientos del turno
                </h4>
                {movements.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                    Todavía no registraste retiros ni ingresos en este turno.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                    {movements.map((movement) => (
                      <li key={movement.id} className="flex items-start justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {movement.type === 'withdrawal' ? 'Retiro' : 'Ingreso de cambio'} ·{' '}
                            {formatARS(movement.amount, 'ARS')}
                          </p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {movement.createdByName} · {formatDateTime(movement.createdAt)}
                            {movement.note ? ` · ${movement.note}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {formatDateTime(movement.createdAt).split(' ')[1] || ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Cerrar turno y sellar arqueo
              </h3>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                Podés escribir el total contado o cargar cuántos billetes y monedas hay.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCountMode('total')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    countMode === 'total'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Total directo
                </button>
                <button
                  type="button"
                  onClick={() => setCountMode('bills')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    countMode === 'bills'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Contar por billete
                </button>
              </div>

              <form onSubmit={handleClose} className="mt-3 space-y-3">
                {countMode === 'total' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Total contado en caja ($) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={totalInput}
                      onChange={(e) => setTotalInput(e.target.value)}
                      className={moneyInputClass}
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {CASH_BILL_DENOMINATIONS.map((denomination) => (
                        <label
                          key={denomination}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <span className="w-14 shrink-0 text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                            ${denomination.toLocaleString('es-AR')}
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={billCounts[String(denomination)] || ''}
                            onChange={(e) =>
                              setBillCounts((prev) => ({
                                ...prev,
                                [String(denomination)]: e.target.value,
                              }))
                            }
                            placeholder="0"
                            className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-right text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Total por billetes: <strong>{formatARS(billsTotal, 'ARS')}</strong>
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nota del cierre (opcional)
                  </label>
                  <input
                    type="text"
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                    maxLength={500}
                    placeholder="Ej. quedó cambio para mañana"
                    className={moneyInputClass}
                  />
                </div>

                {expected && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950/50">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-600 dark:text-slate-400">Esperado</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatARS(expected.expectedCash, 'ARS')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-sm">
                      <span className="text-slate-600 dark:text-slate-400">Contado</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatARS(countedCash, 'ARS')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-1 text-sm dark:border-slate-700">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Diferencia
                      </span>
                      <span className={`font-bold tabular-nums ${differenceTone(liveDifference)}`}>
                        {liveDifference > 0 ? '+' : ''}
                        {formatARS(liveDifference, 'ARS')} ·{' '}
                        {describeCashDifference(liveDifference).label}
                      </span>
                    </div>
                    {alertsOwner && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        La diferencia supera {formatARS(CASH_DIFFERENCE_ALERT_THRESHOLD_ARS, 'ARS')}.
                        Al cerrar, el dueño recibe una alerta.
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Lock className="h-4 w-4" />
                  Cerrar y sellar arqueo
                </button>
              </form>
            </section>
          </div>
        </>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <FileSpreadsheet className="h-5 w-5 text-slate-500" />
              Historial de arqueos
            </h3>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Los cierres no se pueden editar ni borrar. Quedan como respaldo del turno.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {sessions.length} turno(s)
          </span>
        </div>

        {sessions.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            Todavía no hay turnos de caja registrados.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="px-2 py-2 font-semibold">Apertura</th>
                  <th className="px-2 py-2 font-semibold">Cierre</th>
                  <th className="px-2 py-2 font-semibold">Quién</th>
                  <th className="px-2 py-2 text-right font-semibold">Fondo</th>
                  <th className="px-2 py-2 text-right font-semibold">Esperado</th>
                  <th className="px-2 py-2 text-right font-semibold">Contado</th>
                  <th className="px-2 py-2 text-right font-semibold">Diferencia</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((item) => {
                  const diff = item.difference || 0;
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="px-2 py-2.5 tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateTime(item.openedAt)}
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateTime(item.closedAt)}
                      </td>
                      <td className="px-2 py-2.5 text-slate-700 dark:text-slate-300">
                        <span className="block">{item.openedByName}</span>
                        {item.closedByName && (
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            Cerró: {item.closedByName}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatARS(item.openingCash, 'ARS')}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {item.expectedCash !== undefined
                          ? formatARS(item.expectedCash, 'ARS')
                          : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {item.countedCash !== undefined
                          ? formatARS(item.countedCash, 'ARS')
                          : '—'}
                      </td>
                      <td className={`px-2 py-2.5 text-right font-semibold tabular-nums ${
                        item.status === 'closed' ? differenceTone(diff) : 'text-slate-400'
                      }`}>
                        {item.status === 'closed'
                          ? `${diff > 0 ? '+' : ''}${formatARS(diff, 'ARS')}`
                          : '—'}
                        {item.note && (
                          <span className="mt-0.5 block max-w-[220px] text-right text-xs font-normal text-slate-500 dark:text-slate-400">
                            {item.note}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {item.status === 'closed' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <Lock className="h-3 w-3" />
                            Sellado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <Clock className="h-3 w-3" />
                            En curso
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
