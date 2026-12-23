import { MAX_SSE_TIMER_DELAY_MS } from './sse-parser';

export const LEASE_STORAGE_PREFIX = 'abeta_tab_leader:';
const MAX_CHANNEL_SCOPE_LENGTH = 128;

export interface LeaderLeaseRecord {
  leaderId: string;
  expiresAt: number;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type BroadcastChannelCtor = new (name: string) => BroadcastChannel;

let tabIdSequence = 0;

export function generateTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tab_${crypto.randomUUID()}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `tab_${Date.now().toString(36)}_${hex}`;
  }
  tabIdSequence += 1;
  return `tab_${Date.now().toString(36)}_${tabIdSequence.toString(36)}`;
}

export function sanitizeChannelScope(scope: string | undefined): string | undefined {
  if (typeof scope !== 'string') return undefined;
  let cleaned = '';
  for (let i = 0; i < scope.length; i += 1) {
    const code = scope.charCodeAt(i);
    if (code >= 0x20 && (code < 0x7f || code > 0x9f)) {
      cleaned += scope.charAt(i);
    }
  }
  const trimmed = cleaned.trim();
  if (!trimmed) return undefined;
  return encodeURIComponent(trimmed.slice(0, MAX_CHANNEL_SCOPE_LENGTH));
}

export function applyScopedName(
  baseName: string,
  encodedScope: string | undefined,
  tag: 'scope' | 'leader',
): string {
  return encodedScope ? `${baseName}:${tag}:${encodedScope}` : baseName;
}

export function resolveElectionChannelName(
  baseChannel: string,
  explicitElectionChannel: string | undefined,
  encodedScope: string | undefined,
): string {
  if (explicitElectionChannel) {
    return applyScopedName(explicitElectionChannel, encodedScope, 'scope');
  }
  if (encodedScope) {
    return `${baseChannel}:leader:${encodedScope}`;
  }
  return `${baseChannel}:leader`;
}

export function safeInvokeCallback(fn: (() => void) | undefined): void {
  if (!fn) return;
  try {
    fn();
  } catch {
    // Isolate user callback exceptions so SSE stream & BroadcastChannel fan-out stay healthy.
  }
}

export function resolvePositiveDuration(
  value: number | undefined,
  fallback: number,
  min: number,
): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.min(MAX_SSE_TIMER_DELAY_MS, Math.max(min, Math.floor(value)));
  }
  return Math.min(MAX_SSE_TIMER_DELAY_MS, fallback);
}

export function resolveBroadcastChannelCtor(
  explicit: BroadcastChannelCtor | undefined,
): BroadcastChannelCtor | null {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return null;
  if (typeof globalThis.BroadcastChannel === 'function') {
    return globalThis.BroadcastChannel;
  }
  return null;
}

export function resolveStorage(explicit: StorageLike | undefined, tabId: string): StorageLike | null {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    const storage = window.localStorage;
    if (!storage) return null;
    const probeKey = `${LEASE_STORAGE_PREFIX}__probe__:${tabId}`;
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

export function readLeaseRecord(storage: StorageLike, storageKey: string): LeaderLeaseRecord | null {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LeaderLeaseRecord> | null;
    if (
      parsed &&
      typeof parsed.leaderId === 'string' &&
      parsed.leaderId.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt)
    ) {
      return { leaderId: parsed.leaderId, expiresAt: parsed.expiresAt };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLeaseRecord(
  storage: StorageLike,
  storageKey: string,
  record: LeaderLeaseRecord,
): boolean {
  try {
    storage.setItem(storageKey, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function clearOwnedLease(storage: StorageLike, storageKey: string, tabId: string): void {
  const current = readLeaseRecord(storage, storageKey);
  if (current?.leaderId !== tabId) return;
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage removal errors during unload/private mode
  }
}

export function postChannelSafe(channel: BroadcastChannel | null, message: unknown): void {
  if (!channel) return;
  try {
    channel.postMessage(message);
  } catch {
    // Ignore post errors on already-closed channels
  }
}

export function closeChannelSafe(channel: BroadcastChannel | null): void {
  if (!channel) return;
  channel.onmessage = null;
  try {
    channel.close();
  } catch {
    // Ignore close errors
  }
}
