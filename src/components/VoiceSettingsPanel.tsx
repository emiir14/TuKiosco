import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  BookA,
  Coins,
  Package,
  Plus,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import { DEFAULT_ENVASE_RATIOS } from '../lib/voicePostprocess';
import type {
  AssumablePaymentMethod,
  CurrencyCode,
  EnvaseUnitAlias,
  KioscoVoiceConfig,
  UserRole,
  VoiceUsageSummary,
} from '../types';
import { Button } from './ui/Button';
import { AlertBanner, Card, FieldLabel, Input, Select } from './ui/Surface';

const ENVASE_LABELS: Array<{ key: EnvaseUnitAlias; label: string }> = [
  { key: 'cajon', label: 'Cajón (unidades)' },
  { key: 'pack', label: 'Pack / Six (unidades)' },
  { key: 'docena', label: 'Docena (unidades)' },
  { key: 'canasta', label: 'Canasta (unidades)' },
  { key: 'botellon', label: 'Botellón (unidades)' },
  { key: 'sifon', label: 'Sifón (unidades)' },
];

export type VoiceSettingsSection = 'envases' | 'voz' | 'privacidad';

interface VoiceSettingsPanelProps {
  activeSection: VoiceSettingsSection;
  config: KioscoVoiceConfig;
  usage: VoiceUsageSummary;
  userRole: UserRole;
  groqConfigured: boolean;
  onSaveConfig: (patch: Partial<KioscoVoiceConfig>) => Promise<void>;
  onOpenFiados?: () => void;
  onOpenLegal?: (tab: 'terms' | 'privacy') => void;
}

export function VoiceSettingsPanel({
  activeSection,
  config,
  usage,
  userRole,
  groqConfigured,
  onSaveConfig,
  onOpenFiados,
  onOpenLegal,
}: VoiceSettingsPanelProps) {
  const isOwner = userRole === 'owner';
  const [newHeard, setNewHeard] = useState('');
  const [newNormalized, setNewNormalized] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [currency, setCurrency] = useState<CurrencyCode>(config.currency);
  const [ratios, setRatios] = useState({ ...DEFAULT_ENVASE_RATIOS, ...config.envaseRatios });
  const [retentionDays, setRetentionDays] = useState(config.audioRetentionDays);
  const [dailyBudget, setDailyBudget] = useState(config.dailyBudgetUsd);
  const [monthlyBudget, setMonthlyBudget] = useState(config.monthlyBudgetUsd);
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<AssumablePaymentMethod>(
    config.defaultPaymentMethod || 'Efectivo'
  );

  useEffect(() => {
    setCurrency(config.currency);
    setRatios({ ...DEFAULT_ENVASE_RATIOS, ...config.envaseRatios });
    setRetentionDays(config.audioRetentionDays);
    setDailyBudget(config.dailyBudgetUsd);
    setMonthlyBudget(config.monthlyBudgetUsd);
    setDefaultPaymentMethod(config.defaultPaymentMethod || 'Efectivo');
  }, [
    config.currency,
    config.envaseRatios,
    config.audioRetentionDays,
    config.dailyBudgetUsd,
    config.monthlyBudgetUsd,
    config.defaultPaymentMethod,
  ]);

  useEffect(() => {
    setFeedback(null);
  }, [activeSection]);

  const dailyPct =
    config.dailyBudgetUsd > 0
      ? Math.min(100, Math.round((usage.estimatedCostTodayUsd / config.dailyBudgetUsd) * 100))
      : 0;
  const monthlyPct =
    config.monthlyBudgetUsd > 0
      ? Math.min(100, Math.round((usage.estimatedCostMonthUsd / config.monthlyBudgetUsd) * 100))
      : 0;
  const maxPct = Math.max(dailyPct, monthlyPct);

  const correctionPct =
    usage.totalOps > 0 ? Math.round((usage.correctedOps / usage.totalOps) * 100) : 0;

  async function savePatch(patch: Partial<KioscoVoiceConfig>, msg: string) {
    if (!isOwner) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveConfig(patch);
      setFeedback(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleAddGlossary(e: FormEvent) {
    e.preventDefault();
    if (!isOwner) return;
    const heard = newHeard.trim();
    const normalized = newNormalized.trim();
    if (heard.length < 2 || !normalized) return;

    const nextGlossary = [
      ...config.glossary,
      { id: `gl_${Date.now()}`, heard, normalized },
    ];
    setNewHeard('');
    setNewNormalized('');
    await savePatch({ glossary: nextGlossary }, `Agregamos "${heard}" → "${normalized}" al glosario.`);
  }

  async function handleRemoveGlossary(id: string) {
    if (!isOwner) return;
    const nextGlossary = config.glossary.filter((g) => g.id !== id);
    await savePatch({ glossary: nextGlossary }, 'Término quitado del glosario.');
  }

  return (
    <div className="space-y-5">
      {feedback && <AlertBanner tone="success">{feedback}</AlertBanner>}

      {!isOwner && (
        <AlertBanner tone="info">
          Solo el perfil Dueño puede modificar moneda, equivalencias, glosario o límites.
        </AlertBanner>
      )}

      {/* SECCIÓN: MONEDA Y ENVASES */}
      {activeSection === 'envases' && (
        <div className="space-y-5">
          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Coins className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  Moneda del tablero
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Define el símbolo y formato de importes que ves en Resumen, Ventas, Calculadora y
                  Modo Mostrador.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="w-full sm:max-w-xs">
                <FieldLabel htmlFor="currency-select">Moneda principal</FieldLabel>
                <Select
                  id="currency-select"
                  disabled={!isOwner}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                >
                  <option value="ARS">ARS ($) · Peso argentino</option>
                  <option value="UYU">UYU ($U) · Peso uruguayo</option>
                  <option value="USD">USD (US$) · Dólar estadounidense</option>
                </Select>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={!isOwner || saving}
                onClick={() =>
                  savePatch({ currency }, `Guardamos ${currency} como moneda del tablero.`)
                }
              >
                Guardar moneda
              </Button>
            </div>
          </Card>

          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Package className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  Unidades por envase y bultos
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Cuando dictás “un cajón” o “dos packs”, el anotador usa estas equivalencias para
                  calcular la cantidad real.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-3">
              {ENVASE_LABELS.map((item) => (
                <div key={item.key}>
                  <FieldLabel htmlFor={`ratio-${item.key}`}>{item.label}</FieldLabel>
                  <Input
                    id={`ratio-${item.key}`}
                    type="number"
                    min={1}
                    disabled={!isOwner}
                    value={ratios[item.key]}
                    onChange={(e) =>
                      setRatios((prev) => ({
                        ...prev,
                        [item.key]: Math.max(1, Math.round(Number(e.target.value) || 1)),
                      }))
                    }
                    className="font-mono-num"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end border-t border-border pt-4">
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={!isOwner || saving}
                onClick={() =>
                  savePatch(
                    { currency, envaseRatios: ratios },
                    'Guardamos moneda y equivalencias de envases.'
                  )
                }
              >
                Guardar equivalencias
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* SECCIÓN: VOZ Y GLOSARIO */}
      {activeSection === 'voz' && (
        <div className="space-y-5">
          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  Medio de pago cuando no lo dictás
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Si el audio o el texto no menciona cómo pagó el cliente, se usa este medio y la
                  venta queda marcada como “asumido” para que la puedas revisar.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="w-full sm:max-w-xs">
                <FieldLabel htmlFor="default-payment">Medio por defecto</FieldLabel>
                <Select
                  id="default-payment"
                  disabled={!isOwner}
                  value={defaultPaymentMethod}
                  onChange={(e) =>
                    setDefaultPaymentMethod(e.target.value as AssumablePaymentMethod)
                  }
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Mercado Pago">Mercado Pago</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Tarjeta">Tarjeta</option>
                </Select>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={!isOwner || saving}
                onClick={() =>
                  savePatch(
                    { defaultPaymentMethod },
                    `Listo: si no dictás el medio, usamos ${defaultPaymentMethod}.`
                  )
                }
              >
                Guardar medio
              </Button>
            </div>
          </Card>

          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Activity className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground sm:text-base">
                    Consumo de voz Groq y topes de presupuesto
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Transcripción con Groq (whisper-large-v3-turbo · mínimo facturable 10 s por
                    envío).
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-medium ${
                  groqConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {groqConfigured ? 'Groq activo en servidor' : 'Falta GROQ_API_KEY en servidor'}
              </span>
            </div>

            {maxPct >= 70 && (
              <AlertBanner tone={maxPct >= 90 ? 'error' : 'warning'}>
                {maxPct >= 100
                  ? 'Alcanzaste el 100% del presupuesto diario/mensual. Los audios quedan guardados en la cola local hasta ampliar el tope.'
                  : maxPct >= 90
                  ? `Atención: ya usaste el ${maxPct}% de tu presupuesto configurado.`
                  : `Aviso: llevás consumido el ${maxPct}% de tu cupo de voz.`}
              </AlertBanner>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-muted/25 p-3">
                <span className="text-[0.6875rem] text-muted-foreground">Ops confirmadas</span>
                <p className="font-mono-num mt-1 text-lg font-bold text-foreground">
                  {usage.totalOps}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-3">
                <span className="text-[0.6875rem] text-muted-foreground">Minutos enviados</span>
                <p className="font-mono-num mt-1 text-lg font-bold text-foreground">
                  {(usage.totalAudioSeconds / 60).toFixed(1)} min
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-3">
                <span className="text-[0.6875rem] text-muted-foreground">Costo est. mes</span>
                <p className="font-mono-num mt-1 text-lg font-bold text-primary">
                  US$ {usage.estimatedCostMonthUsd.toFixed(4)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/25 p-3">
                <span className="text-[0.6875rem] text-muted-foreground">% corregidas</span>
                <p className="font-mono-num mt-1 text-lg font-bold text-foreground">
                  {correctionPct}%
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-3">
              <div>
                <FieldLabel htmlFor="daily-budget">Tope diario (USD)</FieldLabel>
                <Input
                  id="daily-budget"
                  type="number"
                  step="0.25"
                  min="0.25"
                  disabled={!isOwner}
                  value={dailyBudget}
                  onChange={(e) => setDailyBudget(Math.max(0.25, Number(e.target.value) || 0.25))}
                  className="font-mono-num"
                />
              </div>
              <div>
                <FieldLabel htmlFor="monthly-budget">Tope mensual (USD)</FieldLabel>
                <Input
                  id="monthly-budget"
                  type="number"
                  step="1"
                  min="1"
                  disabled={!isOwner}
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(Math.max(1, Number(e.target.value) || 1))}
                  className="font-mono-num"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  fullWidth
                  disabled={!isOwner || saving}
                  onClick={() =>
                    savePatch(
                      { dailyBudgetUsd: dailyBudget, monthlyBudgetUsd: monthlyBudget },
                      'Actualizamos los topes de presupuesto.'
                    )
                  }
                >
                  Guardar límites
                </Button>
              </div>
            </div>
          </Card>

          <Card className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <BookA className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  Glosario de marcas y palabras del mostrador
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Reemplaza errores fonéticos o apodos de productos por su nombre exacto al dictar.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleAddGlossary}
              className="grid grid-cols-1 gap-2.5 border-t border-border pt-4 sm:grid-cols-12"
            >
              <div className="sm:col-span-4">
                <Input
                  type="text"
                  disabled={!isOwner}
                  placeholder="Cómo suena (ej: coquita)"
                  value={newHeard}
                  onChange={(e) => setNewHeard(e.target.value)}
                />
              </div>
              <div className="sm:col-span-5">
                <Input
                  type="text"
                  disabled={!isOwner}
                  placeholder="Cómo se anota (ej: Coca Cola)"
                  value={newNormalized}
                  onChange={(e) => setNewNormalized(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  fullWidth
                  disabled={!isOwner || saving || newHeard.trim().length < 2 || !newNormalized.trim()}
                >
                  <Plus className="h-4 w-4" />
                  <span>Sumar</span>
                </Button>
              </div>
            </form>

            {config.glossary.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {config.glossary.map((g) => (
                  <div
                    key={g.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-muted-foreground">“{g.heard}”</span>
                    <span aria-hidden="true">→</span>
                    <strong className="text-foreground">{g.normalized}</strong>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => handleRemoveGlossary(g.id)}
                        aria-label={`Quitar ${g.heard}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Todavía no cargaste términos propios. Sumá apodos o marcas locales arriba.
              </p>
            )}
          </Card>
        </div>
      )}

      {/* SECCIÓN: PRIVACIDAD Y DATOS */}
      {activeSection === 'privacidad' && (
        <Card className="space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground sm:text-base">
                Privacidad y retención de audios
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Política configurable para grabaciones y datos personales de clientes fiados.
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            La transcripción procesa tu audio en <strong>Groq Whisper (EE. UU.)</strong> solo para
            convertirlo en operaciones; el audio crudo no se guarda en el servidor y ninguna venta
            se guarda sin tu confirmación. El permiso de micrófono lo administra tu navegador y
            podés revocarlo cuando quieras.
          </p>

          {onOpenLegal && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onOpenLegal('privacy')}
              className="self-start"
            >
              <span>Ver Política de Privacidad</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}

          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-xs">
              <FieldLabel htmlFor="retention-days">Retención de logs (días)</FieldLabel>
              <Input
                id="retention-days"
                type="number"
                min={1}
                max={365}
                disabled={!isOwner}
                value={retentionDays}
                onChange={(e) =>
                  setRetentionDays(
                    Math.min(365, Math.max(1, Math.round(Number(e.target.value) || 30)))
                  )
                }
                className="font-mono-num"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={!isOwner || saving}
              onClick={() =>
                savePatch(
                  { audioRetentionDays: retentionDays },
                  `Retención configurada en ${retentionDays} días.`
                )
              }
            >
              Guardar retención
            </Button>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Para exportar o borrar todos los registros de un cliente específico (Ley 25.326),
              ingresá a <strong>Ventas y Excel → Quién nos debe</strong> y tocá el ícono del
              cliente.
            </p>
            {onOpenFiados && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onOpenFiados}
                className="shrink-0"
              >
                <span>Ir a Ventas y Fiados</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
