import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  PackageMinus,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatRelativeTimeEs } from '../lib/notifications';
import type {
  AppNotification,
  NotificationCategory,
  NotificationTargetTab,
} from '../types';

function ToastCategoryIcon({ category }: { category: NotificationCategory }) {
  switch (category) {
    case 'supplier':
      return <PackageMinus className="h-4 w-4 text-amber-500" />;
    case 'fiado':
      return <Wallet className="h-4 w-4 text-amber-500" />;
    case 'team':
      return <Users className="h-4 w-4 text-primary" />;
    case 'alert':
      return <AlertTriangle className="h-4 w-4 text-destructive" />;
    default:
      return <ShoppingBag className="h-4 w-4 text-primary" />;
  }
}

interface NotificationToastsProps {
  toasts: AppNotification[];
  nowMs: number;
  onDismiss: (id: string) => void;
  onOpenNotification: (note: AppNotification, targetTab: NotificationTargetTab) => void;
}

export function NotificationToasts({
  toasts,
  nowMs,
  onDismiss,
  onOpenNotification,
}: NotificationToastsProps) {
  const prefersReducedMotion = useReducedMotion();
  if (toasts.length === 0) return null;

  const visibleDesktop = toasts.slice(0, 3);
  const mobileLead = visibleDesktop[0];

  return (
    <div
      aria-live="polite"
      aria-label="Alertas emergentes de caja"
      className="pointer-events-none fixed inset-x-3 top-15 z-50 flex flex-col gap-2 sm:inset-x-auto sm:top-16 sm:right-5 sm:bottom-auto sm:w-96"
    >
      {/* Mobile: 1 compact emergent banner at a time */}
      {mobileLead && (
        <div className="sm:hidden">
          <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-border bg-popover/95 p-3 text-popover-foreground shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => onOpenNotification(mobileLead, mobileLead.targetTab)}
              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <ToastCategoryIcon category={mobileLead.category} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {mobileLead.title}
                  </p>
                  {mobileLead.amountLabel && (
                    <span className="font-mono-num shrink-0 text-[0.6875rem] font-semibold text-primary">
                      {mobileLead.amountLabel}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-1 text-[0.75rem] text-muted-foreground">
                  {mobileLead.body}
                </p>
                {toasts.length > 1 && (
                  <p className="mt-0.5 text-[0.6875rem] font-medium text-primary">
                    +{toasts.length - 1} alerta{toasts.length - 1 === 1 ? '' : 's'} más
                  </p>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onDismiss(mobileLead.id)}
              aria-label="Cerrar alerta emergente"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Desktop / Browser: stacked emergent popups at bottom-right */}
      <div className="hidden flex-col gap-2 sm:flex">
        <AnimatePresence initial={false}>
          {visibleDesktop.map((note) => (
            <motion.div
              key={note.id}
              layout={!prefersReducedMotion}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover/95 p-3.5 text-popover-foreground shadow-xl backdrop-blur-md"
            >
              <button
                type="button"
                onClick={() => onOpenNotification(note, note.targetTab)}
                className="flex min-w-0 flex-1 items-start gap-3 text-left"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                  <ToastCategoryIcon category={note.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {note.title}
                    </p>
                    <span className="font-mono-num shrink-0 text-[0.625rem] text-muted-foreground">
                      {formatRelativeTimeEs(note.createdAt, nowMs)}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {note.body}
                  </p>
                  {note.amountLabel && (
                    <p className="font-mono-num mt-1 text-[0.6875rem] font-semibold text-primary">
                      {note.amountLabel}
                    </p>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onDismiss(note.id)}
                aria-label="Cerrar alerta emergente"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
