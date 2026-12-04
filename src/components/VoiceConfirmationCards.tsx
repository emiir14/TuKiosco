import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCheck,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { formatARS } from '../lib/analytics';
import { computePendingCashTotal } from '../lib/counterMode';
import {
  findSimilarFiadoCustomer,
  normalizeClientDictated,
  normalizeClientKey,
} from '../lib/voicePostprocess';
import type {
  CurrencyCode,
  PaymentMethod,
  StructuredVoiceOperation,
  VoiceOperationType,
} from '../types';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { AlertBanner, Badge, Card, FieldLabel, Input, Select } from './ui/Surface';

const OP_LABELS: Record<VoiceOperationType, string> = {
  venta: 'Venta',
  fiado: 'Fiado a cliente',
  cobro_fiado: 'Cobro de fiado',
  prestamo_envases: 'Préstamo de envases',
  devolucion_envases: 'Devolución de envases',
  pago_proveedor: 'Pago a proveedor',
  compra: 'Recepción / Remito',
  gasto: 'Gasto suelto',
};

const ALL_OP_TYPES: VoiceOperationType[] = [
  'venta',
  'fiado',
  'cobro_fiado',
  'prestamo_envases',
  'devolucion_envases',
  'pago_proveedor',
  'compra',
  'gasto',
];

interface VoiceConfirmationCardsProps {
  operations: StructuredVoiceOperation[];
  rawTranscript: string;
  currency: CurrencyCode;
  existingCustomers: Array<{ customerKey: string; customerName: string }>;
  submitting: boolean;
  onUpdateOperation: (tempId: string, patch: Partial<StructuredVoiceOperation>) => void;
  onDiscardOperation: (tempId: string) => void;
  onConfirmAll: () => void;
  onConfirmOne: (op: StructuredVoiceOperation) => void;
  onDiscardAll: () => void;
  onOpenChangeCalculator?: () => void;
}

export function VoiceConfirmationCards({
  operations,
  rawTranscript,
  currency,
  existingCustomers,
  submitting,
  onUpdateOperation,
  onDiscardOperation,
  onConfirmAll,
  onConfirmOne,
  onDiscardAll,
  onOpenChangeCalculator,
}: VoiceConfirmationCardsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);

  if (operations.length === 0) return null;

  const hasMissing = operations.some((op) => op.faltantes.length > 0);
  const lowConfidenceCount = operations.filter(
    (op) => op.confianza < 0.7 || op.faltantes.length > 0
  ).length;
  const pendingCashTotal = computePendingCashTotal(operations);

  return (
    <Card
      className="mt-3.5 space-y-3 border-primary/40 bg-primary/5 p-3.5 sm:p-4"
      aria-label="Confirmar operaciones dictadas"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-bold text-foreground sm:text-sm">
              Revisá y confirmá antes de guardar ({operations.length})
            </h3>
            {lowConfidenceCount > 0 && (
              <Badge variant="warning" className="gap-1">
                <AlertTriangle className="h-3 w-3" />
                <span>{lowConfidenceCount} para revisar</span>
              </Badge>
            )}
          </div>
          {rawTranscript && (
            <p className="mt-1 line-clamp-2 text-[0.6875rem] text-muted-foreground">
              Escuchado: “{rawTranscript}”
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {pendingCashTotal > 0 && onOpenChangeCalculator && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={submitting}
              onClick={onOpenChangeCalculator}
            >
              <Calculator className="h-3.5 w-3.5 text-primary" />
              <span>Vuelto</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            onClick={onDiscardAll}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Descartar todo</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={submitting || hasMissing}
            onClick={onConfirmAll}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>
              {submitting
                ? 'Guardando...'
                : hasMissing
                ? 'Completá los faltantes'
                : operations.length === 1
                ? 'Confirmar y anotar'
                : `Confirmar las ${operations.length}`}
            </span>
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {operations.map((op) => {
          const isEditing = editingId === op.tempId || op.faltantes.length > 0;
          const needsAttention = op.faltantes.length > 0 || op.confianza < 0.7;
          const isEnvase =
            op.tipo === 'prestamo_envases' || op.tipo === 'devolucion_envases';
          const needsCustomer =
            op.tipo === 'fiado' ||
            op.tipo === 'cobro_fiado' ||
            op.tipo === 'prestamo_envases' ||
            op.tipo === 'devolucion_envases';
          const similarHint = op.clienteDictado
            ? findSimilarFiadoCustomer(op.clienteDictado, existingCustomers)
            : null;

          return (
            <div
              key={op.tempId}
              className={`rounded-xl border p-3 transition-colors ${
                needsAttention
                  ? 'border-amber-500/60 bg-amber-500/10'
                  : 'border-border bg-card'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={needsAttention ? 'warning' : 'outline'}>
                      {OP_LABELS[op.tipo]}
                    </Badge>
                    {op.comprobante && <Badge variant="outline">{op.comprobante}</Badge>}
                    {op.faltantes.length > 0 && (
                      <Badge variant="destructive">
                        Falta: {op.faltantes.join(', ')}
                      </Badge>
                    )}
                    {op.confianza < 0.7 && op.faltantes.length === 0 && (
                      <Badge variant="warning">Confianza baja · fijate bien</Badge>
                    )}
                  </div>

                  <p className="mt-1.5 text-sm font-semibold text-foreground">
                    {op.quantity}x {op.productName}
                    {op.clienteDictado ? ` · ${op.clienteDictado}` : ''}
                  </p>
                  <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                    {isEnvase
                      ? `${op.quantity} envase(s) · ${op.clienteDictado || 'Sin cliente'}`
                      : `${formatARS(op.totalAmount, currency)} · ${op.paymentMethod}`}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingId((prev) => (prev === op.tempId ? null : op.tempId))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>{isEditing ? 'Listo' : 'Editar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDiscardOperation(op.tempId)}
                    aria-label={`Descartar ${op.productName}`}
                    className="inline-flex items-center justify-center rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  {operations.length > 1 && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={submitting || op.faltantes.length > 0}
                      onClick={() => onConfirmOne(op)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Confirmar</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* Non-blocking similar customer hint (NEVER auto-merges) */}
              {similarHint && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/80 px-2.5 py-1.5 text-[0.6875rem]">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <UserCheck className="h-3.5 w-3.5 text-primary" />
                    <span>
                      Tenés otro cliente parecido: <strong className="text-foreground">{similarHint}</strong>. ¿Es el mismo?
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = normalizeClientDictated(similarHint);
                      onUpdateOperation(op.tempId, {
                        clienteDictado: clean,
                        clienteClave: normalizeClientKey(clean),
                        faltantes: op.faltantes.filter((f) => f !== 'cliente'),
                      });
                    }}
                    className="font-semibold text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    Usar “{similarHint}”
                  </button>
                </div>
              )}

              {isEditing && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-border/80 pt-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <FieldLabel htmlFor={`op-type-${op.tempId}`}>Tipo de operación</FieldLabel>
                    <Select
                      id={`op-type-${op.tempId}`}
                      value={op.tipo}
                      onChange={(e) => {
                        const nextTipo = e.target.value as VoiceOperationType;
                        const nextPay: PaymentMethod =
                          nextTipo === 'fiado'
                            ? 'Fiado'
                            : op.paymentMethod === 'Fiado'
                            ? 'Efectivo'
                            : op.paymentMethod;
                        const nextMissing = op.faltantes.filter((f) => f !== 'cliente');
                        if (
                          (nextTipo === 'fiado' || nextTipo === 'cobro_fiado' || nextTipo === 'prestamo_envases') &&
                          !op.clienteDictado
                        ) {
                          nextMissing.push('cliente');
                        }
                        onUpdateOperation(op.tempId, {
                          tipo: nextTipo,
                          paymentMethod: nextPay,
                          faltantes: nextMissing,
                        });
                      }}
                    >
                      {ALL_OP_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {OP_LABELS[t]}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="sm:col-span-5">
                    <FieldLabel htmlFor={`op-prod-${op.tempId}`}>
                      {op.tipo === 'pago_proveedor'
                        ? 'Proveedor / Concepto'
                        : isEnvase
                        ? 'Envase (cajón, sifón...)'
                        : 'Producto / Detalle'}
                    </FieldLabel>
                    <Input
                      id={`op-prod-${op.tempId}`}
                      type="text"
                      value={op.productName}
                      onChange={(e) => {
                        const val = e.target.value;
                        const clean = val.trim();
                        const nextMissing =
                          op.tipo === 'pago_proveedor' && clean.length > 0
                            ? op.faltantes.filter((f) => f !== 'proveedor')
                            : op.faltantes;
                        onUpdateOperation(op.tempId, {
                          productName: val,
                          ...(op.tipo === 'pago_proveedor' ? { proveedor: clean || undefined } : {}),
                          faltantes: nextMissing,
                          confianza:
                            nextMissing.length === 0 ? Math.max(op.confianza, 0.9) : op.confianza,
                        });
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:col-span-3">
                    <div>
                      <FieldLabel htmlFor={`op-qty-${op.tempId}`}>Cant.</FieldLabel>
                      <Input
                        id={`op-qty-${op.tempId}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={op.quantity}
                        onChange={(e) => {
                          const qty = Math.max(1, Math.round(Number(e.target.value) || 1));
                          const nextMissing = op.faltantes.filter((f) => f !== 'cantidad');
                          onUpdateOperation(op.tempId, {
                            quantity: qty,
                            totalAmount: Math.round(qty * op.unitPrice * 100) / 100,
                            faltantes: nextMissing,
                            confianza:
                              nextMissing.length === 0 ? Math.max(op.confianza, 0.9) : op.confianza,
                          });
                        }}
                        className="font-mono-num"
                      />
                    </div>
                    {!isEnvase && (
                      <div>
                        <FieldLabel htmlFor={`op-price-${op.tempId}`}>
                          {op.tipo === 'cobro_fiado' || op.tipo === 'pago_proveedor' || op.tipo === 'gasto'
                            ? 'Monto ($)'
                            : 'Unit. ($)'}
                        </FieldLabel>
                        <Input
                          id={`op-price-${op.tempId}`}
                          type="number"
                          inputMode="decimal"
                          min={0}
                          value={op.unitPrice || ''}
                          placeholder="Falta"
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            const nextMissing =
                              val > 0
                                ? op.faltantes.filter((f) => f !== 'monto')
                                : Array.from(new Set([...op.faltantes, 'monto']));
                            onUpdateOperation(op.tempId, {
                              unitPrice: val,
                              totalAmount: Math.round(op.quantity * val * 100) / 100,
                              faltantes: nextMissing,
                              confianza: nextMissing.length === 0 ? Math.max(op.confianza, 0.9) : op.confianza,
                            });
                          }}
                          className={`font-mono-num ${
                            op.faltantes.includes('monto') ? 'border-destructive' : ''
                          }`}
                        />
                      </div>
                    )}
                  </div>

                  {!isEnvase && op.tipo !== 'fiado' && (
                    <div className="sm:col-span-4">
                      <FieldLabel htmlFor={`op-pay-${op.tempId}`}>Medio de pago</FieldLabel>
                      <Select
                        id={`op-pay-${op.tempId}`}
                        value={op.paymentMethod}
                        onChange={(e) =>
                          onUpdateOperation(op.tempId, {
                            paymentMethod: e.target.value as PaymentMethod,
                          })
                        }
                      >
                        <option value="Efectivo">Efectivo</option>
                        <option value="Mercado Pago">Mercado Pago</option>
                        <option value="Transferencia">Transferencia</option>
                        <option value="Tarjeta">Tarjeta</option>
                      </Select>
                    </div>
                  )}

                  {needsCustomer && (
                    <div className="sm:col-span-5">
                      <FieldLabel htmlFor={`op-cust-${op.tempId}`}>Cliente</FieldLabel>
                      <Input
                        id={`op-cust-${op.tempId}`}
                        type="text"
                        value={op.clienteDictado || ''}
                        placeholder="Ej: Marta, Juan..."
                        onChange={(e) => {
                          const raw = e.target.value;
                          const clean = normalizeClientDictated(raw);
                          const nextMissing =
                            clean.length > 0
                              ? op.faltantes.filter((f) => f !== 'cliente')
                              : Array.from(new Set([...op.faltantes, 'cliente']));
                          onUpdateOperation(op.tempId, {
                            clienteDictado: raw,
                            clienteClave: clean ? normalizeClientKey(clean) : undefined,
                            faltantes: nextMissing,
                          });
                        }}
                        className={op.faltantes.includes('cliente') ? 'border-destructive' : ''}
                      />
                    </div>
                  )}

                  {(op.tipo === 'pago_proveedor' || op.tipo === 'compra') && (
                    <div className="sm:col-span-4">
                      <FieldLabel htmlFor={`op-comp-${op.tempId}`}>
                        Factura / Remito (opcional)
                      </FieldLabel>
                      <Input
                        id={`op-comp-${op.tempId}`}
                        type="text"
                        value={op.comprobante || ''}
                        placeholder="Ej: Remito 4512"
                        onChange={(e) =>
                          onUpdateOperation(op.tempId, {
                            comprobante: e.target.value || undefined,
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

interface UndoRecentConfirmBannerProps {
  items: Array<{ id: string; label: string }>;
  expiresAtMs: number;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoRecentConfirmBanner({
  items,
  expiresAtMs,
  onUndo,
  onDismiss,
}: UndoRecentConfirmBannerProps) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
  );

  useEffect(() => {
    const tick = setInterval(() => {
      const rem = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0) {
        clearInterval(tick);
        onDismiss();
      }
    }, 500);
    return () => clearInterval(tick);
  }, [expiresAtMs, onDismiss]);

  if (items.length === 0 || secondsLeft <= 0) return null;

  return (
    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
      <span>
        Guardaste{' '}
        <strong>
          {items.length === 1 ? items[0].label : `${items.length} operaciones`}
        </strong>
        .
      </span>
      <button
        type="button"
        onClick={onUndo}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 font-semibold text-foreground shadow-2xs hover:bg-accent"
      >
        <RotateCcw className="h-3 w-3 text-primary" />
        <span className="font-mono-num">Deshacer ({secondsLeft}s)</span>
      </button>
    </div>
  );
}

interface GroqConsentModalProps {
  open: boolean;
  retentionDays: number;
  onAccept: () => void;
  onDecline: () => void;
}

export function GroqConsentModal({
  open,
  retentionDays,
  onAccept,
  onDecline,
}: GroqConsentModalProps) {
  return (
    <Modal
      open={open}
      onClose={onDecline}
      title="Antes de dictar por primera vez"
      subtitle="Autorizá el micrófono una sola vez para usar el anotador por voz."
      titleId="groq-consent-title"
      closeLabel="Cancelar"
      size="sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onDecline}>
            Solo escribir por ahora
          </Button>
          <Button variant="primary" size="sm" onClick={onAccept}>
            Entendido, habilitar micrófono
          </Button>
        </>
      }
    >
      <div className="space-y-3.5 text-xs leading-relaxed text-muted-foreground">
        <AlertBanner tone="info">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Para entender lo que hablás con máxima precisión en el mostrador, enviamos el audio
              al servicio de transcripción <strong>Groq Whisper</strong> (servidores en EE. UU.).
            </span>
          </div>
        </AlertBanner>
        <p>
          • Ninguna operación se guarda sola en tu caja: siempre te mostramos la tarjeta para{' '}
          <strong className="text-foreground">confirmar, editar o descartar</strong>.
        </p>
        <p>
          • Podés ajustar la retención de registros (actualmente{' '}
          <strong className="font-mono-num text-foreground">{retentionDays} días</strong>) o
          exportar/borrar datos de un cliente desde Configuración.
        </p>
      </div>
    </Modal>
  );
}
