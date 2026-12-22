/**
 * @file scoped-header-store.ts — Validated active tenant/workspace/org HTTP header store.
 *
 * Pure RSC/Node-safe module managing an active scoped identifier in memory with
 * optional `Storage` persistence, cross-tab `storage` event synchronization, strict
 * non-bypassable CRLF/control-character header-injection protection, and ready-to-merge
 * HTTP header emission (`getHeaders()`).
 */

import type { VersionCacheStorageLike } from "./version-cache-evictor";

export interface ScopedHeaderStorageEventLike {
  readonly key: string | null;
  readonly newValue?: string | null | undefined;
  readonly storageArea?: unknown;
}

export interface ScopedHeaderEventTargetLike {
  addEventListener(type: "storage", listener: (event: ScopedHeaderStorageEventLike) => void): void;
  removeEventListener(type: "storage", listener: (event: ScopedHeaderStorageEventLike) => void): void;
}

export type ScopedHeaderListener = (
  value: string | null,
  previous: string | null
) => void;

export interface ScopedHeaderStoreOptions {
  /** HTTP header name emitted by `getHeaders()` (default: `"X-Workspace-Id"`). */
  headerName?: string | undefined;
  /** Optional initial value used when no valid value exists in `storage`. */
  initialValue?: string | null | undefined;
  /** Optional persistence adapter (e.g. `localStorage`); omitted means pure in-memory store. */
  storage?: VersionCacheStorageLike | null | undefined;
  /** Key used inside `storage` (default: `"abeta:scoped-header:<lowercase-header>"`). */
  storageKey?: string | undefined;
  /** Subscribe to cross-tab `storage` events (defaults to `true` when `storage` is provided, else `false`). */
  syncAcrossTabs?: boolean | undefined;
  /** Injectable event target for cross-tab `storage` events (defaults to `globalThis.window`). */
  eventTarget?: ScopedHeaderEventTargetLike | null | undefined;
  /** Optional format validator (always layered on top of the non-bypassable CR/LF/control-char guard). */
  validateId?: RegExp | ((id: string) => boolean) | undefined;
  /** Maximum accepted identifier length (default: `128`). */
  maxLength?: number | undefined;
}

export interface ScopedHeaderStore {
  /** Returns the active validated identifier, or `null` when unset. */
  get: () => string | null;
  /** Sets a validated identifier, or clears when passed `null`/`undefined`. Returns `false` if rejected. */
  set: (id: string | null | undefined) => boolean;
  /** Clears the active identifier from memory and configured `storage`. */
  clear: () => void;
  /** Returns `{ [headerName]: id }` when set, or `{}` when unset. */
  getHeaders: () => Record<string, string>;
  /** Validates whether a value is accepted as a safe scoped identifier. */
  isValid: (value: unknown) => value is string;
  /** Subscribes to active identifier changes (compatible with `useSyncExternalStore`). */
  subscribe: (listener: ScopedHeaderListener) => () => void;
  /** Detaches any cross-tab `storage` listener and clears subscribers cleanly. */
  dispose: () => void;
}

const DEFAULT_HEADER_NAME = "X-Workspace-Id";
const DEFAULT_MAX_LENGTH = 128;
const HTTP_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const DEFAULT_ID_RE = /^[A-Za-z0-9._:-]+$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function assertValidHeaderName(raw: string | undefined): string {
  const name = (raw ?? DEFAULT_HEADER_NAME).trim();
  if (
    name.length === 0 ||
    name.length > DEFAULT_MAX_LENGTH ||
    !HTTP_TOKEN_RE.test(name) ||
    FORBIDDEN_KEYS.has(name.toLowerCase())
  ) {
    throw new TypeError(`Invalid scoped HTTP header name: "${String(raw)}"`);
  }
  return name;
}

function buildIdValidator(
  custom: RegExp | ((id: string) => boolean) | undefined,
  maxLength: number
): (value: unknown) => value is string {
  return (value: unknown): value is string => {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      return false;
    }
    // Non-bypassable HTTP header-injection guard: reject CR, LF, NUL, and all ASCII control chars.
    if (hasControlChar(value)) {
      return false;
    }
    if (custom instanceof RegExp) {
      custom.lastIndex = 0;
      const matched = custom.test(value);
      custom.lastIndex = 0;
      return matched;
    }
    if (typeof custom === "function") {
      try {
        return Boolean(custom(value));
      } catch {
        return false;
      }
    }
    return DEFAULT_ID_RE.test(value);
  };
}

function readStorageSafe(storage: VersionCacheStorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageSafe(
  storage: VersionCacheStorageLike | null,
  key: string,
  value: string | null
): void {
  if (!storage) return;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Ignore private-mode or quota storage failures.
  }
}

function resolveDefaultWindowTarget(): ScopedHeaderEventTargetLike | null {
  try {
    if (
      typeof globalThis !== "undefined" &&
      "window" in globalThis &&
      globalThis.window &&
      typeof globalThis.window.addEventListener === "function"
    ) {
      return globalThis.window as unknown as ScopedHeaderEventTargetLike;
    }
  } catch {
    // SSR or restricted host.
  }
  return null;
}

function resolveInitialId(
  stored: string | null,
  initialValue: string | null | undefined,
  isValid: (value: unknown) => value is string
): string | null {
  if (isValid(stored)) return stored;
  if (isValid(initialValue)) return initialValue;
  return null;
}

function attachCrossTabSync(
  shouldSync: boolean,
  customTarget: ScopedHeaderEventTargetLike | null | undefined,
  storage: VersionCacheStorageLike | null,
  storageKey: string,
  isValid: (value: unknown) => value is string,
  onSync: (next: string | null) => void
): () => void {
  if (!shouldSync) return () => undefined;
  const target = customTarget !== undefined ? customTarget : resolveDefaultWindowTarget();
  if (!target) return () => undefined;

  const onStorage = (event: ScopedHeaderStorageEventLike) => {
    if (event.storageArea != null && storage !== null && event.storageArea !== storage) return;
    if (event.key !== null && event.key !== storageKey) return;
    const candidate = event.key === null ? null : (event.newValue ?? null);
    onSync(isValid(candidate) ? candidate : null);
  };
  target.addEventListener("storage", onStorage);

  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    try {
      target.removeEventListener("storage", onStorage);
    } catch {
      // Ignore teardown errors on custom targets.
    }
  };
}

function notifySubscribers(
  listeners: ReadonlySet<ScopedHeaderListener>,
  next: string | null,
  previous: string | null
): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(next, previous);
    } catch {
      // Isolate subscriber errors.
    }
  }
}

/**
 * Creates a validated scoped request-header store for active tenant, workspace,
 * or organization IDs with optional storage persistence, cross-tab sync, and
 * strict CRLF/control-character header-injection protection.
 */
export function createScopedHeaderStore(
  options: ScopedHeaderStoreOptions = {}
): ScopedHeaderStore {
  const headerName = assertValidHeaderName(options.headerName);
  const rawMax = options.maxLength;
  const maxLength =
    typeof rawMax === "number" && Number.isFinite(rawMax) && rawMax >= 1
      ? Math.floor(rawMax)
      : DEFAULT_MAX_LENGTH;
  const isValid = buildIdValidator(options.validateId, maxLength);
  const storage = options.storage ?? null;
  const storageKey =
    options.storageKey?.trim() || `abeta:scoped-header:${headerName.toLowerCase()}`;
  const shouldSync = options.syncAcrossTabs ?? storage !== null;

  let currentId = resolveInitialId(readStorageSafe(storage, storageKey), options.initialValue, isValid);
  const listeners = new Set<ScopedHeaderListener>();

  const applyValue = (next: string | null, persist: boolean): void => {
    const prev = currentId;
    currentId = next;
    if (persist) writeStorageSafe(storage, storageKey, next);
    if (prev !== next) notifySubscribers(listeners, next, prev);
  };

  const detachSync = attachCrossTabSync(
    shouldSync,
    options.eventTarget,
    storage,
    storageKey,
    isValid,
    (next) => applyValue(next, false)
  );

  return {
    get: () => currentId,
    set: (id) => {
      if (id === null || id === undefined) {
        applyValue(null, true);
        return true;
      }
      if (!isValid(id)) return false;
      applyValue(id, true);
      return true;
    },
    clear: () => applyValue(null, true),
    getHeaders: () => (currentId !== null ? Object.fromEntries([[headerName, currentId]]) : {}),
    isValid,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      detachSync();
      listeners.clear();
    },
  };
}
