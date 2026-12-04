import type { TenantInfo, TenantProfile } from '../types';

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * Normalizes Argentine and international phone numbers to compare
 * Meta webhook `from` digits (e.g. "5491155550192") against user-entered
 * strings (e.g. "+54 9 11 5555-0192", "011 5555-0192", "11 5555-0192").
 */
export function canonicalPhoneKey(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return '';

  // Strip Argentine country code + mobile prefix if present
  let local = digits;
  if (local.startsWith('549') && local.length >= 13) {
    local = local.slice(3);
  } else if (local.startsWith('54') && local.length >= 12) {
    local = local.slice(2);
  }
  if (local.startsWith('0') && local.length >= 11) {
    local = local.slice(1);
  }
  return local;
}

export function phonesMatch(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const digitsA = normalizePhoneDigits(a);
  const digitsB = normalizePhoneDigits(b);
  if (digitsA.length < 7 || digitsB.length < 7) return false;
  if (digitsA === digitsB) return true;

  const keyA = canonicalPhoneKey(a);
  const keyB = canonicalPhoneKey(b);
  return keyA.length >= 8 && keyA === keyB;
}

export interface ResolvedWhatsappSender<
  TTenant extends TenantInfo = TenantInfo,
  TProfile extends TenantProfile = TenantProfile,
> {
  tenant: TTenant;
  profile: TProfile;
  matchedBy: 'profile_phone' | 'tenant_phone' | 'webhook_token';
}

export function resolveWhatsappSender<
  TTenant extends TenantInfo = TenantInfo,
  TProfile extends TenantProfile = TenantProfile,
>(params: {
  fromPhone?: string;
  tokenTenant?: TTenant;
  tenants: TTenant[];
  profiles: TProfile[];
}): ResolvedWhatsappSender<TTenant, TProfile> | null {
  const { fromPhone, tokenTenant, tenants, profiles } = params;
  const cleanFrom = (fromPhone || '').trim();

  const pickOwnerForTenant = (tenantId: string): TProfile | undefined => {
    const tenantProfiles = profiles.filter((p) => p.tenantId === tenantId && p.active);
    return tenantProfiles.find((p) => p.role === 'owner') || tenantProfiles[0];
  };

  if (cleanFrom) {
    // 1. Prefer matching within explicit tokenTenant if provided
    if (tokenTenant) {
      const tokenProfile = profiles.find(
        (p) =>
          p.tenantId === tokenTenant.id &&
          p.active &&
          p.whatsappPhone &&
          phonesMatch(p.whatsappPhone, cleanFrom)
      );
      if (tokenProfile) {
        return {
          tenant: tokenTenant,
          profile: tokenProfile,
          matchedBy: 'profile_phone',
        };
      }
    }

    // 2. Match exact active profile WhatsApp across all tenants (owner or cashier)
    const matchedProfile = profiles.find(
      (p) => p.active && p.whatsappPhone && phonesMatch(p.whatsappPhone, cleanFrom)
    );
    if (matchedProfile) {
      const matchedTenant = tenants.find((t) => t.id === matchedProfile.tenantId);
      if (matchedTenant) {
        return {
          tenant: matchedTenant,
          profile: matchedProfile,
          matchedBy: 'profile_phone',
        };
      }
    }

    // 3. Fallback to tenant's primary whatsappPhone -> owner profile
    const matchedTenant = tenants.find((t) => phonesMatch(t.whatsappPhone, cleanFrom));
    if (matchedTenant) {
      const owner = pickOwnerForTenant(matchedTenant.id);
      if (owner) {
        return {
          tenant: matchedTenant,
          profile: owner,
          matchedBy: 'tenant_phone',
        };
      }
    }
  }

  // 4. Explicit tenant webhook token fallback (e.g. custom integration test)
  if (tokenTenant) {
    const owner = pickOwnerForTenant(tokenTenant.id);
    if (owner) {
      return {
        tenant: tokenTenant,
        profile: owner,
        matchedBy: 'webhook_token',
      };
    }
  }

  // Unknown sender & no token -> reject so strangers cannot pollute any caja
  return null;
}
