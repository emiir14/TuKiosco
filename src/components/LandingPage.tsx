import { useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Banknote,
  BookOpenCheck,
  Check,
  ChevronDown,
  FileSpreadsheet,
  LayoutGrid,
  Lock,
  Mic,
  Minus,
  PackageCheck,
  Receipt,
  Scale,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import despensaMostradorImg from '../assets/images/landing_despensa_mostrador_1796788058052.jpg';
import cajaCierreImg from '../assets/images/landing_caja_cierre_1796788057169.jpg';
import {
  BILLING_CYCLES,
  calculatePlanPricing,
  formatPlanPriceArs,
  getBillingCycleOption,
  PLAN_CATALOG,
} from '../lib/plans';
import { VERTICAL_LIST, type VerticalConfig } from '../lib/verticals';
import type { BankTransferConfig, BillingCycle, PlanTier } from '../types';
import { BankTransferCard } from './BankTransferCard';
import { HeroVoiceDemo } from './HeroVoiceDemo';
import { Button, buttonClasses } from './ui/Button';
import { Card } from './ui/Surface';
import { ThemeToggle } from './ui/ThemeToggle';

interface LandingPageProps {
  vertical: VerticalConfig;
  darkMode: boolean;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
  onStartDemo: () => void;
  onOpenAuth: (
    mode: 'register' | 'login',
    options?: { planTier?: PlanTier; billingCycle?: BillingCycle }
  ) => void;
  onNavigate: (path: string) => void;
  onNavigateLegal: (tab: 'terms' | 'privacy') => void;
}

type CounterPanelCategory = 'proveedores' | 'pagos' | 'fiados' | 'envases' | 'resumen';

interface CounterLedgerPreviewGroup {
  key: Exclude<CounterPanelCategory, 'resumen'>;
  tabLabel: string;
  title: string;
  subtitle: string;
  voiceExample: string;
  totalLabel: string;
  totalValue: string;
  accentTone: string;
  icon: typeof Truck;
  rows: Array<{
    who: string;
    detail: string;
    amount: string;
    status: string;
  }>;
}

const COUNTER_LEDGER_GROUPS: CounterLedgerPreviewGroup[] = [
  {
    key: 'proveedores',
    tabLabel: 'Proveedores',
    title: 'Cuánto le debo a qué proveedor',
    subtitle: 'Boletas y mercadería recibida en cuenta corriente',
    voiceExample: '“Debo 84.500 a Distribuidora Norte por bebidas”',
    totalLabel: 'Saldo a pagar',
    totalValue: '$ 165.700',
    accentTone: 'text-amber-700 dark:text-amber-300',
    icon: Truck,
    rows: [
      {
        who: 'Distribuidora Norte (Bebidas)',
        detail: 'Boleta #412 · Pack Coca y aguas',
        amount: '$ 84.500',
        status: 'Pendiente',
      },
      {
        who: 'Cigarrera Sur',
        detail: 'Cartones Marlboro y Philip',
        amount: '$ 62.000',
        status: 'Vence viernes',
      },
      {
        who: 'Panadería San Martín',
        detail: 'Entrega de pan y facturas',
        amount: '$ 19.200',
        status: 'Pendiente',
      },
    ],
  },
  {
    key: 'pagos',
    tabLabel: 'Qué pagué',
    title: 'Qué pagué y a quién',
    subtitle: 'Salidas de efectivo o transferencia descontadas de caja',
    voiceExample: '“Pagué 15.000 de hielo a Polar en efectivo”',
    totalLabel: 'Pagado hoy / semana',
    totalValue: '-$ 68.500',
    accentTone: 'text-primary',
    icon: Banknote,
    rows: [
      {
        who: 'Hielo Polar',
        detail: 'Hielo en bolsa x3 · Caja chica',
        amount: '-$ 15.000',
        status: 'Efectivo',
      },
      {
        who: 'Reparto Golosinas Arcor',
        detail: 'Reposición alfajores y chicles',
        amount: '-$ 42.000',
        status: 'Transferencia',
      },
      {
        who: 'Flete Lácteos',
        detail: 'Descarga y diferencia boleta',
        amount: '-$ 11.500',
        status: 'Efectivo',
      },
    ],
  },
  {
    key: 'fiados',
    tabLabel: 'Fiados',
    title: 'Cuánto fié y quién me debe',
    subtitle: 'Cuentas corrientes de vecinos listas para marcar cobradas',
    voiceExample: '“Anotá 2 Coca 500ml fiado a Juan a 1800”',
    totalLabel: 'Por cobrar',
    totalValue: '$ 11.300',
    accentTone: 'text-amber-700 dark:text-amber-300',
    icon: Users,
    rows: [
      {
        who: 'Juan (Taller)',
        detail: '2x Coca Cola 500ml + 1x Marlboro Box',
        amount: '$ 5.400',
        status: 'Debe',
      },
      {
        who: 'Marta (Vecina)',
        detail: '1x Yerba Playadito 500g',
        amount: '$ 3.100',
        status: 'Debe',
      },
      {
        who: 'Fede (Peluquería)',
        detail: '2x Speed Lata + alfajor',
        amount: '$ 2.800',
        status: 'Cobrar en 1 clic',
      },
    ],
  },
  {
    key: 'envases',
    tabLabel: 'Envases',
    title: 'Quién me debe un envase',
    subtitle: 'Botellas retornables y cajones prestados en el barrio',
    voiceExample: '“Lucas se llevó 2 envases retornables de 1.25L”',
    totalLabel: 'Sin devolver',
    totalValue: '4 envases',
    accentTone: 'text-primary',
    icon: PackageCheck,
    rows: [
      {
        who: 'Lucas (Obra)',
        detail: '2 envases retornables 1.25L Coca Cola',
        amount: '2 unid.',
        status: 'Sin seña',
      },
      {
        who: 'Familia Gómez',
        detail: '1 cajón cerveza vacío',
        amount: '1 cajón',
        status: 'Desde ayer',
      },
      {
        who: 'Sofía (Edificio)',
        detail: '1 envase vidrio 1L',
        amount: '1 unid.',
        status: 'Pendiente',
      },
    ],
  },
];

const SINGLE_ROW_TABS: Array<{
  id: CounterPanelCategory;
  label: string;
  metric: string;
  icon: typeof Truck;
}> = [
  { id: 'proveedores', label: 'Proveedores', metric: '$ 165.700', icon: Truck },
  { id: 'pagos', label: 'Qué pagué', metric: '-$ 68.500', icon: Banknote },
  { id: 'fiados', label: 'Fiados', metric: '$ 11.300', icon: Users },
  { id: 'envases', label: 'Envases', metric: '4 unid.', icon: PackageCheck },
  { id: 'resumen', label: 'Resumen general', metric: '$ 94.600', icon: LayoutGrid },
];

const CAPABILITY_BLOCKS = [
  {
    num: '01',
    stat: '3 seg',
    title: 'Dictás sin frenar la fila',
    desc: 'Ventas, pesos de balanza, fiados y envases hablando natural.',
    icon: BookOpenCheck,
    tone: 'bg-primary text-primary-foreground',
  },
  {
    num: '02',
    stat: '60 min',
    title: 'Candado para cada turno',
    desc: 'Cada cajero edita solo su primera hora; después queda sellado.',
    icon: Lock,
    tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  {
    num: '03',
    stat: '1 clic',
    title: 'Cierre neto y bajada Excel',
    desc: 'Efectivo real en cajón separado de Mercado Pago y gastos.',
    icon: FileSpreadsheet,
    tone: 'bg-primary text-primary-foreground',
  },
  {
    num: '04',
    stat: 'Al día',
    title: 'Proveedores y boletas claras',
    desc: 'Qué pagaste, cuánto debés y qué productos dejan más caja.',
    icon: Receipt,
    tone: 'bg-primary text-primary-foreground',
  },
];

const FAQS: Array<{ q: string; a: string; showTransferCard?: boolean }> = [
  {
    q: '¿Tengo que cargar los precios de toda mi mercadería antes de empezar?',
    a: 'No. TuKiosco no te pide armar listas ni escanear códigos de barras. Empezás en el acto: decís lo que vendiste con su precio del momento y la caja se arma sola.',
  },
  {
    q: '¿Cómo anoto cuánto le debo a un proveedor, qué pagué, fiados y envases?',
    a: 'Igual que hablás en el mostrador. Podés mandar un audio por WhatsApp o dictar en el panel: “pagué 15.000 de hielo en efectivo”, “700 gramos de salame a 5600”, “fiado a Juan 2 cocas”, o anotar envases prestados.',
  },
  {
    q: '¿Qué pasa si trabajan distintos cajeros o turnos?',
    a: 'Como dueño creás un acceso para cada cajero con su horario y WhatsApp propio. Pueden corregir errores únicamente dentro de los primeros 60 minutos; después la venta queda sellada.',
  },
  {
    q: '¿Puedo ver lo de hoy, la semana, el mes o bajar todo a Excel?',
    a: 'Sí. En el Resumen filtrás al instante por hoy, esta semana, este mes o un rango de fechas, y en un clic descargás tu cierre completo en Excel.',
  },
  {
    q: '¿Cómo se paga el plan y qué pasa si dejo de usar el servicio?',
    a: 'Se abona en pesos por transferencia bancaria o billetera virtual, con 15% OFF pagando 6 meses y 25% OFF pagando el año completo. No perdés ni un dato: al vencer tu período tu cuenta pasa a solo lectura para bajar todo a Excel cuando quieras.',
    showTransferCard: true,
  },
  {
    q: '¿Ya emite facturas de ARCA?',
    a: 'El módulo de facturación directa con ARCA (ex AFIP) figura como Próximamente dentro del tablero mientras terminamos la integración oficial.',
  },
];

export function LandingPage({
  vertical,
  darkMode,
  onToggleTheme,
  onStartDemo,
  onOpenAuth,
  onNavigate,
  onNavigateLegal,
}: LandingPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedLedgerTab, setSelectedLedgerTab] =
    useState<CounterPanelCategory>('proveedores');
  const [selectedBillingCycle, setSelectedBillingCycle] =
    useState<BillingCycle>('monthly');
  const [selectedTransferPlan, setSelectedTransferPlan] =
    useState<PlanTier>('asistente');
  const [bankTransferConfig, setBankTransferConfig] =
    useState<BankTransferConfig | null>(null);
  const [despensaImgFailed, setDespensaImgFailed] = useState(false);
  const [cajaImgFailed, setCajaImgFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/billing/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const data = raw as { bankTransfer?: BankTransferConfig } | null;
        if (!cancelled && data?.bankTransfer) {
          setBankTransferConfig(data.bankTransfer);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const activeLedgerGroup = COUNTER_LEDGER_GROUPS.find(
    (g) => g.key === selectedLedgerTab
  );

  return (
    <div
      id="inicio"
      className="landing-palette min-h-screen overflow-x-clip bg-background text-foreground"
    >
      {/* Top Bar: Clean 3-zone layout */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex shrink-0 items-center gap-2 whitespace-nowrap text-foreground"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Store className="h-3.5 w-3.5" />
            </span>
            <span className="text-base font-bold tracking-tight sm:text-lg">TuKiosco</span>
          </a>

          <nav
            aria-label="Navegación principal"
            className="hidden items-center gap-6 text-sm font-medium text-muted-foreground lg:flex"
          >
            <a
              href="#panel-mostrador"
              className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Mostrador en vivo
            </a>
            <a
              href="#deja-el-cuaderno"
              className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Rentabilidad
            </a>
            <a
              href="#planes"
              className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Planes
            </a>
            <a
              href="#comparativa"
              className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Comparativa
            </a>
            <a
              href="#preguntas"
              className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Preguntas
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
            <Button
              variant="secondary"
              size="sm"
              className="whitespace-nowrap px-2.5 sm:px-3"
              onClick={() => onOpenAuth('login')}
            >
              Ingresar
            </Button>
            <Button
              variant="accent"
              size="sm"
              className="whitespace-nowrap px-2.5 sm:px-3"
              onClick={() => onOpenAuth('register')}
            >
              Crear cuenta
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section with Interactive Vertical Selector & Live Audio Demo */}
        <section className="relative overflow-hidden border-b border-border/70">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 right-0 h-80 w-80 rounded-full bg-primary/10 blur-3xl sm:h-[420px] sm:w-[420px]"
          />
          <div className="mx-auto max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-12 sm:pb-16 lg:px-8 lg:pt-14 lg:pb-20">
            <motion.div
              key={vertical.key}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: 'easeOut' }}
              className="grid grid-cols-1 items-center gap-7 sm:gap-10 lg:grid-cols-12 lg:gap-12"
            >
              <div className="flex min-w-0 flex-col justify-center lg:col-span-6">
                <p className="mb-2 text-xs font-semibold tracking-wide text-primary sm:mb-3">
                  {vertical.eyebrow}
                </p>
                <h1 className="text-balance text-[1.75rem] leading-[1.13] font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.05rem] lg:leading-[1.07]">
                  {vertical.h1}
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:mt-4 sm:text-lg">
                  {vertical.heroSubtitle}
                </p>

                <div className="mt-5 flex flex-col items-stretch gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                  <a
                    href="/demo"
                    onClick={(e) => {
                      e.preventDefault();
                      onStartDemo();
                    }}
                    className={buttonClasses({
                      variant: 'accent',
                      size: 'lg',
                      className: 'w-full shadow-sm sm:w-auto',
                    })}
                  >
                    <span>Probar la Demo ahora</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <span className="text-center text-xs text-muted-foreground sm:text-left">
                    Sin tarjeta · Sin cargar listas de stock
                  </span>
                </div>

                {/* Unboxed clean proof & interactive trade switcher */}
                <div className="mt-7 border-t border-border pt-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
                    <span>Audio de WhatsApp y Web</span>
                    <span aria-hidden="true">·</span>
                    <span>Gramos, kilos y fiados</span>
                    <span aria-hidden="true">·</span>
                    <span>Descarga en Excel</span>
                  </div>

                  <div
                    role="navigation"
                    aria-label="Elegir rubro de comercio"
                    className="mt-3 flex items-center gap-1 overflow-x-auto pb-1 sm:flex-wrap"
                  >
                    {VERTICAL_LIST.map((v) => {
                      const active = v.key === vertical.key;
                      return (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() => onNavigate(v.path)}
                          className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          {v.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <HeroVoiceDemo
                exampleTranscript={vertical.exampleTranscript}
                exampleItems={vertical.exampleItems}
                exampleTotal={vertical.exampleTotal}
              />
            </motion.div>
          </div>
        </section>

        {/* Showcase: All 5 Cards Strictly in ONE Single Row + Live Stage */}
        <section
          id="panel-mostrador"
          className="scroll-mt-16 bg-muted/35 py-12 sm:py-16 lg:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-wide text-primary">
                  Panel de mostrador en vivo
                </p>
                <h2 className="mt-1.5 text-balance text-2xl leading-snug font-bold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                  Todo ordenado en un solo lugar
                </h2>
              </div>
              <Button variant="accent" size="md" onClick={onStartDemo} className="shrink-0 self-start sm:self-auto">
                <span>Probar en la demo</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>

            {/* 5 Category Cards strictly on ONE horizontal row */}
            <div
              className="mt-6 flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-5 sm:gap-3 sm:overflow-visible sm:pb-0"
              role="tablist"
              aria-label="Filtrar qué querés ver del panel"
            >
              {SINGLE_ROW_TABS.map((tab) => {
                const active = selectedLedgerTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedLedgerTab(tab.id)}
                    className={`group flex min-w-[140px] shrink-0 flex-col justify-between rounded-xl border p-3 text-left transition-all duration-150 sm:min-w-0 sm:p-4 ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border bg-card text-foreground hover:-translate-y-0.5 hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                          active
                            ? 'bg-primary-foreground/15 text-primary-foreground'
                            : 'bg-primary/10 text-primary'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span
                        className={`font-mono-num whitespace-nowrap text-xs font-semibold ${
                          active ? 'text-primary-foreground/90' : 'text-muted-foreground'
                        }`}
                      >
                        {tab.metric}
                      </span>
                    </div>
                    <span className="mt-2.5 truncate whitespace-nowrap text-xs font-bold sm:text-sm">
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Tab Live Detail Card */}
            <div className="mt-5">
              <AnimatePresence mode="wait">
                {selectedLedgerTab === 'resumen' ? (
                  <motion.div
                    key="ledger-resumen-general"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
                  >
                    <Card className="p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <LayoutGrid className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-foreground">
                              Resumen general del mostrador
                            </h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Cierre unificado de efectivo, pagos, fiados y envases
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="block text-[0.6875rem] text-muted-foreground">
                            Efectivo en cajón
                          </span>
                          <span className="font-mono-num text-lg font-bold text-primary">
                            $ 94.600
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 divide-y divide-border">
                        {COUNTER_LEDGER_GROUPS.map((g) => {
                          const topRow = g.rows[0];
                          return (
                            <div
                              key={g.key}
                              className="flex items-center justify-between gap-3 py-3 text-xs sm:text-sm"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-foreground">
                                  {g.tabLabel} · {topRow.who}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {topRow.detail}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className={`font-mono-num font-semibold ${g.accentTone}`}>
                                  {topRow.amount}
                                </p>
                                <p className="text-[0.6875rem] text-muted-foreground">
                                  {topRow.status}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  </motion.div>
                ) : (
                  activeLedgerGroup && (
                    <motion.div
                      key={`ledger-${activeLedgerGroup.key}`}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                      transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
                    >
                      <Card className="p-5 sm:p-6">
                        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                              <activeLedgerGroup.icon className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-foreground">
                                {activeLedgerGroup.title}
                              </h3>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {activeLedgerGroup.subtitle}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="block text-[0.6875rem] text-muted-foreground">
                              {activeLedgerGroup.totalLabel}
                            </span>
                            <span
                              className={`font-mono-num text-lg font-bold ${activeLedgerGroup.accentTone}`}
                            >
                              {activeLedgerGroup.totalValue}
                            </span>
                          </div>
                        </div>

                        <div className="mt-4 divide-y divide-border">
                          {activeLedgerGroup.rows.map((row) => (
                            <div
                              key={row.who}
                              className="flex items-center justify-between gap-3 py-3 text-xs sm:text-sm"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-foreground">
                                  {row.who}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {row.detail}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p
                                  className={`font-mono-num font-semibold ${activeLedgerGroup.accentTone}`}
                                >
                                  {row.amount}
                                </p>
                                <p className="text-[0.6875rem] text-muted-foreground">
                                  {row.status}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                          <span className="inline-flex items-center gap-2 text-muted-foreground">
                            <Mic className="h-3.5 w-3.5 text-primary" />
                            <span>
                              Dictalo así:{' '}
                              <strong className="text-foreground">
                                {activeLedgerGroup.voiceExample}
                              </strong>
                            </span>
                          </span>
                        </div>
                      </Card>
                    </motion.div>
                  )
                )}
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* Profitability Bento Section (Crisp Concise Copy + Visual Photography) */}
        <section
          id="deja-el-cuaderno"
          className="scroll-mt-16 border-y border-border bg-card py-12 sm:py-16 lg:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-wide text-primary">
                  Pensado para cuidar tu rentabilidad
                </p>
                <h2 className="mt-1.5 text-balance text-2xl leading-snug font-bold tracking-tight text-foreground sm:text-4xl">
                  {vertical.problemHeadline}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                  {vertical.problemSubtitle}
                </p>
              </div>
              <a
                href="/demo"
                onClick={(e) => {
                  e.preventDefault();
                  onStartDemo();
                }}
                className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                <span>Ver orden de caja en vivo</span>
                <ArrowRight className="h-4 w-4" />
              </a>
            </div>

            <div className="mt-8 grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
              {/* Visual Spotlight Card: Weighed goods & counter agility */}
              <motion.div
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: 'easeOut' }}
                className="relative flex min-h-[290px] flex-col justify-end overflow-hidden rounded-xl border border-border bg-zinc-900 lg:col-span-5"
              >
                {!despensaImgFailed ? (
                  <img
                    src={despensaMostradorImg}
                    alt="Mostrador de despensa argentina con balanza, fiambres y pan fresco"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setDespensaImgFailed(true)}
                    className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 hover:scale-[1.02]"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-emerald-950 to-zinc-900 text-emerald-300">
                    <Scale className="h-12 w-12" />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                <div className="relative p-5 text-white sm:p-6">
                  <p className="text-xs font-medium text-emerald-300">
                    Balanza y venta por peso
                  </p>
                  <p className="mt-1 text-lg font-bold leading-snug text-balance">
                    “700 gramos de salame, un kilo y medio de pan”
                  </p>
                  <p className="mt-1.5 text-xs text-zinc-200">
                    Entiende gramos, fracciones de kilo y el importe exacto al instante.
                  </p>
                </div>
              </motion.div>

              {/* 4 Concise Numbered Bento Capabilities */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
                {CAPABILITY_BLOCKS.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <motion.div
                      key={item.num}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.22,
                        delay: prefersReducedMotion ? 0 : idx * 0.04,
                        ease: 'easeOut',
                      }}
                    >
                      <Card className="flex h-full flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${item.tone}`}>
                              <Icon className="h-4 w-4" />
                            </div>
                            <span className="font-mono-num text-xs font-semibold text-muted-foreground">
                              {item.num} · {item.stat}
                            </span>
                          </div>
                          <h3 className="mt-4 text-base font-bold text-foreground">
                            {item.title}
                          </h3>
                          <p className="mt-1 text-sm text-muted-foreground">{item.desc}</p>
                        </div>
                      </Card>
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Secondary Editorial Split: Evening Reconciliation */}
            <div className="mt-5 grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
              <div className="flex flex-col justify-center rounded-xl border border-border bg-muted/35 p-6 sm:p-8 lg:col-span-6">
                <p className="text-xs font-semibold text-primary">
                  Control real de caja diaria
                </p>
                <h3 className="mt-2 text-balance text-xl font-bold text-foreground sm:text-2xl">
                  Cerrás la persiana sabiendo exactamente cuánta plata queda
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Efectivo en cajón, Mercado Pago, gastos de proveedores y fiados cobrados en una sola vista. Listo para Excel.
                </p>
                <div className="mt-5 grid grid-cols-3 gap-3 border-t border-border pt-4">
                  <div>
                    <span className="block font-mono-num text-lg font-bold text-foreground">
                      1 clic
                    </span>
                    <span className="text-xs text-muted-foreground">Cierre Excel</span>
                  </div>
                  <div>
                    <span className="block font-mono-num text-lg font-bold text-primary">
                      +4 medios
                    </span>
                    <span className="text-xs text-muted-foreground">De cobro</span>
                  </div>
                  <div>
                    <span className="block font-mono-num text-lg font-bold text-foreground">
                      0 stock
                    </span>
                    <span className="text-xs text-muted-foreground">Carga previa</span>
                  </div>
                </div>
              </div>

              <div className="relative min-h-[230px] overflow-hidden rounded-xl border border-border bg-zinc-900 lg:col-span-6">
                {!cajaImgFailed ? (
                  <img
                    src={cajaCierreImg}
                    alt="Tablet sobre mostrador de comercio argentino mostrando resumen de ventas y cierre diario"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setCajaImgFailed(true)}
                    className="h-full w-full object-cover object-center"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center bg-gradient-to-br from-emerald-950 to-zinc-900 text-emerald-300">
                    <FileSpreadsheet className="h-12 w-12" />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  <p className="text-xs font-medium text-emerald-300">
                    Desde el celu o la compu del mostrador
                  </p>
                  <p className="mt-0.5 text-sm font-semibold">
                    Tu panel actualizado en tiempo real entre turnos y WhatsApp.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Comparison Section (Mobile Stacked Cards + Desktop Table) */}
        <section id="comparativa" className="scroll-mt-16 border-b border-border bg-muted/25 py-12 sm:py-16">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <div className="text-left sm:text-center">
              <p className="text-xs font-semibold tracking-wide text-primary">
                Comparativa en el mostrador
              </p>
              <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground sm:mt-2 sm:text-3xl">
                Dejá de perder horas cuadrando cuentas a mano
              </h2>
            </div>

            {/* Mobile Stacked Cards (< md) */}
            <div className="mt-6 space-y-3 md:hidden">
              {[
                {
                  topic: 'Anotar ventas, pesos, fiados, proveedores y envases hablando',
                  tukiosco: 'Por WhatsApp o Web',
                  notebook: 'No',
                  legacy: 'No',
                },
                {
                  topic: 'Empezar hoy sin cargar miles de precios ni códigos',
                  tukiosco: 'Sí, en el momento',
                  notebook: 'Sí',
                  legacy: 'No (semanas de carga)',
                },
                {
                  topic: 'Protección contra borrados o cambios de turno',
                  tukiosco: 'Candado automático de 1 hora',
                  notebook: 'No (tachan hojas)',
                  legacy: 'Solo planes caros',
                },
                {
                  topic: 'Ver caja por hoy, semana o mes y bajar tu cierre en Excel',
                  tukiosco: 'En tiempo real + Excel',
                  notebook: 'Sumando a mano',
                  legacy: 'Sí',
                },
              ].map((row) => (
                <Card key={row.topic} className="p-4">
                  <p className="text-sm font-semibold text-foreground">{row.topic}</p>
                  <div className="mt-3 rounded-lg bg-primary/10 px-3 py-2 text-xs">
                    <span className="block text-[0.6875rem] font-medium text-primary">TuKiosco</span>
                    <span className="mt-0.5 inline-flex items-center gap-1.5 font-semibold text-primary">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>{row.tukiosco}</span>
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-xs">
                    <div>
                      <span className="block text-[0.6875rem] text-muted-foreground">Cuaderno</span>
                      <span className="font-medium text-foreground">{row.notebook}</span>
                    </div>
                    <div>
                      <span className="block text-[0.6875rem] text-muted-foreground">
                        Sistema tradicional
                      </span>
                      <span className="font-medium text-muted-foreground">{row.legacy}</span>
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="mt-10 hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/60 text-xs font-semibold text-muted-foreground">
                    <th className="px-5 py-4">Lo que pasa todos los días</th>
                    <th className="px-5 py-4">Cuaderno / Papelitos</th>
                    <th className="px-5 py-4">Sistema tradicional con stock</th>
                    <th className="bg-primary/10 px-5 py-4 text-primary">TuKiosco</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="px-5 py-4 font-medium text-foreground">
                      Anotar ventas, pesos, fiados, proveedores y envases hablando
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">
                      <Minus className="h-4 w-4" />
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">
                      <Minus className="h-4 w-4" />
                    </td>
                    <td className="bg-primary/5 px-5 py-4 font-semibold text-primary">
                      <span className="inline-flex items-center gap-1.5">
                        <Check className="h-4 w-4" /> Por WhatsApp o Web
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-4 font-medium text-foreground">
                      Empezar hoy sin cargar miles de precios ni códigos
                    </td>
                    <td className="px-5 py-4 text-foreground">Sí</td>
                    <td className="px-5 py-4 text-muted-foreground">No (semanas de carga)</td>
                    <td className="bg-primary/5 px-5 py-4 font-semibold text-primary">
                      Sí, en el momento
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-4 font-medium text-foreground">
                      Protección contra borrados o cambios de turno
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">No (tachan hojas)</td>
                    <td className="px-5 py-4 text-foreground">Solo planes caros</td>
                    <td className="bg-primary/5 px-5 py-4 font-semibold text-primary">
                      Candado automático de 1 hora
                    </td>
                  </tr>
                  <tr>
                    <td className="px-5 py-4 font-medium text-foreground">
                      Ver caja por hoy, semana o mes y bajar tu cierre en Excel
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">Sumando a mano</td>
                    <td className="px-5 py-4 text-foreground">Sí</td>
                    <td className="bg-primary/5 px-5 py-4 font-semibold text-primary">
                      En tiempo real + Excel
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Pricing Tiers Section */}
        <section id="planes" className="scroll-mt-16 border-y border-border bg-muted/70 py-16 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold tracking-wide text-primary">
                  Planes transparentes en pesos · Transferencia bancaria
                </p>
                <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  Arrancás con todo el mostrador y escalás si querés bot o stock
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
                  El Plan Base incluye 100% de la caja por voz, WhatsApp, gramos, fiados y Excel.
                  Ahorrá 15% pagando 6 meses o 25% pagando el año completo.
                </p>
              </div>

              {/* Period Switcher */}
              <div
                role="group"
                aria-label="Elegir duración del plan"
                className="grid grid-cols-3 gap-1.5 self-start rounded-xl border border-border bg-card p-1.5 shadow-xs lg:self-auto"
              >
                {BILLING_CYCLES.map((cycle) => {
                  const active = selectedBillingCycle === cycle.id;
                  return (
                    <button
                      key={cycle.id}
                      type="button"
                      data-testid={`landing-cycle-${cycle.id}`}
                      onClick={() => setSelectedBillingCycle(cycle.id)}
                      className={`rounded-lg px-3 py-2 text-center transition-colors ${
                        active
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      <span className="block text-xs font-bold leading-tight whitespace-nowrap">
                        {cycle.id === 'monthly'
                          ? 'Mensual'
                          : cycle.id === 'semiannual'
                          ? '6 meses'
                          : '12 meses'}
                      </span>
                      {cycle.badge ? (
                        <span
                          className={`mt-0.5 block text-[10px] font-bold whitespace-nowrap ${
                            active ? 'text-primary-foreground/95' : 'text-primary'
                          }`}
                        >
                          {cycle.badge}
                        </span>
                      ) : (
                        <span
                          className={`mt-0.5 block text-[10px] whitespace-nowrap ${
                            active ? 'text-primary-foreground/80' : 'text-muted-foreground'
                          }`}
                        >
                          Sin descuento
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {PLAN_CATALOG.map((plan) => {
                const pricing = calculatePlanPricing(plan.priceArs, selectedBillingCycle);
                const cycleOpt = getBillingCycleOption(selectedBillingCycle);
                return (
                  <Card
                    key={plan.id}
                    data-testid={`landing-plan-${plan.id}`}
                    className={`flex flex-col justify-between p-6 ${
                      plan.highlighted
                        ? 'border-primary/60 shadow-sm ring-1 ring-primary/20'
                        : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                            {plan.badge || plan.shortName}
                          </p>
                          <h3 className="mt-1 text-xl font-bold tracking-tight text-foreground">
                            {plan.name}
                          </h3>
                        </div>
                        {plan.id === 'stock' && (
                          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-700 dark:text-emerald-300">
                            Más completo
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-sm text-muted-foreground">{plan.tagline}</p>

                      <div className="mt-5 border-y border-border py-4">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-mono-num text-3xl font-bold tracking-tight text-foreground">
                            {formatPlanPriceArs(pricing.effectiveMonthlyArs)}
                          </span>
                          <span className="text-xs font-medium text-muted-foreground">/mes</span>
                          {pricing.discountPercent > 0 && (
                            <span className="font-mono-num text-xs font-medium text-muted-foreground line-through">
                              {formatPlanPriceArs(pricing.regularMonthlyArs)}
                            </span>
                          )}
                        </div>
                        {pricing.months > 1 ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono-num font-semibold text-foreground">
                              Total {cycleOpt.label}: {formatPlanPriceArs(pricing.totalArs)}
                            </span>
                            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-bold text-primary">
                              Ahorrás {formatPlanPriceArs(pricing.savingsArs)}
                            </span>
                          </div>
                        ) : (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            Abono mensual por transferencia
                          </p>
                        )}
                      </div>

                      <ul className="mt-5 space-y-2.5 text-sm text-foreground">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-7 flex flex-col gap-2">
                      <Button
                        variant={plan.highlighted ? 'primary' : 'secondary'}
                        size="md"
                        fullWidth
                        onClick={() => {
                          setSelectedTransferPlan(plan.id);
                          onOpenAuth('register', {
                            planTier: plan.id,
                            billingCycle: selectedBillingCycle,
                          });
                        }}
                      >
                        <span>Elegir {plan.name}</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                      <div className="flex items-center justify-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTransferPlan(plan.id);
                            const faqIndex = FAQS.findIndex((f) => f.showTransferCard);
                            if (faqIndex >= 0) setOpenFaq(faqIndex);
                            window.setTimeout(() => {
                              document
                                .getElementById('faq-pago-transferencia')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }, 50);
                          }}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          Ver cómo se paga
                        </button>
                        <span className="text-border">·</span>
                        <button
                          type="button"
                          onClick={onStartDemo}
                          className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        >
                          Probar Demo
                        </button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="preguntas" className="scroll-mt-16 bg-background py-16 sm:py-24">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <div className="text-left sm:text-center">
              <p className="text-xs font-semibold tracking-wide text-primary">
                Preguntas frecuentes
              </p>
              <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground sm:mt-2 sm:text-3xl">
                Lo que todo dueño pregunta antes de arrancar
              </h2>
            </div>

            <div className="mt-7 divide-y divide-border rounded-xl border border-border bg-card px-4 sm:mt-10 sm:px-6">
              {FAQS.map((item, index) => {
                const isOpen = openFaq === index;
                return (
                  <div
                    key={item.q}
                    id={item.showTransferCard ? 'faq-pago-transferencia' : undefined}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : index)}
                      className="flex w-full items-center justify-between gap-4 py-5 text-left"
                    >
                      <span className="text-base font-semibold text-foreground">{item.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-150 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="space-y-4 pb-5">
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {item.a}
                        </p>
                        {item.showTransferCard && (
                          <div id="transferencia-planes" className="space-y-3 pt-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {PLAN_CATALOG.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => setSelectedTransferPlan(p.id)}
                                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                      selectedTransferPlan === p.id
                                        ? 'border-primary bg-primary/10 text-primary'
                                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    {p.shortName}
                                  </button>
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {BILLING_CYCLES.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => setSelectedBillingCycle(c.id)}
                                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                      selectedBillingCycle === c.id
                                        ? 'border-primary bg-primary/10 text-primary'
                                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    {c.id === 'monthly'
                                      ? '1 mes'
                                      : c.id === 'semiannual'
                                      ? '6 meses (-15%)'
                                      : '12 meses (-25%)'}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <BankTransferCard
                              compact
                              planTier={selectedTransferPlan}
                              billingCycle={selectedBillingCycle}
                              bankTransfer={bankTransferConfig}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final Conversion Banner */}
        <section className="mx-auto max-w-7xl px-4 pb-14 sm:px-6 sm:pb-20 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-primary px-6 py-8 text-primary-foreground shadow-sm sm:px-10 sm:py-12">
            <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold opacity-90">
                  Mostrador interactivo sin registro
                </p>
                <h2 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
                  Probalo ahora con un {vertical.tradeNoun} de ejemplo en vivo
                </h2>
                <p className="mt-2 text-sm opacity-90 sm:text-base">
                  Dictá una venta, anotá un fiado o cargá 700 gramos de salame y mirá cómo cierra la caja en segundos.
                </p>
              </div>
              <a
                href="/demo"
                onClick={(e) => {
                  e.preventDefault();
                  onStartDemo();
                }}
                className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-zinc-950 px-5 py-3 text-sm font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90 sm:w-auto"
              >
                <span>Probar la Demo ahora</span>
                <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Modern Multi-Column Commercial Footer */}
      <footer className="border-t border-zinc-800 bg-zinc-950 text-zinc-300">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
            {/* Brand Column */}
            <div className="lg:col-span-4">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-2 text-white"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-600 text-white">
                  <Store className="h-4 w-4" />
                </span>
                <span className="text-lg font-bold tracking-tight">TuKiosco</span>
              </a>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-400">
                Caja ágil por voz y WhatsApp para kioscos, maxikioscos, despensas y polirrubros argentinos.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <span>Argentina</span>
                <span aria-hidden="true">·</span>
                <span>ARS / USD / UYU</span>
                <span aria-hidden="true">·</span>
                <span>Cierre en Excel</span>
              </div>
            </div>

            {/* Product Links */}
            <div className="lg:col-span-3">
              <h3 className="text-xs font-semibold tracking-wide text-white">Producto</h3>
              <ul className="mt-3 space-y-2.5 text-sm">
                <li>
                  <a
                    href="#panel-mostrador"
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Mostrador en vivo
                  </a>
                </li>
                <li>
                  <a
                    href="#deja-el-cuaderno"
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Control de rentabilidad
                  </a>
                </li>
                <li>
                  <a
                    href="#planes"
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Planes y precios
                  </a>
                </li>
                <li>
                  <a
                    href="#comparativa"
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Comparativa
                  </a>
                </li>
                <li>
                  <a
                    href="#preguntas"
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Preguntas frecuentes
                  </a>
                </li>
              </ul>
            </div>

            {/* Verticals */}
            <div className="lg:col-span-2">
              <h3 className="text-xs font-semibold tracking-wide text-white">Rubros</h3>
              <ul className="mt-3 space-y-2.5 text-sm">
                {VERTICAL_LIST.map((v) => (
                  <li key={v.key}>
                    <a
                      href={v.path}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(v.path);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="text-zinc-400 transition-colors hover:text-white"
                    >
                      {v.shortLabel}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Access & Legal */}
            <div className="lg:col-span-3">
              <h3 className="text-xs font-semibold tracking-wide text-white">Acceso y legal</h3>
              <ul className="mt-3 space-y-2.5 text-sm">
                <li>
                  <a
                    href="/demo"
                    onClick={(e) => {
                      e.preventDefault();
                      onStartDemo();
                    }}
                    className="font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
                  >
                    Probar Demo gratis
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Ingresar al tablero
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="text-zinc-400 transition-colors hover:text-white"
                  >
                    Crear cuenta nueva
                  </button>
                </li>
                <li>
                  <a
                    href="/terminos"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateLegal('terms');
                    }}
                    className="text-zinc-400 underline-offset-4 transition-colors hover:text-white hover:underline"
                  >
                    Términos y Condiciones
                  </a>
                </li>
                <li>
                  <a
                    href="/privacidad"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateLegal('privacy');
                    }}
                    className="text-zinc-400 underline-offset-4 transition-colors hover:text-white hover:underline"
                  >
                    Política de Privacidad
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-zinc-800/80 pt-6 text-xs text-zinc-500 sm:flex-row sm:items-center">
            <p>© {new Date().getFullYear()} TuKiosco. Todos los derechos reservados.</p>
            <p>Hecho para kioscos, maxikioscos, despensas y polirrubros de Argentina.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
