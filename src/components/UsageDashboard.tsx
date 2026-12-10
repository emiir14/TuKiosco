import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gauge,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AlertBanner, Badge, Card, FieldLabel, Input, Select } from './ui/Surface';
import { Button } from './ui/Button';
import { ThemeToggle } from './ui/ThemeToggle';
import { BILLING_CYCLES, PLAN_CATALOG } from '../lib/plans';
import type {
  BillingCycle,
  PlanTier,
  UsageMetricView,
  UsageOverview,
  UsageProviderView,
} from '../types';

const TOKEN_KEY = 'tuki_usage_admin_token';

export function UsageDashboard({
  darkMode,
  onToggleTheme,
}: {
  darkMode: boolean;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
}) {
  const [token, setToken] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY)
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState<UsageOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planEmail, setPlanEmail] = useState('');
  const [planTier, setPlanTier] = useState<PlanTier>('base');
  const [planCycle, setPlanCycle] = useState<BillingCycle>('monthly');
  const [planSubmitting, setPlanSubmitting] = useState(false);
  const [planFeedback, setPlanFeedback] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const loadOverview = useCallback(async (authToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/usage/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = (await res.json().catch(() => null)) as
        | (UsageOverview & { error?: string })
        | null;

      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setData(null);
        setError('Tu sesión expiró. Volvé a ingresar.');
        return;
      }
      if (!res.ok || !json) {
        throw new Error(json?.error || 'No se pudo cargar el panel de consumos.');
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el panel de consumos.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) void loadOverview(token);
  }, [token, loadOverview]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      void loadOverview(token);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [token, loadOverview]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setError(null);
    try {
      const res = await fetch('/api/usage/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json().catch(() => null)) as
        | { token?: string; error?: string }
        | null;
      if (!res.ok || !json?.token) {
        throw new Error(json?.error || 'Usuario o contraseña incorrectos.');
      }
      localStorage.setItem(TOKEN_KEY, json.token);
      setToken(json.token);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ingresar.');
    } finally {
      setLoggingIn(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setData(null);
    setError(null);
  }

  async function handleActivatePlan(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setPlanSubmitting(true);
    setPlanError(null);
    setPlanFeedback(null);
    try {
      const res = await fetch('/api/admin/tenants/plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tenantEmail: planEmail,
          planTier,
          billingCycle: planCycle,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { tenant?: { name?: string }; error?: string }
        | null;
      if (!res.ok || !json?.tenant) {
        throw new Error(json?.error || 'No pudimos activar el plan.');
      }
      setPlanFeedback(
        `Plan activado en ${json.tenant.name || planEmail}. El dueño ya puede usarlo.`
      );
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'No pudimos activar el plan.'
      );
    } finally {
      setPlanSubmitting(false);
    }
  }

  const lastUpdated = useMemo(
    () =>
      data?.generatedAt
        ? new Intl.DateTimeFormat('es-AR', {
            dateStyle: 'short',
            timeStyle: 'medium',
          }).format(new Date(data.generatedAt))
        : '',
    [data?.generatedAt]
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Gauge className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">
                Consumos y límites
              </p>
              <p className="text-[11px] text-muted-foreground">
                Panel privado · TuKiosco
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {token && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadOverview(token)}
                disabled={loading}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Actualizar</span>
              </Button>
            )}
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
            {token && (
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Salir</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        {!token ? (
          <div className="mx-auto mt-6 w-full max-w-sm">
            <Card className="p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                <h1 className="text-lg font-semibold">Acceso privado</h1>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Ingresá con las credenciales del panel de consumos. Esta URL no
                está enlazada desde la aplicación.
              </p>

              <form className="mt-5 space-y-3" onSubmit={handleLogin}>
                <div>
                  <FieldLabel htmlFor="usage-user">Usuario</FieldLabel>
                  <Input
                    id="usage-user"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="usage-pass">Contraseña</FieldLabel>
                  <Input
                    id="usage-pass"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>

                {error && (
                  <AlertBanner tone="error" role="alert">
                    {error}
                  </AlertBanner>
                )}

                <Button type="submit" fullWidth disabled={loggingIn}>
                  <KeyRound className="h-4 w-4" />
                  {loggingIn ? 'Ingresando…' : 'Entrar'}
                </Button>
              </form>
            </Card>
            <p className="mt-4 text-center text-[11px] text-muted-foreground">
              Si no recordás las credenciales, pedile al administrador que las
              rote.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold sm:text-2xl">
                  Consumo de planes gratuitos
                </h1>
                <p className="mt-1 text-xs text-muted-foreground">
                  Día UTC: {data?.day || '—'} · Mes: {data?.month || '—'}
                  {lastUpdated ? ` · Actualizado ${lastUpdated}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2">
                <span className="text-[11px] text-muted-foreground">
                  Costo estimado del mes
                </span>
                <span className="font-mono-num text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  USD 0,00
                </span>
              </div>
            </div>

            {error && (
              <AlertBanner tone="error" role="alert">
                {error}
              </AlertBanner>
            )}

            {!data && loading && (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                Cargando consumo…
              </Card>
            )}

            {data && (
              <>
                <div className="grid gap-4 lg:grid-cols-2">
                  {data.providers.map((provider) => (
                    <ProviderCard key={provider.id} provider={provider} />
                  ))}
                </div>

                <Card className="p-5">
                  <div className="flex items-start gap-2">
                    <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div>
                      <h2 className="text-base font-semibold">
                        Activar plan tras validar el pago
                      </h2>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                        Los planes pagos no se activan solos. Verificá la
                        transferencia y activá el plan del comercio por email del
                        dueño.
                      </p>
                    </div>
                  </div>

                  <form
                    className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px_150px_auto] sm:items-end"
                    onSubmit={handleActivatePlan}
                  >
                    <div>
                      <FieldLabel htmlFor="plan-email">Email del dueño</FieldLabel>
                      <Input
                        id="plan-email"
                        type="email"
                        autoComplete="off"
                        placeholder="dueno@kiosco.com"
                        value={planEmail}
                        onChange={(e) => setPlanEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="plan-tier">Plan</FieldLabel>
                      <Select
                        id="plan-tier"
                        value={planTier}
                        onChange={(e) =>
                          setPlanTier(e.target.value as PlanTier)
                        }
                      >
                        {PLAN_CATALOG.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.shortName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <FieldLabel htmlFor="plan-cycle">Período</FieldLabel>
                      <Select
                        id="plan-cycle"
                        value={planCycle}
                        onChange={(e) =>
                          setPlanCycle(e.target.value as BillingCycle)
                        }
                      >
                        {BILLING_CYCLES.map((cycle) => (
                          <option key={cycle.id} value={cycle.id}>
                            {cycle.shortLabel}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button type="submit" disabled={planSubmitting}>
                      {planSubmitting ? 'Activando…' : 'Activar plan'}
                    </Button>
                  </form>

                  {planError && (
                    <div className="mt-3">
                      <AlertBanner tone="error" role="alert">
                        {planError}
                      </AlertBanner>
                    </div>
                  )}
                  {planFeedback && (
                    <div className="mt-3">
                      <AlertBanner tone="success">{planFeedback}</AlertBanner>
                    </div>
                  )}
                </Card>

                <Card className="p-4">
                  <div className="flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>{data.costNote}</p>
                  </div>
                </Card>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function ProviderCard({ provider }: { provider: UsageProviderView }) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{provider.name}</h2>
            <Badge variant={statusVariant(provider.status)}>
              {statusIcon(provider.status)}
              <span>{statusLabel(provider.status)}</span>
            </Badge>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Fuente: {provider.source}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        {provider.metrics.map((metric) => (
          <MetricRow
            key={metric.id}
            metric={metric}
            available={provider.available}
          />
        ))}
      </div>

      {provider.notes.length > 0 && (
        <ul className="mt-4 space-y-1 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
          {provider.notes.map((note, index) => (
            <li key={index} className="flex gap-1.5">
              <span aria-hidden="true">•</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MetricRow({
  metric,
  available,
}: {
  metric: UsageMetricView;
  available: boolean;
}) {
  const hasLimit = typeof metric.limit === 'number' && metric.limit > 0;
  const percent = hasLimit
    ? Math.min(100, Math.max(0, (metric.used / (metric.limit || 1)) * 100))
    : 0;
  const remaining = hasLimit ? Math.max(0, (metric.limit || 0) - metric.used) : 0;

  const barClass =
    percent >= 90
      ? 'bg-destructive'
      : percent >= 70
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-foreground">
          {metric.label}
          {metric.approximate && (
            <span className="ml-1 text-[10px] font-normal text-muted-foreground">
              (aprox.)
            </span>
          )}
        </span>
        <span className="shrink-0 font-mono-num text-[11px] text-muted-foreground">
          {available ? formatValue(metric.used, metric.unit) : 'Sin datos'}
          {hasLimit ? ` / ${formatValue(metric.limit || 0, metric.unit)}` : ''}
          {hasLimit || metric.unit === 'bytes' ? '' : ` ${metric.unit}`}
        </span>
      </div>

      {hasLimit && (
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full transition-all ${barClass}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}

      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] text-muted-foreground">
        {metric.perInvocation ? (
          <span>
            {metric.detail || 'Se mide en cada invocación, no se acumula.'}
          </span>
        ) : hasLimit ? (
          <span>
            {formatValue(remaining, metric.unit)} restantes
            {percent >= 90 ? ' · límite casi agotado' : ''}
          </span>
        ) : (
          <span>{metric.note || 'Informativo'}</span>
        )}
        <span className="inline-flex items-center gap-1">
          {metric.perInvocation ? (
            <Gauge className="h-3 w-3" />
          ) : (
            <Clock className="h-3 w-3" />
          )}
          {metric.perInvocation
            ? 'Por invocación · no se reinicia'
            : metric.resetAt
            ? `Reinicia ${formatDateTime(metric.resetAt)} (${timeUntil(metric.resetAt)})`
            : metric.resetLabel}
        </span>
      </div>

      {metric.note && (metric.perInvocation || hasLimit) && (
        <p className="mt-1 text-[10.5px] text-muted-foreground">{metric.note}</p>
      )}
    </div>
  );
}

function statusVariant(
  status: UsageProviderView['status']
): 'success' | 'warning' | 'destructive' | 'outline' {
  if (status === 'ok') return 'success';
  if (status === 'warning') return 'warning';
  if (status === 'critical') return 'destructive';
  return 'outline';
}

function statusLabel(status: UsageProviderView['status']): string {
  if (status === 'ok') return 'Todo en orden';
  if (status === 'warning') return 'Cerca del límite';
  if (status === 'critical') return 'Límite casi agotado';
  return 'Sin datos';
}

function statusIcon(status: UsageProviderView['status']) {
  if (status === 'ok') return <CheckCircle2 className="h-3 w-3" />;
  if (status === 'warning') return <AlertTriangle className="h-3 w-3" />;
  if (status === 'critical') return <XCircle className="h-3 w-3" />;
  return <AlertTriangle className="h-3 w-3" />;
}

function formatValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  if (unit === 'bytes') return formatBytes(value);
  const abs = Math.abs(value);
  const maximumFractionDigits = abs >= 100 ? 0 : abs >= 1 ? 2 : 3;
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits }).format(value);
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(
    units.length - 1,
    Math.floor(Math.log(value) / Math.log(1024))
  );
  const scaled = value / 1024 ** exponent;
  return `${new Intl.NumberFormat('es-AR', {
    maximumFractionDigits: scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2,
  }).format(scaled)} ${units[exponent]}`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function timeUntil(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diff)) return '—';
  if (diff <= 0) return 'ahora';
  const totalMinutes = Math.ceil(diff / 60_000);
  if (totalMinutes < 60) return `en ${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return `en ${hours} h ${minutes} min`;
  const days = Math.floor(hours / 24);
  return `en ${days} d ${hours % 24} h`;
}
