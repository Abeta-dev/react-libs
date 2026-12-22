/**
 * Pure TypeScript, zero-React, TTL-bounded one-shot OAuth CSRF state store.
 *
 * Persists pending OAuth state nonces and optional caller-owned metadata in
 * `sessionStorage` (or an injected `Storage` adapter), automatically falling
 * back to bounded in-memory storage when Web Storage is unavailable or throws
 * (e.g., Safari Private mode, restricted WebViews, sandboxed iframes, or SSR).
 */

export interface OAuthStateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OAuthStateStoreOptions {
  /** Storage key used to persist pending state records (default: `"abeta:oauth-state"`). */
  storageKey?: string | undefined;
  /** Default time-to-live in milliseconds for saved records (default: `600_000`, 10 minutes). */
  defaultTtlMs?: number | undefined;
  /** Maximum number of concurrent pending state records retained (default: `20`). */
  maxEntries?: number | undefined;
  /**
   * Injectable Web Storage backend (defaults to `globalThis.sessionStorage` when available,
   * with automatic in-memory fallback when storage is absent or throws).
   * Pass `null` to force in-memory storage only.
   */
  storage?: OAuthStateStorage | null | undefined;
  /** Injectable clock returning epoch milliseconds (default: `Date.now`). */
  now?: (() => number) | undefined;
}

export type OAuthStateConsumeFailureReason = "missing" | "expired" | "malformed";

export type OAuthStateConsumeResult<TPayload = Record<string, unknown>> =
  | { valid: true; payload: TPayload | undefined }
  | { valid: false; reason: OAuthStateConsumeFailureReason };

export interface OAuthStateStore<TPayload = Record<string, unknown>> {
  /** Persists a one-shot OAuth state record with optional payload and TTL override. */
  save(state: string, payload?: TPayload, ttlMs?: number): void;
  /** Atomically validates and deletes a pending OAuth state record (single-use). */
  consume(state: string): OAuthStateConsumeResult<TPayload>;
  /** Removes all pending OAuth state records from storage and memory. */
  clear(): void;
}

interface StoredOAuthStateEntry {
  state: string;
  createdAt: number;
  expiresAt: number;
  payload?: unknown;
}

type EnvelopeReadResult =
  | { status: "empty" }
  | { status: "unavailable" }
  | { status: "malformed" }
  | { status: "ok"; entries: unknown[] };

const DEFAULT_STORAGE_KEY = "abeta:oauth-state";
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 20;
const ENVELOPE_VERSION = 1;
const MAX_FAILED_DELETE_STATES = 100;

function resolveDefaultSessionStorage(): OAuthStateStorage | null {
  try {
    const candidate = typeof globalThis !== "undefined" ? globalThis.sessionStorage : undefined;
    if (
      candidate &&
      typeof candidate.getItem === "function" &&
      typeof candidate.setItem === "function" &&
      typeof candidate.removeItem === "function"
    ) {
      return candidate;
    }
  } catch {
    // Restricted WebViews or sandboxed iframes can throw SecurityError on sessionStorage access.
  }
  return null;
}

function readSafeNow(clock: () => number): number {
  try {
    const value = clock();
    return Number.isFinite(value) ? value : Date.now();
  } catch {
    return Date.now();
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

function isStoredRecord(item: unknown): item is StoredOAuthStateEntry {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return false;
  }
  const rec = item as Record<string, unknown>;
  return (
    typeof rec.state === "string" &&
    rec.state.length > 0 &&
    typeof rec.expiresAt === "number" &&
    Number.isFinite(rec.expiresAt)
  );
}

function safeRemoveItem(storage: OAuthStateStorage, key: string): boolean {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function readStorageEnvelope(storage: OAuthStateStorage, key: string): EnvelopeReadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) {
    return { status: "empty" };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "malformed" };
    }
    const envelope = parsed as Record<string, unknown>;
    if (envelope.v !== ENVELOPE_VERSION || !Array.isArray(envelope.entries)) {
      return { status: "malformed" };
    }
    return { status: "ok", entries: envelope.entries };
  } catch {
    return { status: "malformed" };
  }
}

function writeEntriesToStorage(
  storage: OAuthStateStorage,
  key: string,
  entries: StoredOAuthStateEntry[]
): boolean {
  if (entries.length === 0) {
    return safeRemoveItem(storage, key);
  }
  try {
    storage.setItem(key, JSON.stringify({ v: ENVELOPE_VERSION, entries }));
    return true;
  } catch {
    return false;
  }
}

function pruneAndDedupeEntries(
  entries: readonly StoredOAuthStateEntry[],
  currentNow: number,
  excludeState: string | null
): StoredOAuthStateEntry[] {
  const result: StoredOAuthStateEntry[] = [];
  for (const entry of entries) {
    if (entry.expiresAt <= currentNow) {
      continue;
    }
    if (excludeState !== null && timingSafeStringEqual(entry.state, excludeState)) {
      continue;
    }
    result.push(entry);
  }
  return result;
}

function capEntries(entries: StoredOAuthStateEntry[], maxEntries: number): StoredOAuthStateEntry[] {
  if (entries.length <= maxEntries) {
    return entries;
  }
  return entries.slice(entries.length - maxEntries);
}

function evaluateMatchedRecord<TPayload>(
  record: Record<string, unknown>,
  currentNow: number
): OAuthStateConsumeResult<TPayload> {
  if (typeof record.expiresAt !== "number" || !Number.isFinite(record.expiresAt)) {
    return { valid: false, reason: "malformed" };
  }
  if (currentNow >= record.expiresAt) {
    return { valid: false, reason: "expired" };
  }
  return { valid: true, payload: record.payload as TPayload | undefined };
}

function trackFailedDelete(failedDeletes: Set<string>, state: string): void {
  failedDeletes.add(state);
  while (failedDeletes.size > MAX_FAILED_DELETE_STATES) {
    const oldest = failedDeletes.values().next().value;
    if (oldest === undefined) {
      break;
    }
    failedDeletes.delete(oldest);
  }
}

function partitionStorageEntries(
  rawEntries: readonly unknown[],
  state: string,
  currentNow: number
): { matched: Record<string, unknown> | null; remaining: StoredOAuthStateEntry[] } {
  let matched: Record<string, unknown> | null = null;
  const remaining: StoredOAuthStateEntry[] = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.state === "string" && timingSafeStringEqual(rec.state, state)) {
      matched = rec;
      continue;
    }
    if (isStoredRecord(rec) && rec.expiresAt > currentNow) {
      remaining.push(rec);
    }
  }
  return { matched, remaining };
}

interface InternalStoreState {
  storageKey: string;
  defaultTtlMs: number;
  maxEntries: number;
  resolveStorage: () => OAuthStateStorage | null;
  nowFn: () => number;
  memoryEntries: StoredOAuthStateEntry[];
  failedDeletes: Set<string>;
}

function consumeFromMemory<TPayload>(
  ctx: InternalStoreState,
  state: string,
  currentNow: number
): OAuthStateConsumeResult<TPayload> {
  let matched: StoredOAuthStateEntry | null = null;
  const remaining: StoredOAuthStateEntry[] = [];
  for (const entry of ctx.memoryEntries) {
    if (timingSafeStringEqual(entry.state, state)) {
      matched = entry;
      continue;
    }
    if (entry.expiresAt > currentNow) {
      remaining.push(entry);
    }
  }
  ctx.memoryEntries = remaining;
  if (!matched) {
    return { valid: false, reason: "missing" };
  }
  return evaluateMatchedRecord<TPayload>(matched as unknown as Record<string, unknown>, currentNow);
}

function consumeFromStorage<TPayload>(
  ctx: InternalStoreState,
  storage: OAuthStateStorage,
  state: string,
  currentNow: number
): OAuthStateConsumeResult<TPayload> | null {
  const env = readStorageEnvelope(storage, ctx.storageKey);
  if (env.status === "malformed") {
    safeRemoveItem(storage, ctx.storageKey);
    ctx.memoryEntries = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
    return { valid: false, reason: "malformed" };
  }
  if (env.status !== "ok") {
    return null;
  }

  const { matched, remaining } = partitionStorageEntries(env.entries, state, currentNow);
  if (!matched) {
    return null;
  }

  ctx.memoryEntries = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
  const persisted = writeEntriesToStorage(storage, ctx.storageKey, remaining);
  if (!persisted) {
    const removed = safeRemoveItem(storage, ctx.storageKey);
    if (!removed) {
      trackFailedDelete(ctx.failedDeletes, state);
    }
    ctx.memoryEntries = capEntries([...ctx.memoryEntries, ...remaining], ctx.maxEntries);
  }
  return evaluateMatchedRecord<TPayload>(matched, currentNow);
}

function persistNewEntry<TPayload>(
  ctx: InternalStoreState,
  state: string,
  payload: TPayload | undefined,
  ttlMs: number | undefined
): void {
  if (typeof state !== "string" || state.trim().length === 0) {
    throw new RangeError("OAuth state must be a non-empty string.");
  }
  const currentNow = readSafeNow(ctx.nowFn);
  const resolvedTtl = ttlMs !== undefined && Number.isFinite(ttlMs) ? ttlMs : ctx.defaultTtlMs;
  const nextRecord: StoredOAuthStateEntry = {
    state,
    createdAt: currentNow,
    expiresAt: currentNow + resolvedTtl,
    ...(payload !== undefined ? { payload } : {}),
  };

  ctx.failedDeletes.delete(state);
  const activeMemory = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
  const storage = ctx.resolveStorage();

  if (storage !== null) {
    const env = readStorageEnvelope(storage, ctx.storageKey);
    if (env.status !== "unavailable") {
      const storedValid = env.status === "ok" ? env.entries.filter(isStoredRecord) : [];
      const base = pruneAndDedupeEntries([...storedValid, ...activeMemory], currentNow, state);
      const nextEntries = capEntries([...base, nextRecord], ctx.maxEntries);
      if (writeEntriesToStorage(storage, ctx.storageKey, nextEntries)) {
        ctx.memoryEntries = [];
        return;
      }
    }
  }

  ctx.memoryEntries = capEntries([...activeMemory, nextRecord], ctx.maxEntries);
}

/**
 * Creates a one-shot, TTL-bounded OAuth CSRF state store backed by `sessionStorage`
 * (or an injected `Storage`) with automatic in-memory fallback when storage throws.
 */
export function createOAuthStateStore<TPayload = Record<string, unknown>>(
  options?: OAuthStateStoreOptions
): OAuthStateStore<TPayload> {
  const storageKey =
    options?.storageKey && options.storageKey.trim().length > 0
      ? options.storageKey.trim()
      : DEFAULT_STORAGE_KEY;
  const defaultTtlMs =
    options?.defaultTtlMs !== undefined && Number.isFinite(options.defaultTtlMs) && options.defaultTtlMs > 0
      ? options.defaultTtlMs
      : DEFAULT_TTL_MS;
  const maxEntries =
    options?.maxEntries !== undefined && Number.isFinite(options.maxEntries) && options.maxEntries >= 1
      ? Math.floor(options.maxEntries)
      : DEFAULT_MAX_ENTRIES;

  const ctx: InternalStoreState = {
    storageKey,
    defaultTtlMs,
    maxEntries,
    resolveStorage: () => (options?.storage !== undefined ? options.storage : resolveDefaultSessionStorage()),
    nowFn: options?.now ?? Date.now,
    memoryEntries: [],
    failedDeletes: new Set<string>(),
  };

  const consume = (state: string): OAuthStateConsumeResult<TPayload> => {
    if (typeof state !== "string" || state.length === 0 || ctx.failedDeletes.has(state)) {
      return { valid: false, reason: "missing" };
    }
    const currentNow = readSafeNow(ctx.nowFn);
    const storage = ctx.resolveStorage();
    if (storage !== null) {
      const storageResult = consumeFromStorage<TPayload>(ctx, storage, state, currentNow);
      if (storageResult !== null) {
        return storageResult;
      }
    }
    return consumeFromMemory<TPayload>(ctx, state, currentNow);
  };

  const clear = (): void => {
    ctx.memoryEntries = [];
    ctx.failedDeletes.clear();
    const storage = ctx.resolveStorage();
    if (storage !== null) {
      safeRemoveItem(storage, ctx.storageKey);
    }
  };

  return {
    save: (state, payload, ttlMs) => persistNewEntry(ctx, state, payload, ttlMs),
    consume,
    clear,
  };
}
