import type { UserRole } from '../src/types';

export interface TokenPayload {
  profileId: string;
  tenantId: string;
  role: UserRole;
  exp: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Ephemeral fallback secret per Worker isolate if SESSION_SECRET is unset (dev only).
let ephemeralDevSecret: string | null = null;

function getEffectiveSecret(configuredSecret?: string): string {
  const trimmed = configuredSecret?.trim();
  if (trimmed) return trimmed;
  if (!ephemeralDevSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    ephemeralDevSecret = bytesToHex(bytes);
  }
  return ephemeralDevSecret;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') +
      '==='.slice((input.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean.trim());
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

// Cloudflare Workers Web Crypto allows up to 100,000 PBKDF2 iterations natively in C++.
const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number.parseInt(parts[1], 10);
  const salt = hexToBytes(parts[2]);
  const expectedHash = hexToBytes(parts[3]);
  if (!salt || !expectedHash || !Number.isFinite(iterations) || iterations < 1000) {
    return false;
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expectedHash.length * 8
  );
  return constantTimeEqual(new Uint8Array(derivedBits), expectedHash);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSessionToken(
  payload: Omit<TokenPayload, 'exp'>,
  configuredSecret?: string
): Promise<string> {
  const full: TokenPayload = {
    ...payload,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = bytesToBase64Url(textEncoder.encode(JSON.stringify(full)));
  const key = await importHmacKey(getEffectiveSecret(configuredSecret));
  const sigBuffer = await crypto.subtle.sign('HMAC', key, textEncoder.encode(encoded));
  const sig = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(
  token: string,
  configuredSecret?: string
): Promise<TokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const sigBytes = base64UrlToBytes(sig);
  if (!sigBytes) return null;

  const key = await importHmacKey(getEffectiveSecret(configuredSecret));
  const expectedSigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    textEncoder.encode(encoded)
  );
  if (!constantTimeEqual(sigBytes, new Uint8Array(expectedSigBuffer))) {
    return null;
  }

  const payloadBytes = base64UrlToBytes(encoded);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as TokenPayload;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (!parsed.profileId || !parsed.tenantId || !parsed.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyWhatsappSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): Promise<boolean> {
  const secret = appSecret?.trim();
  if (!secret) return true; // Optional in local dev; enforced whenever WHATSAPP_APP_SECRET is set
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

  const providedHex = signatureHeader.slice(7).trim();
  const providedBytes = hexToBytes(providedHex);
  if (!providedBytes) return false;

  const key = await importHmacKey(secret);
  const expected = await crypto.subtle.sign('HMAC', key, textEncoder.encode(rawBody));
  return constantTimeEqual(providedBytes, new Uint8Array(expected));
}
