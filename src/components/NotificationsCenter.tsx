import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  PackageMinus,
  ShoppingBag,
  Users,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import type { BrowserNotificationPermissionState } from '../lib/notificationAlerts';
import {
  countUnreadNotifications,
  filterNotifications,
  formatRelativeTimeEs,
} from '../lib/notifications';
import type { AppNotification, NotificationCategory, NotificationTargetTab } from '../types';
import { Button } from './ui/Button';
import { CompactFilterBar } from './ui/CompactFilterBar';
import { Badge, Card } from './ui/Surface';

function CategoryIcon({ category }: { category: NotificationCategory }) {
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

export interface NotificationAlertControlsProps {
  soundEnabled: boolean;
  onToggleSound: () => void;
  browserAlertsEnabled: boolean;
  browserPermission: BrowserNotificationPermissionState;
  onEnableOrToggleBrowserAlerts: () => void;
  onTestAlert: () => void;
}

interface NotificationBellPopoverProps extends NotificationAlertControlsProps {
  notifications: AppNotification[];
  nowMs?: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigateTab: (tab: NotificationTargetTab) => void;
}

export function NotificationBellPopover({
  notifications,
  nowMs,
  onMarkRead,
  onMarkAllRead,
  onNavigateTab,
  soundEnabled,
  onToggleSound,
  browserAlertsEnabled,
  browserPermission,
  onEnableOrToggleBrowserAlerts,
  onTestAlert,
}: NotificationBellPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = countUnreadNotifications(notifications);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const previewItems = notifications.slice(0, 6);
  const browserActive = browserPermission === 'granted' && browserAlertsEnabled;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notificaciones (${unreadCount} sin leer)`}
        aria-expanded={open}
        title="Notificaciones de caja"
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="font-mono-num absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.625rem] font-bold text-destructive-foreground shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centro rápido de notificaciones"
          className="fixed right-3 left-3 top-14 z-50 rounded-xl border border-border bg-popover text-popover-foreground shadow-xl sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">Notificaciones</span>
              {unreadCount > 0 && (
                <Badge variant="default" className="font-mono-num">
                  {unreadCount} {unreadCount === 1 ? 'nueva' : 'nuevas'}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido de alertas' : 'Activar sonido de alertas'}
                title={soundEnabled ? 'Sonido activado (tocar para silenciar)' : 'Sonido silenciado (tocar para activar)'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-xs transition-colors ${
                  soundEnabled
                    ? 'border-primary/35 bg-primary/10 text-primary'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Leídas</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-4 py-2 text-[0.6875rem]">
            {browserPermission === 'unsupported' ? (
              <span className="text-muted-foreground">
                Emergentes en pantalla y vibración/sonido activos.
              </span>
            ) : browserPermission === 'denied' ? (
              <span className="text-amber-600 dark:text-amber-400">
                Avisos del navegador bloqueados en este sitio (solo en pantalla + sonido).
              </span>
            ) : (
              <button
                type="button"
                onClick={onEnableOrToggleBrowserAlerts}
                className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                  browserActive ? 'text-primary' : 'text-foreground hover:text-primary'
                }`}
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>
                  {browserPermission === 'default'
                    ? 'Activar avisos del navegador'
                    : browserActive
                      ? 'Avisos del navegador activos'
                      : 'Avisos del navegador pausados'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onTestAlert}
              className="font-semibold text-primary underline-offset-2 hover:underline"
            >
              Probar alerta
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-border/70">
            {previewItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                Todavía no hay notificaciones nuevas en tu caja.
              </div>
            ) : (
              previewItems.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    if (!note.read) onMarkRead(note.id);
                    setOpen(false);
                    onNavigateTab(note.targetTab);
                  }}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60 ${
                    note.read ? 'opacity-80' : 'bg-primary/5'
                  }`}
                >
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                    <CategoryIcon category={note.category} />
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
                  </div>
                  {!note.read && (
                    <span
                      aria-label="Sin leer"
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary"
                    />
                  )}
                </button>
              ))
            )}
          </div>

          <div className="border-t border-border px-4 py-2.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigateTab('notifications');
              }}
              className="flex w-full items-center justify-center rounded-lg py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-accent"
            >
              Ver todas las notificaciones →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface NotificationsPageProps extends NotificationAlertControlsProps {
  notifications: AppNotification[];
  nowMs?: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigateTab: (tab: NotificationTargetTab) => void;
}

export function NotificationsPage({
  notifications,
  nowMs,
  onMarkRead,
  onMarkAllRead,
  onNavigateTab,
  soundEnabled,
  onToggleSound,
  browserAlertsEnabled,
  browserPermission,
  onEnableOrToggleBrowserAlerts,
  onTestAlert,
}: NotificationsPageProps) {
  const [filterTab, setFilterTab] = useState<'all' | 'unread' | 'read'>('all');
  const unreadCount = countUnreadNotifications(notifications);
  const visibleItems = filterNotifications(notifications, filterTab);
  const browserActive = browserPermission === 'granted' && browserAlertsEnabled;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-base font-semibold text-foreground sm:text-lg">
            Centro de notificaciones en tiempo real
          </h2>
          <p className="text-xs text-muted-foreground">
            Cada venta dictada, gasto de proveedor, fiado o alerta de stock aparece con aviso emergente y sonido.
          </p>
        </div>

        {unreadCount > 0 && (
          <Button variant="secondary" size="sm" onClick={onMarkAllRead}>
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Marcar todo leído</span>
          </Button>
        )}
      </div>

      {/* Sound & Emergent Browser/Mobile Alert Controls */}
      <Card className="p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-semibold text-foreground sm:text-sm">
              Alertas emergentes y sonido (celular y navegador)
            </p>
            <p className="text-xs text-muted-foreground">
              {browserPermission === 'denied'
                ? 'Tenés bloqueado el permiso del navegador en la barra de dirección; igual recibís tarjetas emergentes y sonido dentro del panel.'
                : browserPermission === 'unsupported'
                  ? 'Este navegador móvil o vista embebida usa tarjetas emergentes integradas + timbre suave.'
                  : browserActive
                    ? 'Activados en pantalla, con sonido suave y avisos del navegador cuando estás en otra pestaña.'
                    : 'Activá los avisos del navegador para recibir alertas incluso si cambiás de pestaña.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={soundEnabled ? 'secondary' : 'ghost'}
              size="sm"
              onClick={onToggleSound}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-primary" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{soundEnabled ? 'Sonido activo' : 'Sonido apagado'}</span>
            </Button>

            {browserPermission !== 'unsupported' && browserPermission !== 'denied' && (
              <Button
                type="button"
                variant={browserActive ? 'secondary' : 'primary'}
                size="sm"
                onClick={onEnableOrToggleBrowserAlerts}
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>
                  {browserPermission === 'default'
                    ? 'Activar avisos navegador'
                    : browserActive
                      ? 'Navegador activo'
                      : 'Reanudar navegador'}
                </span>
              </Button>
            )}

            <Button type="button" variant="secondary" size="sm" onClick={onTestAlert}>
              <Bell className="h-3.5 w-3.5" />
              <span>Probar alerta</span>
            </Button>
          </div>
        </div>
      </Card>

      <CompactFilterBar
        ariaLabel="Filtrar notificaciones por estado"
        value={filterTab}
        onChange={setFilterTab}
        options={[
          { id: 'all', label: 'Todas', count: notifications.length },
          { id: 'unread', label: 'Sin leer', count: unreadCount },
          { id: 'read', label: 'Leídas', count: notifications.length - unreadCount },
        ]}
      />

      <Card className="divide-y divide-border overflow-hidden">
        {visibleItems.length === 0 ? (
          <div className="py-14 text-center">
            <Bell className="mx-auto mb-2.5 h-7 w-7 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">
              {filterTab === 'unread'
                ? 'Estás al día: no tenés notificaciones sin leer.'
                : 'No hay notificaciones en esta vista.'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Probá cargar una venta o tocar “Probar alerta” arriba para verificar sonido y emergentes.
            </p>
          </div>
        ) : (
          visibleItems.map((note) => (
            <div
              key={note.id}
              className={`flex flex-wrap items-start justify-between gap-3 p-4 transition-colors sm:flex-nowrap ${
                note.read ? 'bg-card' : 'bg-primary/5'
              }`}
            >
              <div
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3"
                onClick={() => {
                  if (!note.read) onMarkRead(note.id);
                  if (note.targetTab !== 'notifications') {
                    onNavigateTab(note.targetTab);
                  }
                }}
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                  <CategoryIcon category={note.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{note.title}</p>
                    {!note.read && <Badge variant="default">Nueva</Badge>}
                    <span className="font-mono-num text-[0.6875rem] text-muted-foreground">
                      {formatRelativeTimeEs(note.createdAt, nowMs)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {note.body}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {note.amountLabel && (
                  <span
                    className={`font-mono-num text-xs font-semibold ${
                      note.category === 'supplier'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-foreground'
                    }`}
                  >
                    {note.amountLabel}
                  </span>
                )}
                {!note.read && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(note.id)}
                    aria-label="Marcar como leída"
                    title="Marcar como leída"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
