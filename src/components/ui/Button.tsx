import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-foreground shadow-xs hover:opacity-90 focus-visible:outline-ring',
  accent:
    'bg-primary text-primary-foreground shadow-xs hover:opacity-90 focus-visible:outline-ring',
  secondary:
    'border border-border bg-card text-foreground shadow-2xs hover:bg-accent hover:text-accent-foreground focus-visible:outline-ring',
  ghost:
    'text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-ring',
  danger:
    'bg-destructive text-destructive-foreground shadow-xs hover:opacity-90 focus-visible:outline-destructive',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg',
  md: 'h-9 px-4 py-2 text-sm rounded-lg',
  lg: 'h-10 px-5 py-2.5 text-sm sm:text-base rounded-lg',
};

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}) {
  return [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 font-medium transition-all duration-150 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...rest}
    >
      {children}
    </button>
  );
}
