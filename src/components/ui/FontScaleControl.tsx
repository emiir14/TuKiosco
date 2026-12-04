import { Minus, Plus, RotateCcw, Type } from 'lucide-react';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_OPTIONS,
  type FontScaleId,
} from '../../lib/themes';
import { Button } from './Button';
import { Badge, Card } from './Surface';

interface FontScaleControlProps {
  value: FontScaleId;
  onChange: (next: FontScaleId) => void;
}

export function FontScaleControl({ value, onChange }: FontScaleControlProps) {
  const currentIdx = Math.max(
    0,
    FONT_SCALE_OPTIONS.findIndex((o) => o.id === value)
  );
  const currentOption = FONT_SCALE_OPTIONS[currentIdx] || FONT_SCALE_OPTIONS[2];
  const canShrink = currentIdx > 0;
  const canGrow = currentIdx < FONT_SCALE_OPTIONS.length - 1;

  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Type className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-foreground sm:text-lg">
                Tamaño de letra en toda la app
              </h2>
              <Badge variant="outline" className="font-mono-num">
                {currentOption.label} · {currentOption.pctLabel}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Subí o bajá el tamaño de todos los textos (tarjetas, tablas, menú y alertas). Se guarda en este dispositivo.
            </p>
          </div>
        </div>

        {value !== DEFAULT_FONT_SCALE && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onChange(DEFAULT_FONT_SCALE)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restablecer (100%)</span>
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canShrink}
          aria-label="Achicar letra"
          onClick={() => {
            if (canShrink) onChange(FONT_SCALE_OPTIONS[currentIdx - 1].id);
          }}
        >
          <Minus className="h-3.5 w-3.5" />
          <span>Achicar</span>
        </Button>

        <div
          role="group"
          aria-label="Seleccionar tamaño de fuente"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
        >
          {FONT_SCALE_OPTIONS.map((opt) => {
            const active = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-card text-foreground shadow-2xs ring-1 ring-primary/30'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}{' '}
                <span className="font-mono-num text-[0.6875rem] opacity-75">
                  {opt.pctLabel}
                </span>
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canGrow}
          aria-label="Agrandar letra"
          onClick={() => {
            if (canGrow) onChange(FONT_SCALE_OPTIONS[currentIdx + 1].id);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Agrandar</span>
        </Button>
      </div>

      <div className="rounded-xl border border-border bg-muted/25 px-3.5 py-2.5">
        <p className="text-[0.6875rem] font-medium text-muted-foreground">
          Vista previa en vivo:
        </p>
        <p className="mt-0.5 text-sm font-semibold text-foreground">
          2x Coca Cola 500ml · <span className="font-mono-num text-primary">$ 3.600</span> · Fiado a Marta
        </p>
      </div>
    </Card>
  );
}
