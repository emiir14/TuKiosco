export const SESSION_COOKIE_NAME = 'tukiosco_session';
export const SESSION_COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
export const AUTH_ACCOUNT_MAX_FAILURES = 5;
export const AUTH_IP_MAX_FAILURES = 15;
export const USAGE_IP_MAX_FAILURES = 5;
export const USAGE_GLOBAL_MAX_FAILURES = 10;

export interface RateLimitRule {
  key: string;
  maxFailures: number;
}

export interface StoredRateLimitRow {
  rate_key: string;
  failures: number;
  first_failure_at: string;
  locked_until: string | null;
}

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string
): string {
  if (!cookieHeader) return '';
  const targetPrefix = `${name}=`;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(targetPrefix)) continue;
    const rawValue = trimmed.slice(targetPrefix.length).trim();
    if (!rawValue) return '';
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return '';
}

export function buildSessionCookieHeader(token: string, isHttps: boolean): string {
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`;
  return isHttps
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
}

export function buildClearSessionCookieHeader(isHttps: boolean): string {
  const base = `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  return isHttps
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
}

export function getClientIp(
  cfConnectingIp?: string,
  xForwardedFor?: string
): string {
  const cf = cfConnectingIp?.trim();
  if (cf) return cf.slice(0, 80);
  const firstForwarded = xForwardedFor?.split(',')[0]?.trim();
  if (firstForwarded) return firstForwarded.slice(0, 80);
  return 'unknown';
}

export function buildAuthLoginRateRules(
  identifier: string,
  clientIp: string
): RateLimitRule[] {
  const normalizedId = identifier.trim().toLowerCase().slice(0, 160);
  const rules: RateLimitRule[] = [];
  if (normalizedId) {
    rules.push({
      key: `auth:acct:${normalizedId}`,
      maxFailures: AUTH_ACCOUNT_MAX_FAILURES,
    });
  }
  rules.push({
    key: `auth:ip:${clientIp}`,
    maxFailures: AUTH_IP_MAX_FAILURES,
  });
  return rules;
}

export function buildUsageLoginRateRules(clientIp: string): RateLimitRule[] {
  return [
    {
      key: `usage:ip:${clientIp}`,
      maxFailures: USAGE_IP_MAX_FAILURES,
    },
    {
      key: 'usage:global',
      maxFailures: USAGE_GLOBAL_MAX_FAILURES,
    },
  ];
}

export function checkRateLimitRow(
  row: StoredRateLimitRow | null | undefined,
  nowMs: number = Date.now()
): { blocked: boolean; retryAfterSeconds: number } {
  if (!row?.locked_until) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  const lockedUntilMs = Date.parse(row.locked_until);
  if (!Number.isFinite(lockedUntilMs) || lockedUntilMs <= nowMs) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  return {
    blocked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)),
  };
}

export function computeNextFailureState(
  row: StoredRateLimitRow | null | undefined,
  maxFailures: number,
  nowMs: number = Date.now(),
  windowMs: number = LOGIN_WINDOW_MS,
  lockoutMs: number = LOGIN_LOCKOUT_MS
): {
  failures: number;
  firstFailureAt: string;
  lockedUntil: string | null;
  isLocked: boolean;
  retryAfterSeconds: number;
} {
  const firstMs = row?.first_failure_at ? Date.parse(row.first_failure_at) : Number.NaN;
  const previousLockMs = row?.locked_until ? Date.parse(row.locked_until) : Number.NaN;
  const lockExpired = Number.isFinite(previousLockMs) && previousLockMs <= nowMs;
  const windowExpired = !Number.isFinite(firstMs) || nowMs - firstMs > windowMs;

  if (!row || windowExpired || lockExpired) {
    const failures = 1;
    const locked = failures >= maxFailures;
    const lockedUntil = locked ? new Date(nowMs + lockoutMs).toISOString() : null;
    return {
      failures,
      firstFailureAt: new Date(nowMs).toISOString(),
      lockedUntil,
      isLocked: locked,
      retryAfterSeconds: locked ? Math.max(1, Math.ceil(lockoutMs / 1000)) : 0,
    };
  }

  const failures = (Number(row.failures) || 0) + 1;
  const locked = failures >= maxFailures;
  const existingActiveLockMs =
    Number.isFinite(previousLockMs) && previousLockMs > nowMs ? previousLockMs : null;
  const nextLockMs = existingActiveLockMs ?? (locked ? nowMs + lockoutMs : null);
  const lockedUntil = nextLockMs ? new Date(nextLockMs).toISOString() : null;

  return {
    failures,
    firstFailureAt: row.first_failure_at,
    lockedUntil,
    isLocked: Boolean(lockedUntil),
    retryAfterSeconds: nextLockMs
      ? Math.max(1, Math.ceil((nextLockMs - nowMs) / 1000))
      : 0,
  };
}

export function formatLockoutMessage(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return minutes === 1
    ? 'Demasiados intentos fallidos. Esperá 1 minuto antes de volver a intentar.'
    : `Demasiados intentos fallidos. Esperá ${minutes} minutos antes de volver a intentar.`;
}
