import type { TenantInfo, UserRole } from '../types';

export const OPERATOR_EDIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export interface EditPermissionResult {
  allowed: boolean;
  remainingMinutes: number;
  reason: string;
}

export function canEditSaleItem(
  role: UserRole,
  createdAtIso: string,
  nowMs: number = Date.now()
): EditPermissionResult {
  if (role === 'owner') {
    return {
      allowed: true,
      remainingMinutes: Infinity,
      reason: 'Dueño con permiso total',
    };
  }

  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) {
    return {
      allowed: false,
      remainingMinutes: 0,
      reason: 'Fecha inválida',
    };
  }

  const elapsedMs = Math.max(0, nowMs - createdMs);
  if (elapsedMs <= OPERATOR_EDIT_WINDOW_MS) {
    const remainingMinutes = Math.max(
      1,
      Math.ceil((OPERATOR_EDIT_WINDOW_MS - elapsedMs) / 60000)
    );
    return {
      allowed: true,
      remainingMinutes,
      reason: `Editable (${remainingMinutes} min restantes)`,
    };
  }

  return {
    allowed: false,
    remainingMinutes: 0,
    reason: 'Bloqueado: pasaron más de 60 min desde su creación',
  };
}

export function canDeleteSaleItem(role: UserRole): boolean {
  return role === 'owner';
}

export function isTenantSubscriptionPaused(
  tenant?: Pick<TenantInfo, 'subscriptionStatus'> | null
): boolean {
  return tenant?.subscriptionStatus === 'paused';
}

export function canMutateTenantData(
  tenant?: Pick<TenantInfo, 'subscriptionStatus'> | null
): boolean {
  return !isTenantSubscriptionPaused(tenant);
}
