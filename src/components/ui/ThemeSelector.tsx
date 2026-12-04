import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { THEMES, type ThemeId } from '../../lib/themes';

interface ThemeSelectorProps {
  activeTheme: ThemeId;
  onSelectTheme: (next: ThemeId, origin?: { clientX: number; clientY: number }) => void;
  compact?: boolean;
}

export function ThemeSelector({
  activeTheme,
  onSelectTheme,
  compact = false,
}: ThemeSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastPressRef = useRef<number>(0);

  const current = THEMES.find((t) => t.value === activeTheme) || THEMES[0];

  useEffect(() => {
    function onDocClick(ev: globalThis.MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setOpen(false);
      const target = ev.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (!inInput && ev.key.toLowerCase() === 't') {
        const now = Date.now();
        if (now - lastPressRef.current < 450) {
          ev.preventDefault();
          setOpen((v) => !v);
          lastPressRef.current = 0;
        } else {
          lastPressRef.current = now;
        }
      }
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  function handlePick(theme: ThemeId, e: MouseEvent<HTMLButtonElement>) {
    onSelectTheme(theme, { clientX: e.clientX, clientY: e.clientY });
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id="theme-selector"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Tema visual: ${current.name}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <Palette className="h-3.5 w-3.5 text-muted-foreground" />
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/60"
          style={{ backgroundColor: current.swatch }}
          aria-hidden="true"
        />
        <span className={compact ? 'hidden sm:inline' : 'inline'}>{current.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Seleccionar tema visual"
          className="absolute right-0 z-50 mt-2 w-52 overflow-hidden rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl"
        >
          <p className="px-2.5 py-1.5 text-[0.6875rem] font-medium text-muted-foreground">
            Temas
          </p>
          <div className="max-h-72 space-y-0.5 overflow-y-auto">
            {THEMES.map((theme) => {
              const selected = theme.value === activeTheme;
              return (
                <button
                  key={theme.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={(e) => handlePick(theme.value, e)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-accent font-semibold text-accent-foreground'
                      : 'text-popover-foreground hover:bg-accent/60'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-border/70"
                      style={{ backgroundColor: theme.swatch }}
                      aria-hidden="true"
                    />
                    <span>{theme.name}</span>
                  </span>
                  {selected && <Check className="h-3.5 w-3.5 text-primary" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
