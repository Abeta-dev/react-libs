/**
 * Lightweight, non-secret UX session-presence hint (`@abeta.dev/auth/core`).
 *
 * Pure TypeScript, zero React, zero DOM assumptions at module load, and SSR-safe.
 * Persists only a boolean presence flag (`"1"`) — never tokens, JWTs, credentials,
 * or user identifiers — so SPAs can skip unauthenticated flash or unnecessary
 * bootstrap refresh requests when no session is likely active.
 */

import { resolveBrowserStorage, type BrowserStorageLike } from "./storage-utils";

export type SessionHintStorage = BrowserStorageLike;

export interface SessionHintOptions {
  /** Storage key used for the non-secret boolean hint (default: `"abeta:session-hint"`). */
  storageKey?: string | undefined;
  /**
   * Injectable Web Storage backend (defaults to `globalThis.localStorage` when available,
   * with graceful in-memory fallback when storage is unavailable or throws).
   * Pass `null` to disable Web Storage persistence and keep state strictly in memory.
   */
  storage?: SessionHintStorage | null | undefined;
  /**
   * Subscribe to cross-tab `window` `"storage"` events while at least one subscriber is active
   * (default: `true` when using browser `localStorage`, `false` for custom/null storage unless enabled).
   */
  syncAcrossTabs?: boolean | undefined;
}

export type SessionHintChangeSource = "local" | "storage";

export interface SessionHintChangeMeta {
  /** Origin of the hint transition: `"local"` for same-tab writes, `"storage"` for cross-tab storage events. */
  readonly source: SessionHintChangeSource;
}

export interface SessionHintSubscribeOptions {
  /**
   * When `true`, only cross-tab `"storage"` events invoke `listener`; same-tab
   * `markSignedIn()` / `clear()` calls update state without firing `listener`.
   * Prevents same-tab double-logout re-entrancy when bridging sign-out handlers.
   */
  crossTabOnly?: boolean | undefined;
}

export type SessionHintListener = (
  isLikelySignedIn: boolean,
  meta: SessionHintChangeMeta
) => void;

export interface SessionHint {
  /** Returns `true` when this browser likely has an active authenticated session. */
  isLikelySignedIn(): boolean;
  /** Marks the non-secret session hint as signed in and notifies subscribers on change. */
  markSignedIn(): void;
  /** Clears the non-secret session hint and notifies subscribers on change. */
  clear(): void;
  /**
   * Subscribes to hint transitions (local writes and optional cross-tab `storage` events).
   * Passes `{ source: "local" | "storage" }` as the second callback argument, and supports
   * `{ crossTabOnly: true }` to ignore same-tab writes. Compatible with React
   * `useSyncExternalStore`. Returns an idempotent unsubscribe callback.
   */
  subscribe(listener: SessionHintListener, options?: SessionHintSubscribeOptions): () => void;
}

const DEFAULT_SESSION_HINT_KEY = "abeta:session-hint";
const SESSION_HINT_MARKER = "1";

function readFromStorage(
  storage: SessionHintStorage | null,
  storageKey: string
): { ok: true; value: boolean } | { ok: false } {
  if (!storage) {
    return { ok: false };
  }
  try {
    return { ok: true, value: storage.getItem(storageKey) === SESSION_HINT_MARKER };
  } catch {
    return { ok: false };
  }
}

function writeToStorage(
  storage: SessionHintStorage | null,
  storageKey: string,
  signedIn: boolean
): boolean {
  if (!storage) {
    return false;
  }
  try {
    if (signedIn) {
      storage.setItem(storageKey, SESSION_HINT_MARKER);
    } else {
      storage.removeItem(storageKey);
    }
    return true;
  } catch {
    return false;
  }
}

interface SessionHintSubscription {
  readonly listener: SessionHintListener;
  readonly crossTabOnly: boolean;
}

function notifySubscribers(
  subscriptions: Set<SessionHintSubscription>,
  value: boolean,
  source: SessionHintChangeSource
): void {
  const meta: SessionHintChangeMeta = { source };
  for (const sub of [...subscriptions]) {
    if (sub.crossTabOnly && source === "local") {
      continue;
    }
    try {
      sub.listener(value, meta);
    } catch {
      // Isolate individual subscriber exceptions so auth transitions always propagate cleanly.
    }
  }
}

function attachStorageSyncListener(
  storageKey: string,
  resolveStorage: () => SessionHintStorage | null,
  onExternalChange: (nextValue: boolean) => void
): (() => void) | null {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return null;
  }
  const handler = (event: StorageEvent) => {
    if (event.key !== null && event.key !== storageKey) {
      return;
    }
    const currentStorage = resolveStorage();
    if (event.storageArea != null && currentStorage !== null && event.storageArea !== currentStorage) {
      return;
    }
    const nextValue = event.key === null ? false : event.newValue === SESSION_HINT_MARKER;
    onExternalChange(nextValue);
  };
  try {
    window.addEventListener("storage", handler);
  } catch {
    return null;
  }
  return () => {
    try {
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("storage", handler);
      }
    } catch {
      // Ignore teardown errors on restricted hosts.
    }
  };
}

interface SessionHintState {
  readonly storageKey: string;
  readonly resolveStorage: () => SessionHintStorage | null;
  readonly shouldSyncAcrossTabs: boolean;
  readonly subscriptions: Set<SessionHintSubscription>;
  memoryValue: boolean;
  lastNotifiedValue: boolean;
  useMemoryFallback: boolean;
  detachStorageSync: (() => void) | null;
}

function readSessionHintState(state: SessionHintState): boolean {
  if (state.useMemoryFallback) {
    return state.memoryValue;
  }
  const read = readFromStorage(state.resolveStorage(), state.storageKey);
  if (!read.ok) {
    return state.memoryValue;
  }
  state.memoryValue = read.value;
  return read.value;
}

function applySessionHintUpdate(state: SessionHintState, nextValue: boolean): void {
  const prevValue = readSessionHintState(state);
  state.memoryValue = nextValue;
  state.lastNotifiedValue = nextValue;
  const storage = state.resolveStorage();
  if (storage !== null) {
    state.useMemoryFallback = !writeToStorage(storage, state.storageKey, nextValue);
  }
  if (prevValue !== nextValue) {
    notifySubscribers(state.subscriptions, nextValue, "local");
  }
}

function handleExternalSessionHintChange(state: SessionHintState, nextValue: boolean): void {
  state.memoryValue = nextValue;
  state.useMemoryFallback = false;
  if (nextValue === state.lastNotifiedValue) {
    return;
  }
  state.lastNotifiedValue = nextValue;
  notifySubscribers(state.subscriptions, nextValue, "storage");
}

function subscribeSessionHint(
  state: SessionHintState,
  listener: SessionHintListener,
  subscribeOptions?: SessionHintSubscribeOptions
): () => void {
  const entry: SessionHintSubscription = {
    listener,
    crossTabOnly: subscribeOptions?.crossTabOnly === true,
  };
  state.subscriptions.add(entry);
  if (state.shouldSyncAcrossTabs && state.detachStorageSync === null) {
    // Sync baseline from storage before listening so cross-tab writes prior to subscribe()
    // do not leave lastNotifiedValue stale.
    state.lastNotifiedValue = readSessionHintState(state);
    state.detachStorageSync = attachStorageSyncListener(
      state.storageKey,
      state.resolveStorage,
      (nextValue) => handleExternalSessionHintChange(state, nextValue)
    );
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    state.subscriptions.delete(entry);
    if (state.subscriptions.size === 0 && state.detachStorageSync !== null) {
      state.detachStorageSync();
      state.detachStorageSync = null;
    }
  };
}

/**
 * Creates a non-secret UX session hint backed by `localStorage` (or an injected `Storage`)
 * with graceful SSR / storage-error fallback and optional cross-tab `"storage"` sync.
 */
export function createSessionHint(options?: SessionHintOptions): SessionHint {
  const storageKey =
    options?.storageKey && options.storageKey.trim().length > 0
      ? options.storageKey.trim()
      : DEFAULT_SESSION_HINT_KEY;

  const resolveStorage = (): SessionHintStorage | null =>
    options?.storage !== undefined ? options.storage : resolveBrowserStorage("localStorage");

  const shouldSyncAcrossTabs =
    options?.syncAcrossTabs ??
    (options?.storage === undefined ||
      (options.storage !== null && options.storage === resolveBrowserStorage("localStorage")));

  const initialRead = readFromStorage(resolveStorage(), storageKey);
  const initialValue = initialRead.ok ? initialRead.value : false;
  const state: SessionHintState = {
    storageKey,
    resolveStorage,
    shouldSyncAcrossTabs,
    subscriptions: new Set<SessionHintSubscription>(),
    memoryValue: initialValue,
    lastNotifiedValue: initialValue,
    useMemoryFallback: false,
    detachStorageSync: null,
  };

  return {
    isLikelySignedIn: () => readSessionHintState(state),
    markSignedIn: () => applySessionHintUpdate(state, true),
    clear: () => applySessionHintUpdate(state, false),
    subscribe: (listener, subscribeOptions) =>
      subscribeSessionHint(state, listener, subscribeOptions),
  };
}
