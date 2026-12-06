import { useState, type MouseEvent } from 'react';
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
  Minus,
  PackageCheck,
  Receipt,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import type { VerticalConfig } from '../lib/verticals';
import { HeroVoiceDemo } from './HeroVoiceDemo';
import { Button, buttonClasses } from './ui/Button';
import { Card } from './ui/Surface';
import { ThemeToggle } from './ui/ThemeToggle';

interface LandingPageProps {
  vertical: VerticalConfig;
  darkMode: boolean;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
  onStartDemo: () => void;
  onOpenAuth: (mode: 'register' | 'login') => void;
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
    title: 'Cuánto fie / me debe tal persona',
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

const FAQS = [
  {
    q: '¿Tengo que cargar los precios de toda mi mercadería antes de empezar?',
    a: 'No. TuKiosco no te pide armar listas ni escanear códigos de barras. Empezás en el acto: decís lo que vendiste con su precio del momento y la caja se arma sola.',
  },
  {
    q: '¿Cómo anoto cuánto le debo a un proveedor, qué pagué, fiados y envases?',
    a: 'Igual que hablás en el mostrador. Podés mandar un audio por WhatsApp o escribirlo en el panel: “pagué 15.000 de hielo en efectivo”, “anotá fiado a Juan 2 cocas”, o registrar qué proveedor pagaste y qué envase prestaste. Todo queda ordenado por categoría.',
  },
  {
    q: '¿Qué pasa si trabajan distintos cajeros o turnos?',
    a: 'Como dueño creás un acceso para cada cajero con su horario y WhatsApp propio. Pueden corregir un error únicamente dentro de los primeros 60 minutos; después la venta queda sellada y sabés a qué hora vendieron por primera y última vez.',
  },
  {
    q: '¿Puedo ver lo de hoy, la semana, el mes o bajar todo a Excel?',
    a: 'Sí. En el Resumen filtrás al instante por hoy, esta semana, este mes o un rango personalizado de fechas, y en un clic descargás tu cierre completo en Excel con ventas, gastos, fiados y equipo.',
  },
  {
    q: '¿Qué pasa si algún día dejo de usar el servicio?',
    a: 'No perdés ni un solo dato. Si dejás de renovar o finaliza tu período abonado, tu cuenta pasa a modo solo lectura con respaldo completo disponible para bajar toda tu historia en Excel cuando quieras.',
  },
  {
    q: '¿Ya emite facturas de ARCA?',
    a: 'El módulo de facturación directa con ARCA (ex AFIP) figura como Próximamente dentro del tablero mientras terminamos la integración oficial. Ya podés probar la vista previa de comprobantes con tus propias ventas.',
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

  const activeLedgerGroup = COUNTER_LEDGER_GROUPS.find(
    (g) => g.key === selectedLedgerTab
  );

  return (
    <div
      id="inicio"
      className="landing-palette min-h-screen overflow-x-clip bg-background text-foreground"
    >
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 shrink-0 items-center gap-2.5 sm:gap-3.5">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-foreground sm:gap-2"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Store className="h-3.5 w-3.5" />
              </span>
              <span className="text-base font-bold tracking-tight sm:text-lg">TuKiosco</span>
            </a>
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className="hidden shrink-0 whitespace-nowrap text-xs font-semibold text-primary underline-offset-4 transition-opacity hover:underline hover:opacity-85 sm:inline-block"
            >
              Probar Demo
            </a>
          </div>

          <nav
            aria-label="Navegación principal"
            className="hidden items-center gap-6 text-sm font-medium text-muted-foreground lg:flex"
          >
            <a
              href="#panel-mostrador"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
            >
              Qué podés anotar
            </a>
            <a
              href="#deja-el-cuaderno"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
            >
              Por qué cambiar
            </a>
            <a
              href="#comparativa"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
            >
              Comparativa
            </a>
            <a
              href="#preguntas"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
            >
              Preguntas
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
            <Button
              variant="secondary"
              size="sm"
              className="px-2.5 sm:px-3"
              onClick={() => onOpenAuth('login')}
            >
              Ingresar
            </Button>
            <Button
              variant="accent"
              size="sm"
              className="px-2.5 sm:px-3"
              onClick={() => onOpenAuth('register')}
            >
              Crear cuenta
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section (Compact mobile first-screen so headline + CTA + live visual all appear cleanly) */}
        <section className="mx-auto max-w-7xl px-4 pt-5 pb-10 sm:px-6 sm:pt-10 sm:pb-14 lg:px-8 lg:pt-16 lg:pb-20">
          <motion.div
            key={vertical.key}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: 'easeOut' }}
            className="grid grid-cols-1 items-center gap-6 sm:gap-9 lg:grid-cols-12 lg:gap-12"
          >
            <div className="flex min-w-0 flex-col justify-center lg:col-span-6">
              <p className="mb-2 hidden text-xs font-semibold tracking-wide text-primary sm:mb-3 sm:block">
                {vertical.eyebrow}
              </p>
              <h1 className="text-balance text-[1.7rem] leading-[1.15] font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.05rem] lg:leading-[1.08]">
                {vertical.h1}
              </h1>
              <p className="mt-2.5 max-w-xl text-sm leading-snug text-muted-foreground sm:mt-4 sm:text-lg sm:leading-relaxed">
                {vertical.heroSubtitle}
              </p>

              <div className="mt-4 flex flex-col items-stretch gap-2 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                <a
                  href="/demo"
                  onClick={(e) => {
                    e.preventDefault();
                    onStartDemo();
                  }}
                  className={buttonClasses({
                    variant: 'accent',
                    size: 'lg',
                    className: 'w-full sm:w-auto',
                  })}
                >
                  <span>Probar la Demo ahora</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
                <span className="text-center text-xs text-muted-foreground sm:text-left">
                  Entrás directo al panel real · Sin tarjeta ni listas de stock
                </span>
              </div>

              <div className="mt-8 hidden flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-6 text-xs font-medium text-muted-foreground lg:flex">
                <span>Ventas y gastos al toque</span>
                <span aria-hidden="true">·</span>
                <span>Deudas a proveedores y pagos</span>
                <span aria-hidden="true">·</span>
                <span>Fiados y envases retornables</span>
              </div>
            </div>

            <HeroVoiceDemo
              exampleTranscript={vertical.exampleTranscript}
              exampleItems={vertical.exampleItems}
              exampleTotal={vertical.exampleTotal}
            />
          </motion.div>
        </section>

        {/* Showcase: Side Heading + Single-Panel Switcher + Resumen General */}
        <section
          id="panel-mostrador"
          className="scroll-mt-16 border-t border-border bg-muted/35 py-10 sm:py-14 lg:py-16"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-start gap-6 sm:gap-8 lg:grid-cols-12 lg:gap-10">
              {/* Left Side: Heading + Selector Tabs + CTA (compact, no wasted vertical space) */}
              <div className="min-w-0 lg:col-span-5">
                <h2 className="text-balance text-xl leading-snug font-bold tracking-tight text-foreground sm:text-3xl">
                  ¿Sabés cuánto le debés a cada proveedor, qué pagaste, a quién le fiaste y quién te debe un envase?
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground sm:mt-3 sm:text-base">
                  Dejá atrás los papelitos pegados en la caja. Elegí qué querés revisar del
                  mostrador o mirá el resumen general en un solo vistazo:
                </p>

                <div
                  className="mt-4 flex flex-wrap gap-1.5 sm:mt-5 sm:gap-2"
                  role="tablist"
                  aria-label="Filtrar qué querés ver del panel"
                >
                  {(
                    [
                      { id: 'proveedores', label: 'Proveedores' },
                      { id: 'pagos', label: 'Qué pagué' },
                      { id: 'fiados', label: 'Fiados' },
                      { id: 'envases', label: 'Envases' },
                      { id: 'resumen', label: 'Resumen general' },
                    ] as const
                  ).map((tab) => {
                    const active = selectedLedgerTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedLedgerTab(tab.id)}
                        className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all sm:px-3.5 sm:py-2 ${
                          active
                            ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                            : 'border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 hidden flex-wrap items-center gap-3 border-t border-border pt-5 lg:flex">
                  <Button variant="accent" size="md" onClick={onStartDemo}>
                    <span>Abrir demo interactiva</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Probá anotar un fiado o gasto en vivo
                  </span>
                </div>
              </div>

              {/* Right Side: Single Focused View (1 category at a time OR 5th Resumen general) */}
              <div className="min-w-0 lg:col-span-7">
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
                                Tu cierre completo con proveedores, salidas, fiados y envases juntos
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="block text-[0.6875rem] text-muted-foreground">
                              Efectivo en cajón
                            </span>
                            <span className="font-mono-num text-base font-bold text-primary">
                              $ 94.600
                            </span>
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {COUNTER_LEDGER_GROUPS.map((g) => (
                            <button
                              key={g.key}
                              type="button"
                              onClick={() => setSelectedLedgerTab(g.key)}
                              className="rounded-lg border border-border bg-muted/35 p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/60"
                            >
                              <span className="block text-[0.6875rem] font-medium text-muted-foreground">
                                {g.tabLabel}
                              </span>
                              <span
                                className={`mt-1 block font-mono-num text-sm font-bold ${g.accentTone}`}
                              >
                                {g.totalValue}
                              </span>
                            </button>
                          ))}
                        </div>

                        <div className="mt-4 divide-y divide-border">
                          {COUNTER_LEDGER_GROUPS.map((g) => {
                            const topRow = g.rows[0];
                            return (
                              <div
                                key={g.key}
                                className="flex items-center justify-between gap-3 py-2.5 text-xs sm:text-sm"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground">
                                    {g.tabLabel}: {topRow.who}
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
                        <Card className="flex flex-col justify-between p-5 sm:p-6">
                          <div>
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
                                  className={`font-mono-num text-base font-bold ${activeLedgerGroup.accentTone}`}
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
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                            <span className="text-muted-foreground">
                              Así lo anotás:{' '}
                              <strong className="text-foreground">
                                {activeLedgerGroup.voiceExample}
                              </strong>
                            </span>
                          </div>
                        </Card>
                      </motion.div>
                    )
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </section>

        {/* Commercial Value Proposition (PAS) */}
        <section
          id="deja-el-cuaderno"
          className="scroll-mt-16 border-y border-border bg-card py-11 sm:py-16 lg:py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-8 sm:gap-12 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <p className="text-xs font-semibold tracking-wide text-primary">
                  Pensado para cuidar tu rentabilidad
                </p>
                <h2 className="mt-2 text-balance text-2xl leading-snug font-bold tracking-tight text-foreground sm:text-4xl">
                  {vertical.problemHeadline}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:mt-4 sm:text-base">
                  {vertical.problemSubtitle}
                </p>
                <div className="mt-6">
                  <a
                    href="/demo"
                    onClick={(e) => {
                      e.preventDefault();
                      onStartDemo();
                    }}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    <span>Probar cómo ordena la caja en vivo</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:col-span-7">
                <Card className="p-6">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <BookOpenCheck className="h-4 w-4" />
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    Todo anotado sin frenar el mostrador
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    Cuando hay fila dictás ventas, pagos al repartidor o envases prestados en 3
                    segundos sin parar de atender ni buscar un birome.
                  </p>
                </Card>

                <Card className="p-6">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    <Lock className="h-4 w-4" />
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    Cuidá la caja aunque no estés presente
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    Cada cajero corrige errores propios solo durante su primera hora. Pasado ese
                    plazo, nadie puede borrar ni alterar importes anteriores.
                  </p>
                </Card>

                <Card className="p-6">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <FileSpreadsheet className="h-4 w-4" />
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    Cerrás el día, la semana o el mes en 1 clic
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    Separamos al instante cuánto efectivo tiene que haber en el cajón, lo que entró
                    por billeteras virtuales, gastos pagados y fiados pendientes.
                  </p>
                </Card>

                <Card className="p-6">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <Receipt className="h-4 w-4" />
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    Controlá proveedores y compras al mayorista
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    Tenés a mano qué boleta pagaste, qué saldo quedó pendiente y qué productos te
                    dejan más ganancia para reponer con criterio.
                  </p>
                </Card>
              </div>
            </div>
          </div>
        </section>

        {/* Comparison Section (Mobile Stacked Cards + Desktop Table = Zero horizontal scroll) */}
        <section id="comparativa" className="scroll-mt-16 border-b border-border bg-muted/25 py-11 sm:py-16">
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
                  topic: 'Anotar ventas, fiados, pagos a proveedores y envases hablando',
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
                      Anotar ventas, fiados, pagos a proveedores y envases hablando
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

        {/* FAQ */}
        <section id="preguntas" className="scroll-mt-16 py-11 sm:py-16">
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
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : index)}
                      className="flex w-full items-center justify-between gap-4 py-5 text-left"
                    >
                      <span className="text-base font-semibold text-foreground">{item.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm leading-relaxed text-muted-foreground">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final Conversion Banner */}
        <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 sm:pb-16 lg:px-8">
          <Card className="flex flex-col items-start justify-between gap-5 border-primary/25 bg-card px-5 py-7 sm:gap-6 sm:px-10 sm:py-10 md:flex-row md:items-center">
            <div>
              <h2 className="text-xl font-bold text-foreground sm:text-3xl">
                Probalo ahora con el mostrador de ejemplo en vivo
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Entrá al tablero real de un {vertical.tradeNoun} argentino, anotá ventas, fiados o
                pagos a proveedores y mirá cómo se ordena tu cierre en segundos.
              </p>
            </div>
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className={buttonClasses({
                variant: 'accent',
                size: 'lg',
                className: 'w-full sm:w-auto',
              })}
            >
              <span>Probar la Demo</span>
              <ArrowRight className="h-4 w-4" />
            </a>
          </Card>
        </section>
      </main>

      <footer className="border-t border-border bg-card py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <span className="text-base font-bold text-foreground">TuKiosco</span>
            <p className="mt-1 text-xs text-muted-foreground">
              © {new Date().getFullYear()} TuKiosco · Hecho para comercios de cercanía argentinos.
            </p>
          </div>
          <nav
            aria-label="Enlaces del pie de página"
            className="flex flex-wrap items-center gap-5 text-xs font-medium"
          >
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className="hover:text-foreground"
            >
              Probar Demo
            </a>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="hover:text-foreground"
            >
              Ingresar
            </button>
            <a
              href="/terminos"
              onClick={(e) => {
                e.preventDefault();
                onNavigateLegal('terms');
              }}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Términos y Condiciones
            </a>
            <a
              href="/privacidad"
              onClick={(e) => {
                e.preventDefault();
                onNavigateLegal('privacy');
              }}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Política de Privacidad
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
