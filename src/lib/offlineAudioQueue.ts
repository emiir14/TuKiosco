import type { StructuredVoiceOperation } from '../types';

export type QueueJobStatus =
  | 'pending'
  | 'transcribing'
  | 'ready_review'
  | 'error_retry'
  | 'error_auth'
  | 'error_quota'
  | 'error_too_large'
  | 'error_missing_key';

export interface QueuedAudioJob {
  id: string;
  tenantId: string;
  profileId: string;
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
  audioHash: string;
  status: QueueJobStatus;
  attempts: number;
  maxChunkBytes: number;
  lastError?: string;
  rateLimitResetAt?: string;
  transcript?: string;
  operations?: StructuredVoiceOperation[];
  createdAt: string;
}

const DB_NAME = 'tukiosco_voice_queue';
const STORE_NAME = 'jobs';
const DB_VERSION = 1;

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('tenantId', 'tenantId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening IndexedDB'));
  });
}

export async function listQueuedAudioJobs(tenantId: string): Promise<QueuedAudioJob[]> {
  try {
    const db = await openQueueDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('tenantId');
      const req = idx.getAll(tenantId);
      req.onsuccess = () => {
        const rows = (req.result || []) as QueuedAudioJob[];
        rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function upsertQueuedAudioJob(job: QueuedAudioJob): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(job);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    // Graceful no-op in unsupported environments
  }
}

export async function removeQueuedAudioJob(jobId: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(jobId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    // Graceful no-op
  }
}

export async function computeShortHashHex(input: ArrayBuffer | string): Promise<string> {
  const bytes =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : new Uint8Array(input);

  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 24);
  }

  // Deterministic lightweight fallback hash
  let h1 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0');
}

export function buildOperationIdempotencyKey(
  kioscoId: string,
  audioHash: string,
  opSignature: string
): string {
  const raw = `${kioscoId}|${audioHash}|${opSignature}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `idem_${kioscoId.slice(0, 8)}_${audioHash.slice(0, 12)}_${(h >>> 0).toString(16)}`;
}

/**
 * 60-second client-side duplicate operation detector.
 */
export function isRecentClientDuplicate(
  recentSignatures: Map<string, number>,
  signature: string,
  nowMs: number = Date.now(),
  windowMs: number = 60_000
): boolean {
  for (const [k, ts] of recentSignatures.entries()) {
    if (nowMs - ts > windowMs) recentSignatures.delete(k);
  }
  const prevTs = recentSignatures.get(signature);
  if (typeof prevTs === 'number' && nowMs - prevTs <= windowMs) {
    return true;
  }
  return false;
}

export function buildOpSignature(op: Pick<
  StructuredVoiceOperation,
  'tipo' | 'productName' | 'quantity' | 'totalAmount' | 'clienteClave' | 'paymentMethod'
>): string {
  return [
    op.tipo,
    op.productName.trim().toLowerCase(),
    op.quantity,
    Math.round(op.totalAmount * 100),
    op.clienteClave || '',
    op.paymentMethod,
  ].join('|');
}
