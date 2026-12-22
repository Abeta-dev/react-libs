/**
 * Pure TypeScript, zero-React, TTL-bounded one-shot OAuth CSRF state store.
 *
 * Persists pending OAuth state nonces and optional caller-owned metadata in
 * `sessionStorage` (or an injected `Storage` adapter), automatically falling
 * back to bounded in-memory storage when Web Storage is unavailable or throws
 * (e.g., Safari Private mode, restricted WebViews, sandboxed iframes, or SSR).
 */

import { generateOAuthState } from "./pkce";
import {
  readSafeClock,
  resolveBrowserStorage,
  type BrowserStorageLike,
} from "./storage-utils";

export type OAuthStateStorage = BrowserStorageLike;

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
  /** Generates a CSPRNG nonce via `crypto.getRandomValues` (`generateOAuthState`), persists it, and returns the state token. */
  issue(payload?: TPayload, ttlMs?: number, byteLength?: number): string;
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
  | { status: "ok"; entries: unknown[]; raw: string };

const DEFAULT_STORAGE_KEY = "abeta:oauth-state";
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 20;
const ENVELOPE_VERSION = 1;
const MAX_FAILED_DELETE_STATES = 100;
const MAX_PARSED_ENTRIES_FLOOR = 200;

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

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.getOwnPropertyDescriptor(obj, key)?.value;
}

function isStoredRecord(item: unknown): item is StoredOAuthStateEntry {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return false;
  }
  const rec = item as Record<string, unknown>;
  const stateVal = ownProp(rec, "state");
  const expiresAtVal = ownProp(rec, "expiresAt");
  return (
    typeof stateVal === "string" &&
    stateVal.length > 0 &&
    typeof expiresAtVal === "number" &&
    Number.isFinite(expiresAtVal)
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

function safeGetItem(storage: OAuthStateStorage, key: string): { ok: true; raw: string | null } | { ok: false } {
  try {
    return { ok: true, raw: storage.getItem(key) };
  } catch {
    return { ok: false };
  }
}

function readStorageEnvelope(
  storage: OAuthStateStorage,
  key: string,
  maxScanEntries: number
): EnvelopeReadResult {
  const got = safeGetItem(storage, key);
  if (!got.ok) {
    return { status: "unavailable" };
  }
  if (got.raw === null) {
    return { status: "empty" };
  }
  try {
    const parsed: unknown = JSON.parse(got.raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "malformed" };
    }
    const envelope = parsed as Record<string, unknown>;
    const version = ownProp(envelope, "v");
    const entries = ownProp(envelope, "entries");
    if (version !== ENVELOPE_VERSION || !Array.isArray(entries)) {
      return { status: "malformed" };
    }
    const bounded = entries.length > maxScanEntries ? entries.slice(entries.length - maxScanEntries) : entries;
    return { status: "ok", entries: bounded, raw: got.raw };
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
  const expiresAt = ownProp(record, "expiresAt");
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
    return { valid: false, reason: "malformed" };
  }
  if (currentNow >= expiresAt) {
    return { valid: false, reason: "expired" };
  }
  return { valid: true, payload: ownProp(record, "payload") as TPayload | undefined };
}

function recordFailedDelete(ctx: InternalStoreState, state: string): void {
  if (ctx.failedDeletes.size >= MAX_FAILED_DELETE_STATES && !ctx.failedDeletes.has(state)) {
    ctx.storageDeleteBroken = true;
    return;
  }
  ctx.failedDeletes.add(state);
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
    const recState = ownProp(rec, "state");
    if (typeof recState === "string" && timingSafeStringEqual(recState, state)) {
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
  maxScanEntries: number;
  resolveStorage: () => OAuthStateStorage | null;
  nowFn: () => number;
  memoryEntries: StoredOAuthStateEntry[];
  failedDeletes: Set<string>;
  clearedStorageRaw: string | null;
  storageDeleteBroken: boolean;
}

function purgeStateFromStorageBestEffort(
  ctx: InternalStoreState,
  storage: OAuthStateStorage,
  state: string,
  currentNow: number
): void {
  const env = readStorageEnvelope(storage, ctx.storageKey, ctx.maxScanEntries);
  if (env.status !== "ok") {
    return;
  }
  const { matched, remaining } = partitionStorageEntries(env.entries, state, currentNow);
  if (!matched) {
    return;
  }
  const capped = capEntries(remaining, ctx.maxEntries);
  if (!writeEntriesToStorage(storage, ctx.storageKey, capped) && !safeRemoveItem(storage, ctx.storageKey)) {
    recordFailedDelete(ctx, state);
  }
}

function consumeFromMemoryIfPresent<TPayload>(
  ctx: InternalStoreState,
  storage: OAuthStateStorage | null,
  state: string,
  currentNow: number
): OAuthStateConsumeResult<TPayload> | null {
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
    return null;
  }
  if (storage !== null) {
    purgeStateFromStorageBestEffort(ctx, storage, state, currentNow);
  }
  return evaluateMatchedRecord<TPayload>(matched as unknown as Record<string, unknown>, currentNow);
}

function consumeFromStorage<TPayload>(
  ctx: InternalStoreState,
  storage: OAuthStateStorage,
  state: string,
  currentNow: number
): OAuthStateConsumeResult<TPayload> | null {
  if (ctx.storageDeleteBroken) {
    return null;
  }
  const env = readStorageEnvelope(storage, ctx.storageKey, ctx.maxScanEntries);
  if (env.status === "malformed") {
    safeRemoveItem(storage, ctx.storageKey);
    ctx.memoryEntries = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
    return { valid: false, reason: "malformed" };
  }
  if (env.status !== "ok") {
    return null;
  }
  if (ctx.clearedStorageRaw !== null && env.raw === ctx.clearedStorageRaw) {
    return null;
  }

  const { matched, remaining } = partitionStorageEntries(env.entries, state, currentNow);
  if (!matched) {
    return null;
  }

  const cappedRemaining = capEntries(remaining, ctx.maxEntries);
  ctx.memoryEntries = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
  const persisted = writeEntriesToStorage(storage, ctx.storageKey, cappedRemaining);
  if (!persisted) {
    const removed = safeRemoveItem(storage, ctx.storageKey);
    if (!removed) {
      recordFailedDelete(ctx, state);
    }
    ctx.memoryEntries = capEntries([...ctx.memoryEntries, ...cappedRemaining], ctx.maxEntries);
  }
  return evaluateMatchedRecord<TPayload>(matched, currentNow);
}

function tryPersistToStorage(
  ctx: InternalStoreState,
  storage: OAuthStateStorage,
  activeMemory: StoredOAuthStateEntry[],
  nextRecord: StoredOAuthStateEntry,
  currentNow: number
): boolean {
  const env = readStorageEnvelope(storage, ctx.storageKey, ctx.maxScanEntries);
  if (env.status === "unavailable") {
    return false;
  }
  const ignoreStaleCleared =
    env.status === "ok" && ctx.clearedStorageRaw !== null && env.raw === ctx.clearedStorageRaw;
  const storedValid =
    env.status === "ok" && !ignoreStaleCleared ? env.entries.filter(isStoredRecord) : [];
  const base = pruneAndDedupeEntries([...storedValid, ...activeMemory], currentNow, nextRecord.state);
  const nextEntries = capEntries([...base, nextRecord], ctx.maxEntries);
  if (!writeEntriesToStorage(storage, ctx.storageKey, nextEntries)) {
    return false;
  }
  ctx.memoryEntries = [];
  ctx.clearedStorageRaw = null;
  ctx.storageDeleteBroken = false;
  return true;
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
  const currentNow = readSafeClock(ctx.nowFn);
  const resolvedTtl =
    ttlMs !== undefined && Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : ctx.defaultTtlMs;
  const rawExpiresAt = currentNow + resolvedTtl;
  const nextRecord: StoredOAuthStateEntry = {
    state,
    createdAt: currentNow,
    expiresAt: Number.isFinite(rawExpiresAt) ? rawExpiresAt : Number.MAX_SAFE_INTEGER,
    ...(payload !== undefined ? { payload } : {}),
  };

  ctx.failedDeletes.delete(state);
  const activeMemory = pruneAndDedupeEntries(ctx.memoryEntries, currentNow, state);
  const storage = ctx.resolveStorage();
  if (storage !== null && tryPersistToStorage(ctx, storage, activeMemory, nextRecord, currentNow)) {
    return;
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
    maxScanEntries: Math.max(maxEntries * 4, MAX_PARSED_ENTRIES_FLOOR),
    resolveStorage: () =>
      options?.storage !== undefined ? options.storage : resolveBrowserStorage("sessionStorage"),
    nowFn: options?.now ?? Date.now,
    memoryEntries: [],
    failedDeletes: new Set<string>(),
    clearedStorageRaw: null,
    storageDeleteBroken: false,
  };

  const consume = (state: string): OAuthStateConsumeResult<TPayload> => {
    if (typeof state !== "string" || state.length === 0 || ctx.failedDeletes.has(state)) {
      return { valid: false, reason: "missing" };
    }
    const currentNow = readSafeClock(ctx.nowFn);
    const storage = ctx.resolveStorage();
    // Memory entries take precedence over storage so a newer save() that fell back to memory
    // on QuotaExceededError never yields an older overwritten record still in storage.
    const memoryResult = consumeFromMemoryIfPresent<TPayload>(ctx, storage, state, currentNow);
    if (memoryResult !== null) {
      return memoryResult;
    }
    if (storage !== null) {
      const storageResult = consumeFromStorage<TPayload>(ctx, storage, state, currentNow);
      if (storageResult !== null) {
        return storageResult;
      }
    }
    return { valid: false, reason: "missing" };
  };

  const clear = (): void => {
    ctx.memoryEntries = [];
    const storage = ctx.resolveStorage();
    if (storage === null) {
      ctx.failedDeletes.clear();
      ctx.clearedStorageRaw = null;
      ctx.storageDeleteBroken = false;
      return;
    }
    if (safeRemoveItem(storage, ctx.storageKey)) {
      ctx.failedDeletes.clear();
      ctx.clearedStorageRaw = null;
      ctx.storageDeleteBroken = false;
      return;
    }
    // Fail-closed: storage refused removal, so snapshot current raw payload and keep
    // failedDeletes intact so previously stored/consumed tokens cannot be replayed.
    const stuck = safeGetItem(storage, ctx.storageKey);
    if (stuck.ok && stuck.raw !== null) {
      ctx.clearedStorageRaw = stuck.raw;
    } else {
      ctx.storageDeleteBroken = true;
    }
  };

  return {
    issue: (payload, ttlMs, byteLength = 32) => {
      const state = generateOAuthState(byteLength);
      persistNewEntry(ctx, state, payload, ttlMs);
      return state;
    },
    save: (state, payload, ttlMs) => persistNewEntry(ctx, state, payload, ttlMs),
    consume,
    clear,
  };
}
