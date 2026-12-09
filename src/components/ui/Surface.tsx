import type {
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { UI_TOKENS } from './tokens';

export function Card({
  children,
  className = '',
  muted = false,
  gradient = false,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  muted?: boolean;
  gradient?: boolean;
} & HTMLAttributes<HTMLElement>) {
  const surfaceClass = muted
    ? UI_TOKENS.surfaceMuted
    : gradient
    ? UI_TOKENS.surfaceCardGradient
    : UI_TOKENS.surface;
  return (
    <section {...rest} className={`${surfaceClass} ${className}`}>
      {children}
    </section>
  );
}

export function Badge({
  children,
  variant = 'outline',
  className = '',
}: {
  children: ReactNode;
  variant?: 'default' | 'secondary' | 'outline' | 'destructive' | 'success' | 'warning';
  className?: string;
}) {
  const variantClasses: Record<string, string> = {
    default: 'border-transparent bg-primary text-primary-foreground',
    secondary: 'border-transparent bg-secondary text-secondary-foreground',
    outline: 'border-border bg-background/60 text-foreground',
    destructive: 'border-destructive/30 bg-destructive/10 text-destructive',
    success:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    warning:
      'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium ${variantClasses[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

export function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className={UI_TOKENS.label}>
      {children}
    </label>
  );
}

export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${UI_TOKENS.input} ${className}`} {...props} />;
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${UI_TOKENS.input} ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${UI_TOKENS.input} ${className}`} {...props} />;
}

export function AlertBanner({
  tone = 'info',
  children,
  role = 'status',
}: {
  tone?: 'success' | 'error' | 'info' | 'warning';
  children: ReactNode;
  role?: 'status' | 'alert';
}) {
  const toneClass =
    tone === 'success'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
      : tone === 'error'
      ? 'border-destructive/30 bg-destructive/10 text-destructive'
      : tone === 'warning'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
      : 'border-border bg-muted/60 text-foreground';

  return (
    <div role={role} className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${toneClass}`}>
      {children}
    </div>
  );
}
