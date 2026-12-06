/// <reference types="@cloudflare/workers-types" />

import { hashPassword, verifyPassword } from './crypto';
import type { WorkerEnv } from './env';

interface PasswordHasherPayload {
  op: 'hash' | 'verify';
  password: string;
  stored?: string;
}

/**
 * Durable Object used only for PBKDF2 hashing.
 *
 * Workers Free enforces a 10 ms CPU budget per HTTP request, while a single
 * 100k-iteration PBKDF2 derivation takes roughly 50-100 ms. Durable Objects on
 * the Free plan have a 30 s CPU budget per request, so the expensive KDF runs
 * here and the HTTP Worker stays within its limit.
 */
export class PasswordHasher {
  async fetch(request: Request): Promise<Response> {
    let payload: PasswordHasherPayload;
    try {
      payload = (await request.json()) as PasswordHasherPayload;
    } catch {
      return Response.json({ error: 'invalid json' }, { status: 400 });
    }

    if (!payload || typeof payload.password !== 'string') {
      return Response.json({ error: 'password required' }, { status: 400 });
    }

    if (payload.op === 'hash') {
      return Response.json({ hash: await hashPassword(payload.password) });
    }

    if (payload.op === 'verify') {
      const ok =
        typeof payload.stored === 'string' && payload.stored.length > 0
          ? await verifyPassword(payload.password, payload.stored)
          : false;
      return Response.json({ ok });
    }

    return Response.json({ error: 'invalid op' }, { status: 400 });
  }
}

function getPasswordHasherStub(env: WorkerEnv): DurableObjectStub | null {
  if (!env.PASSWORD_HASHER) return null;
  const id = env.PASSWORD_HASHER.idFromName('global');
  return env.PASSWORD_HASHER.get(id);
}

export async function hashPasswordWithEnv(
  env: WorkerEnv,
  password: string
): Promise<string> {
  const stub = getPasswordHasherStub(env);
  if (!stub) return hashPassword(password);

  const response = await stub.fetch('https://password-hasher/hash', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'hash', password }),
  });
  if (!response.ok) throw new Error('PASSWORD_HASH_FAILED');

  const data = (await response.json()) as { hash?: string };
  if (!data.hash) throw new Error('PASSWORD_HASH_FAILED');
  return data.hash;
}

export async function verifyPasswordWithEnv(
  env: WorkerEnv,
  password: string,
  stored: string
): Promise<boolean> {
  const stub = getPasswordHasherStub(env);
  if (!stub) return verifyPassword(password, stored);

  const response = await stub.fetch('https://password-hasher/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'verify', password, stored }),
  });
  if (!response.ok) return false;

  const data = (await response.json()) as { ok?: boolean };
  return data.ok === true;
}
