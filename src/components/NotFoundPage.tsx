import type { MouseEvent } from 'react';
import { ArrowLeft, Compass } from 'lucide-react';
import { buttonClasses } from './ui/Button';
import { ThemeToggle } from './ui/ThemeToggle';

interface NotFoundPageProps {
  path: string;
  darkMode: boolean;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
  onNavigate: (to: string) => void;
  onStartDemo: () => void;
}

export function NotFoundPage({
  path,
  darkMode,
  onToggleTheme,
  onNavigate,
  onStartDemo,
}: NotFoundPageProps) {
  return (
    <div className="landing-palette flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-background/95 px-4 py-3.5 backdrop-blur-xs sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="text-xl font-bold tracking-tight text-foreground"
          >
            TuKiosco
          </a>
          <div className="flex items-center gap-2">
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-card text-foreground shadow-2xs">
          <Compass className="h-5 w-5" />
        </div>
        <p className="font-mono-num text-xs font-semibold tracking-wider text-primary">
          Error 404
        </p>
        <h1 className="mt-2 text-balance text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Esta página no existe en TuKiosco
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          La dirección <span className="font-mono-num font-medium">{path}</span> no fue encontrada o
          cambió de lugar. Volvé al inicio o entrá directo a probar el tablero de ventas.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className={buttonClasses({ variant: 'primary', size: 'md' })}
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Volver al inicio</span>
          </a>
          <a
            href="/demo"
            onClick={(e) => {
              e.preventDefault();
              onStartDemo();
            }}
            className={buttonClasses({ variant: 'secondary', size: 'md' })}
          >
            <span>Probar la Demo</span>
          </a>
        </div>
      </main>
    </div>
  );
}
