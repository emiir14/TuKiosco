export const UI_TOKENS = {
  canvas: 'bg-background text-foreground',
  surface: 'rounded-xl border border-border bg-card text-card-foreground shadow-xs',
  surfaceCardGradient:
    'rounded-xl border border-border bg-gradient-to-t from-primary/5 via-card to-card text-card-foreground shadow-xs',
  surfaceMuted: 'rounded-xl border border-border bg-muted/50 text-foreground',
  divider: 'border-border',
  textPrimary: 'text-foreground',
  textSecondary: 'text-muted-foreground',
  textMuted: 'text-muted-foreground/80',
  input:
    'w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground shadow-2xs outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/20',
  label: 'mb-1.5 block text-xs font-medium text-foreground/85',
} as const;
