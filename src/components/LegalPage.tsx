import type { MouseEvent } from 'react';
import { ArrowLeft, FileText, ShieldCheck, Store } from 'lucide-react';
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../lib/legalContent';
import { buttonClasses } from './ui/Button';
import { Card } from './ui/Surface';
import { ThemeToggle } from './ui/ThemeToggle';

interface LegalPageProps {
  tab: 'terms' | 'privacy';
  darkMode: boolean;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
  onNavigate: (to: string) => void;
  onStartDemo: () => void;
}

export function LegalPage({
  tab,
  darkMode,
  onToggleTheme,
  onNavigate,
  onStartDemo,
}: LegalPageProps) {
  const isTerms = tab === 'terms';
  const sections = isTerms ? TERMS_SECTIONS : PRIVACY_SECTIONS;

  return (
    <div className="landing-palette flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 text-foreground"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Store className="h-3.5 w-3.5" />
            </span>
            <span className="text-lg font-bold tracking-tight">TuKiosco</span>
          </a>

          <div className="flex items-center gap-2">
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Inicio</span>
            </a>
            <a
              href="/demo"
              onClick={(e) => {
                e.preventDefault();
                onStartDemo();
              }}
              className={buttonClasses({ variant: 'accent', size: 'sm' })}
            >
              Probar Demo
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Documentos legales" className="mb-8 flex flex-wrap gap-2">
          <a
            href="/terminos"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/terminos');
            }}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
              isTerms
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Términos y Condiciones</span>
          </a>
          <a
            href="/privacidad"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/privacidad');
            }}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
              !isTerms
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Política de Privacidad</span>
          </a>
        </nav>

        <Card className="p-6 sm:p-10">
          <p className="text-xs font-semibold tracking-wide text-primary">
            {isTerms
              ? 'Última actualización: diciembre de 2026 · República Argentina'
              : 'Conforme Ley N.º 25.326 de Protección de los Datos Personales (Argentina)'}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {isTerms
              ? 'Términos y Condiciones de Uso'
              : 'Política de Privacidad y Datos'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {isTerms
              ? 'Condiciones claras y sin letra chica sobre cómo funciona TuKiosco en tu comercio, tus permisos de equipo y la propiedad de tus planillas.'
              : 'Explicamos qué información guardamos para registrar las ventas de tu comercio y cómo protegemos la privacidad de cada kiosco.'}
          </p>

          <div className="mt-8 space-y-6 border-t border-border pt-6">
            {sections.map((section) => (
              <section key={section.title} className="space-y-2">
                <h2 className="text-base font-semibold text-foreground sm:text-lg">
                  {section.title}
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {section.body}
                </p>
              </section>
            ))}
          </div>
        </Card>
      </main>

      <footer className="border-t border-border bg-card py-8">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-4 px-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} TuKiosco · Argentina</span>
          <div className="flex items-center gap-5 font-medium">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="hover:text-foreground"
            >
              Volver al inicio
            </a>
            <a
              href="/terminos"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/terminos');
              }}
              className="hover:text-foreground"
            >
              Términos y Condiciones
            </a>
            <a
              href="/privacidad"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/privacidad');
              }}
              className="hover:text-foreground"
            >
              Política de Privacidad
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
