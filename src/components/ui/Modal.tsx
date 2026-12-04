import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  titleId: string;
  closeLabel?: string;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  maxWidthClass?: string;
  closeOnBackdropClick?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  titleId,
  closeLabel = 'Cerrar ventana',
  headerExtra,
  footer,
  size = 'sm',
  maxWidthClass,
  closeOnBackdropClick = true,
  children,
}: ModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const startedInsideRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const widthClass = maxWidthClass ?? MODAL_SIZE_CLASSES[size];

  function handleBackdropMouseDown(e: MouseEvent<HTMLDivElement>) {
    startedInsideRef.current = e.target !== e.currentTarget;
  }

  function handleBackdropClick(e: MouseEvent<HTMLDivElement>) {
    const startedInside = startedInsideRef.current;
    startedInsideRef.current = false;
    if (closeOnBackdropClick && !startedInside && e.target === e.currentTarget) {
      onClose();
    }
  }

  return (
    <div
      onMouseDown={handleBackdropMouseDown}
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: 'easeOut' }}
        className={`flex max-h-[90vh] w-full ${widthClass} flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2
                id={titleId}
                className="text-base font-semibold tracking-tight text-card-foreground sm:text-lg"
              >
                {title}
              </h2>
              {headerExtra}
            </div>
            {subtitle && (
              <p className="text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-accent-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/40 px-5 py-3.5 sm:px-6">
            {footer}
          </div>
        )}
      </motion.div>
    </div>
  );
}
