import type {
  AppNotification,
  NotificationCategory,
  NotificationTargetTab,
  SaleItem,
  TenantProfile,
  UserRole,
} from '../types';

function formatArsSimple(amount: number): string {
  const rounded = Math.round(amount);
  return `$${rounded.toLocaleString('es-AR')}`;
}

export interface NotificationDraft {
  title: string;
  body: string;
  category: NotificationCategory;
  targetTab: NotificationTargetTab;
  amountLabel?: string;
}

export function formatSaleNotification(item: SaleItem): NotificationDraft {
  const actor = item.createdByName.replace(/\s*\(.*\)$/, '').trim() || 'Mostrador';
  const amount = formatArsSimple(item.totalPrice);

  if (item.entryType === 'envase_cliente') {
    const customer = item.customerName?.trim() || 'Cliente';
    return {
      title: 'Envase prestado a cliente',
      body: `${actor} anotó que ${customer} debe ${item.quantity}x ${item.productName}`,
      category: 'fiado',
      targetTab: 'sales',
      amountLabel: `${item.quantity} env.`,
    };
  }

  if (item.entryType === 'devolucion_envases') {
    const customer = item.customerName?.trim() || 'Cliente';
    return {
      title: 'Envases devueltos por cliente',
      body: `${customer} devolvió ${item.quantity}x ${item.productName}`,
      category: 'fiado',
      targetTab: 'sales',
      amountLabel: `${item.quantity} env.`,
    };
  }

  if (item.entryType === 'cobro_fiado') {
    const customer = item.customerName?.trim() || 'Cliente';
    return {
      title: 'Cobro de fiado',
      body: `${customer} abonó ${amount} de su fiado por ${item.paymentMethod}`,
      category: 'fiado',
      targetTab: 'sales',
      amountLabel: `+${amount}`,
    };
  }

  if (item.entryType === 'compra') {
    return {
      title: 'Recepción de mercadería',
      body: `${actor} anotó recepción: ${item.productName}${item.comprobante ? ` (${item.comprobante})` : ''}`,
      category: 'supplier',
      targetTab: 'sales',
      ...(item.totalPrice > 0 ? { amountLabel: `-${amount}` } : {}),
    };
  }

  if (item.entryType === 'expense') {
    return {
      title: 'Nuevo gasto / proveedor',
      body: `Se anotó proveedor / gasto: ${item.productName} (-${amount}) en ${item.paymentMethod}${item.paymentMethodInferred ? ' (asumido)' : ''}${item.comprobante ? ` · ${item.comprobante}` : ''}`,
      category: 'supplier',
      targetTab: 'sales',
      amountLabel: `-${amount}`,
    };
  }

  if (item.paymentMethod === 'Fiado') {
    const customer = item.customerName?.trim() || 'Cliente';
    return {
      title: 'Fiado anotado',
      body: `${actor} anotó fiado a ${customer}: ${item.quantity}x ${item.productName} (${amount})`,
      category: 'fiado',
      targetTab: 'sales',
      amountLabel: amount,
    };
  }

  return {
    title: 'Nueva venta registrada',
    body: `${actor} vendió ${item.quantity}x ${item.productName} (${amount}) · ${item.paymentMethod}${item.paymentMethodInferred ? ' (asumido)' : ''}`,
    category: 'sale',
    targetTab: 'sales',
    amountLabel: `+${amount}`,
  };
}

export function formatFiadoSettledNotification(
  item: SaleItem,
  paidMethod: string
): NotificationDraft {
  const amount = formatArsSimple(item.totalPrice);
  const customer = item.customerName?.trim() || 'Cliente';
  return {
    title: 'Fiado cobrado',
    body: `${customer} pagó su fiado de ${item.productName} (${amount}) por ${paidMethod}`,
    category: 'fiado',
    targetTab: 'sales',
    amountLabel: `+${amount}`,
  };
}

export function formatEnvaseReturnedNotification(item: SaleItem): NotificationDraft {
  const party = item.customerName?.trim() || 'Cliente';
  return {
    title: 'Envases devueltos por cliente',
    body: `${party} devolvió ${item.quantity}x ${item.productName}`,
    category: 'fiado',
    targetTab: 'sales',
  };
}

export function filterNotifications(
  list: AppNotification[],
  tab: 'all' | 'unread' | 'read'
): AppNotification[] {
  if (tab === 'unread') return list.filter((n) => !n.read);
  if (tab === 'read') return list.filter((n) => n.read);
  return list;
}

export function countUnreadNotifications(list: AppNotification[]): number {
  return list.reduce((acc, item) => (item.read ? acc : acc + 1), 0);
}

export function formatRelativeTimeEs(iso: string, nowMs: number = Date.now()): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.max(0, Math.round((nowMs - ts) / 60000));
  if (diffMin < 1) return 'Recién';
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;
  const diffDays = Math.round(diffHours / 24);
  return `Hace ${diffDays} d`;
}

export interface OwnerUserMutationPatch {
  fullName?: string;
  role?: UserRole;
  active?: boolean;
  whatsappPhone?: string;
  shiftStart?: string;
  shiftEnd?: string;
  deleteRequested?: boolean;
}

export type OwnerMutationValidation =
  | { ok: true }
  | { ok: false; code: 'FORBIDDEN' | 'SELF_GUARD' | 'LAST_OWNER'; message: string };

export function validateOwnerUserMutation(input: {
  actorId: string;
  actorRole: UserRole;
  targetProfile: TenantProfile;
  allProfiles: TenantProfile[];
  patch: OwnerUserMutationPatch;
}): OwnerMutationValidation {
  if (input.actorRole !== 'owner') {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Solo el dueño del kiosco puede administrar usuarios.',
    };
  }

  const isSelf = input.actorId === input.targetProfile.id;
  if (isSelf) {
    if (input.patch.deleteRequested) {
      return {
        ok: false,
        code: 'SELF_GUARD',
        message: 'No podés eliminar tu propio usuario mientras estás conectado.',
      };
    }
    if (input.patch.active === false) {
      return {
        ok: false,
        code: 'SELF_GUARD',
        message: 'No podés desactivar tu propio usuario mientras estás conectado.',
      };
    }
    if (input.patch.role && input.patch.role !== 'owner') {
      return {
        ok: false,
        code: 'SELF_GUARD',
        message: 'No podés quitarte el rol de dueño a vos mismo.',
      };
    }
  }

  const targetIsActiveOwner =
    input.targetProfile.role === 'owner' && input.targetProfile.active;

  if (targetIsActiveOwner) {
    const remainingActiveOwners = input.allProfiles.filter(
      (p) => p.id !== input.targetProfile.id && p.role === 'owner' && p.active
    );

    const wouldRemoveActiveOwner =
      Boolean(input.patch.deleteRequested) ||
      input.patch.active === false ||
      input.patch.role === 'operador';

    if (wouldRemoveActiveOwner && remainingActiveOwners.length === 0) {
      return {
        ok: false,
        code: 'LAST_OWNER',
        message: 'Debe quedar al menos un dueño activo en el kiosco.',
      };
    }
  }

  return { ok: true };
}
