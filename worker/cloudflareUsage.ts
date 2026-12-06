/// <reference types="@cloudflare/workers-types" />

import type { WorkerEnv } from './env';
import { getProviderCredential, setProviderCredential } from './usageStore';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
const TOKEN_URL = 'https://dash.cloudflare.com/oauth2/token';
// Public client used by `wrangler login`.
const DEFAULT_OAUTH_CLIENT_ID = '54d11594-84e4-41aa-b438-e81b8fa78ee7';
const CREDENTIAL_KEY = 'cloudflare_oauth';
const CACHE_MS = 60_000;

export interface CloudflareUsage {
  available: boolean;
  reason?: string;
  accountId: string;
  fetchedAt: string;
  dayStart: string;
  workers: {
    requests: number;
    cpuTimeMs: number;
    cpuP50Ms: number;
    cpuP95Ms: number;
    cpuP99Ms: number;
    cpuMaxMs: number;
    startupCpuMs: number;
    errors: number;
    subrequests: number;
  };
  d1: {
    rowsRead: number;
    rowsWritten: number;
    readQueries: number;
    writeQueries: number;
    databaseSizeBytes: number;
    databases: number;
  };
  durableObjects: {
    requests: number;
    errors: number;
    durationSeconds: number;
    cpuTimeMs: number;
    storageReadUnits: number;
    storageWriteUnits: number;
    subrequests: number;
    storedBytes: number;
  };
}

interface StoredOAuth {
  refreshToken: string;
  clientId: string;
  accessToken?: string;
  accessExpiresAt?: number;
}

let memoryToken: { token: string; expiresAt: number } | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let usageCache: { at: number; data: CloudflareUsage } | null = null;

function emptyUsage(accountId: string, reason: string): CloudflareUsage {
  const now = new Date();
  return {
    available: false,
    reason,
    accountId,
    fetchedAt: now.toISOString(),
    dayStart: new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    ).toISOString(),
    workers: {
      requests: 0,
      cpuTimeMs: 0,
      cpuP50Ms: 0,
      cpuP95Ms: 0,
      cpuP99Ms: 0,
      cpuMaxMs: 0,
      startupCpuMs: 0,
      errors: 0,
      subrequests: 0,
    },
    d1: {
      rowsRead: 0,
      rowsWritten: 0,
      readQueries: 0,
      writeQueries: 0,
      databaseSizeBytes: 0,
      databases: 0,
    },
    durableObjects: {
      requests: 0,
      errors: 0,
      durationSeconds: 0,
      cpuTimeMs: 0,
      storageReadUnits: 0,
      storageWriteUnits: 0,
      subrequests: 0,
      storedBytes: 0,
    },
  };
}

async function readStoredCredential(env: WorkerEnv): Promise<StoredOAuth | null> {
  try {
    const raw = await getProviderCredential(env.DB, CREDENTIAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredOAuth>;
      if (parsed.refreshToken) {
        return {
          refreshToken: parsed.refreshToken,
          clientId:
            parsed.clientId || env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim() || DEFAULT_OAUTH_CLIENT_ID,
          accessToken: parsed.accessToken,
          accessExpiresAt: parsed.accessExpiresAt,
        };
      }
    }
  } catch {
    // Fall through to the environment bootstrap.
  }

  const refreshToken = env.CLOUDFLARE_OAUTH_REFRESH_TOKEN?.trim();
  if (!refreshToken) return null;
  return {
    refreshToken,
    clientId: env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim() || DEFAULT_OAUTH_CLIENT_ID,
  };
}

async function refreshAccessToken(
  env: WorkerEnv,
  credential: StoredOAuth
): Promise<string | null> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: credential.clientId,
    refresh_token: credential.refreshToken,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) return null;

  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) return null;

  const expiresIn = Number(json.expires_in) || 3600;
  const accessExpiresAt = Date.now() + expiresIn * 1000;
  memoryToken = {
    token: json.access_token,
    expiresAt: accessExpiresAt - 60_000,
  };

  // The refresh token rotates on every use. Persist the new pair before
  // returning so the next cold start keeps working.
  await setProviderCredential(
    env.DB,
    CREDENTIAL_KEY,
    JSON.stringify({
      refreshToken: json.refresh_token || credential.refreshToken,
      clientId: credential.clientId,
      accessToken: json.access_token,
      accessExpiresAt,
    })
  );

  return json.access_token;
}

async function getAccessToken(env: WorkerEnv): Promise<string | null> {
  const apiToken = env.CLOUDFLARE_API_TOKEN?.trim();
  if (apiToken) return apiToken;

  if (memoryToken && memoryToken.expiresAt > Date.now()) {
    return memoryToken.token;
  }
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const credential = await readStoredCredential(env);
      if (!credential) return null;
      if (
        credential.accessToken &&
        credential.accessExpiresAt &&
        credential.accessExpiresAt > Date.now() + 60_000
      ) {
        memoryToken = {
          token: credential.accessToken,
          expiresAt: credential.accessExpiresAt,
        };
        return credential.accessToken;
      }
      return await refreshAccessToken(env, credential);
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

const USAGE_QUERY = `
query UsagePanel($accountTag: String!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      workersInvocationsAdaptive(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        sum { requests subrequests cpuTimeUs startupCpuTimeUs errors }
        quantiles { cpuTimeP50 cpuTimeP95 cpuTimeP99 }
        max { cpuTime }
      }
      d1AnalyticsAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        sum { rowsRead rowsWritten readQueries writeQueries }
      }
      d1StorageAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        max { databaseSizeBytes }
        dimensions { databaseId }
      }
      durableObjectsInvocationsAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        sum { requests errors }
      }
      durableObjectsPeriodicGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        sum {
          cpuTime
          duration
          storageReadUnits
          storageWriteUnits
          subrequests
        }
      }
      durableObjectsStorageGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        max { storedBytes }
      }
      workersSubrequestsAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $start, datetime_leq: $end }
      ) {
        sum { subrequests }
      }
    }
  }
}`;

function sum(values: number[]): number {
  return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

type WorkerCpuQuantile = 'cpuTimeP50' | 'cpuTimeP95' | 'cpuTimeP99';

function quantileMax(
  rows: Array<{ quantiles?: Partial<Record<WorkerCpuQuantile, number>> }>,
  key: WorkerCpuQuantile
): number {
  let max = 0;
  for (const row of rows) {
    const value = Number(row.quantiles?.[key]) || 0;
    if (value > max) max = value;
  }
  // Cloudflare reports CPU quantiles in microseconds.
  return max / 1000;
}

export async function fetchCloudflareUsage(env: WorkerEnv): Promise<CloudflareUsage> {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() || 'c9b3141135917789810f6064c39c2a15';

  if (usageCache && Date.now() - usageCache.at < CACHE_MS) {
    return usageCache.data;
  }

  const accessToken = await getAccessToken(env);
  if (!accessToken) {
    return emptyUsage(
      accountId,
      'Falta configurar CLOUDFLARE_API_TOKEN o CLOUDFLARE_OAUTH_REFRESH_TOKEN para leer el consumo real.'
    );
  }

  const now = new Date();
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();
  const end = now.toISOString();

  let json: {
    data?: {
      viewer?: {
        accounts?: Array<Record<string, unknown>>;
      };
    };
    errors?: Array<{ message?: string }> | null;
  };
  try {
    const res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: USAGE_QUERY,
        variables: { accountTag: accountId, start: dayStart, end },
      }),
    });
    json = (await res.json()) as typeof json;
    if (!res.ok) {
      return emptyUsage(accountId, `Cloudflare respondió HTTP ${res.status}.`);
    }
  } catch {
    return emptyUsage(accountId, 'No se pudo conectar con la API de Cloudflare.');
  }

  const account = json.data?.viewer?.accounts?.[0];
  if (!account) {
    const detail = json.errors?.[0]?.message?.slice(0, 180);
    return emptyUsage(
      accountId,
      detail ? `Cloudflare rechazó la consulta: ${detail}` : 'Cloudflare no devolvió datos.'
    );
  }

  const workersRows = (account.workersInvocationsAdaptive || []) as Array<{
    sum?: {
      requests?: number;
      subrequests?: number;
      cpuTimeUs?: number;
      startupCpuTimeUs?: number;
      errors?: number;
    };
    quantiles?: {
      cpuTimeP50?: number;
      cpuTimeP95?: number;
      cpuTimeP99?: number;
    };
    max?: { cpuTime?: number };
  }>;
  const d1Rows = (account.d1AnalyticsAdaptiveGroups || []) as Array<{
    sum?: {
      rowsRead?: number;
      rowsWritten?: number;
      readQueries?: number;
      writeQueries?: number;
    };
  }>;
  const d1StorageRows = (account.d1StorageAdaptiveGroups || []) as Array<{
    max?: { databaseSizeBytes?: number };
    dimensions?: { databaseId?: string };
  }>;
  const doRows = (account.durableObjectsInvocationsAdaptiveGroups || []) as Array<{
    sum?: { requests?: number; errors?: number };
  }>;
  const doPeriodicRows = (account.durableObjectsPeriodicGroups || []) as Array<{
    sum?: {
      cpuTime?: number;
      duration?: number;
      storageReadUnits?: number;
      storageWriteUnits?: number;
      subrequests?: number;
    };
  }>;
  const doStorageRows = (account.durableObjectsStorageGroups || []) as Array<{
    max?: { storedBytes?: number };
  }>;
  const subrequestRows = (account.workersSubrequestsAdaptiveGroups || []) as Array<{
    sum?: { subrequests?: number };
  }>;

  const usage: CloudflareUsage = {
    available: true,
    accountId,
    fetchedAt: end,
    dayStart,
    workers: {
      requests: sum(workersRows.map((row) => row.sum?.requests || 0)),
      cpuTimeMs:
        sum(workersRows.map((row) => row.sum?.cpuTimeUs || 0)) / 1000,
      cpuP50Ms: quantileMax(workersRows, 'cpuTimeP50'),
      cpuP95Ms: quantileMax(workersRows, 'cpuTimeP95'),
      cpuP99Ms: quantileMax(workersRows, 'cpuTimeP99'),
      cpuMaxMs:
        Math.max(
          0,
          ...workersRows.map((row) => Number(row.max?.cpuTime) || 0)
        ) / 1000,
      startupCpuMs:
        sum(workersRows.map((row) => row.sum?.startupCpuTimeUs || 0)) / 1000,
      errors: sum(workersRows.map((row) => row.sum?.errors || 0)),
      subrequests:
        sum(workersRows.map((row) => row.sum?.subrequests || 0)) ||
        sum(subrequestRows.map((row) => row.sum?.subrequests || 0)),
    },
    d1: {
      rowsRead: sum(d1Rows.map((row) => row.sum?.rowsRead || 0)),
      rowsWritten: sum(d1Rows.map((row) => row.sum?.rowsWritten || 0)),
      readQueries: sum(d1Rows.map((row) => row.sum?.readQueries || 0)),
      writeQueries: sum(d1Rows.map((row) => row.sum?.writeQueries || 0)),
      databaseSizeBytes: sum(
        d1StorageRows.map((row) => row.max?.databaseSizeBytes || 0)
      ),
      databases: d1StorageRows.length,
    },
    durableObjects: {
      requests: sum(doRows.map((row) => row.sum?.requests || 0)),
      errors: sum(doRows.map((row) => row.sum?.errors || 0)),
      durationSeconds: sum(doPeriodicRows.map((row) => row.sum?.duration || 0)),
      cpuTimeMs:
        sum(doPeriodicRows.map((row) => row.sum?.cpuTime || 0)) / 1000,
      storageReadUnits: sum(
        doPeriodicRows.map((row) => row.sum?.storageReadUnits || 0)
      ),
      storageWriteUnits: sum(
        doPeriodicRows.map((row) => row.sum?.storageWriteUnits || 0)
      ),
      subrequests: sum(doPeriodicRows.map((row) => row.sum?.subrequests || 0)),
      storedBytes: sum(doStorageRows.map((row) => row.max?.storedBytes || 0)),
    },
  };

  usageCache = { at: Date.now(), data: usage };
  return usage;
}
