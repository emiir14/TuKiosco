import type { ReactNode } from 'react';
import { Calendar } from 'lucide-react';

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export interface CompactFilterOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

interface CompactFilterBarProps<T extends string = string> {
  options: ReadonlyArray<CompactFilterOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /** Optional short label hidden on tiny mobile screens to save height */
  label?: string;
  showCalendarIcon?: boolean;
  /** Optional compact status badge / button on the right (stays inline on desktop, compact on mobile) */
  rightSlot?: ReactNode;
  /** Optional custom date range fields rendered only when custom option is selected */
  customDateRange?: {
    open: boolean;
    from: string;
    to: string;
    onFromChange: (value: string) => void;
    onToChange: (value: string) => void;
    fromAriaLabel?: string;
    toAriaLabel?: string;
  };
  className?: string;
}

export function CompactFilterBar<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  label,
  showCalendarIcon = false,
  rightSlot,
  customDateRange,
  className,
}: CompactFilterBarProps<T>) {
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-card px-2.5 py-2 shadow-2xs sm:px-3.5 sm:py-2.5',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {(showCalendarIcon || label) && (
            <span className="hidden shrink-0 items-center gap-1.5 text-xs font-semibold text-foreground sm:inline-flex">
              {showCalendarIcon && <Calendar className="h-3.5 w-3.5 text-primary" />}
              {label && <span>{label}</span>}
            </span>
          )}

          <div
            role="group"
            aria-label={ariaLabel}
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-lg border border-border bg-muted/55 p-0.5 sm:flex-initial"
          >
            {options.map((opt) => {
              const active = value === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange(opt.id)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[0.6875rem] font-medium transition-colors sm:px-2.5 sm:text-xs',
                    active
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span>{opt.label}</span>
                  {typeof opt.count === 'number' && (
                    <span
                      className={cn(
                        'font-mono-num rounded px-1 text-[0.625rem]',
                        active
                          ? 'bg-primary/12 text-primary'
                          : 'bg-background/70 text-muted-foreground'
                      )}
                    >
                      {opt.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>

      {customDateRange?.open && (
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border/80 pt-2 text-[0.6875rem] sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:text-xs">
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span className="shrink-0">Desde</span>
            <input
              type="date"
              aria-label={customDateRange.fromAriaLabel || 'Fecha desde'}
              value={customDateRange.from}
              onChange={(e) => customDateRange.onFromChange(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 font-mono-num text-[0.6875rem] text-foreground sm:text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span className="shrink-0">Hasta</span>
            <input
              type="date"
              aria-label={customDateRange.toAriaLabel || 'Fecha hasta'}
              value={customDateRange.to}
              onChange={(e) => customDateRange.onToChange(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 font-mono-num text-[0.6875rem] text-foreground sm:text-xs"
            />
          </label>
        </div>
      )}
    </div>
  );
}
