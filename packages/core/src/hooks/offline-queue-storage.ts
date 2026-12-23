import type { BaseQueuedMutation, OfflineQueueItemStatus } from "./offline-queue-types";

export interface HookInFlightEntry {
  timestamp: number;
  scope: string | undefined;
}

export function isIndexedDBAvailable(): boolean {
  try {
    return typeof window !== "undefined" && "indexedDB" in window && window.indexedDB !== null;
  } catch {
    return false;
  }
}

function openDB(dbName: string, storeName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDBAvailable()) return reject(new Error("IndexedDB unavailable"));
    try {
      const req = window.indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
    } catch (err) {
      reject(err);
    }
  });
}

export async function withStoreTx<R>(
  dbName: string,
  storeName: string,
  mode: IDBTransactionMode,
  exec: (store: IDBObjectStore, setResult: (value: R) => void, fail: (err: unknown) => void) => void,
  initialResult: R
): Promise<R> {
  const db = await openDB(dbName, storeName);
  try {
    return await new Promise<R>((resolve, reject) => {
      let result = initialResult;
      const tx = db.transaction(storeName, mode);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
      exec(
        tx.objectStore(storeName),
        (value) => {
          result = value;
        },
        reject
      );
    });
  } finally {
    db.close();
  }
}

export function fetchItemsFromDB<T>(dbName: string, storeName: string): Promise<T[]> {
  return withStoreTx<T[]>(
    dbName,
    storeName,
    "readonly",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => setResult((req.result as T[]) || []);
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    []
  );
}

export function getLocalFallback<T>(key: string): T[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function setLocalFallback<T>(
  key: string,
  items: T[]
): { persisted: boolean; error?: Error | undefined } {
  try {
    if (typeof localStorage === "undefined") return { persisted: false };
    localStorage.setItem(key, JSON.stringify(items));
    return { persisted: true };
  } catch (err) {
    return { persisted: false, error: err instanceof Error ? err : new Error(String(err)) };
  }
}

function resolveHydratedStatus(
  status: OfflineQueueItemStatus | undefined,
  isSending: boolean
): OfflineQueueItemStatus {
  if (isSending) return "sending";
  return status === "failed" ? "failed" : "queued";
}

export function normalizeHydratedList<T extends BaseQueuedMutation>(
  items: T[],
  inFlight: Map<string, HookInFlightEntry>
): T[] {
  return items.map((item) => {
    const isSending = inFlight.get(item.id)?.timestamp === (item.timestamp ?? 0);
    const nextStatus = resolveHydratedStatus(item.status, isSending);
    const attempts = item.attempts ?? item.retryCount ?? 0;
    if (item.status === nextStatus && item.attempts === attempts && item.retryCount === attempts) {
      return item;
    }
    return { ...item, status: nextStatus, attempts, retryCount: attempts };
  });
}

export function applyDedupeAndBound<T extends BaseQueuedMutation>(
  existing: T[],
  incoming: T,
  maxItems: number | undefined
): { next: T[]; evicted: T[]; replacedIds: string[] } {
  const replacedIds: string[] = [];
  const filtered: T[] = [];
  for (const item of existing) {
    const sameId = item.id === incoming.id;
    const sameDedupe =
      item.scope === incoming.scope &&
      incoming.dedupeKey !== undefined &&
      item.dedupeKey === incoming.dedupeKey;
    if (sameId || sameDedupe) {
      if (!sameId) replacedIds.push(item.id);
      continue;
    }
    filtered.push(item);
  }
  filtered.push(incoming);

  if (maxItems !== undefined && maxItems > 0 && filtered.length > maxItems) {
    const ordered = [...filtered].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    const evicted = ordered.slice(0, ordered.length - maxItems);
    const evictedIds = new Set(evicted.map((x) => x.id));
    return { next: filtered.filter((x) => !evictedIds.has(x.id)), evicted, replacedIds };
  }
  return { next: filtered, evicted: [], replacedIds };
}

export function hasSupersededEntry<T extends BaseQueuedMutation>(existing: T[], candidate: T): boolean {
  const candidateTs = candidate.timestamp ?? 0;
  return existing.some((item) =>
    item.id === candidate.id
      ? (item.timestamp ?? 0) > candidateTs
      : item.scope === candidate.scope &&
        candidate.dedupeKey !== undefined &&
        item.dedupeKey === candidate.dedupeKey
  );
}

export function buildResetQueuedItem<T extends BaseQueuedMutation>(item: T): T {
  const next: T = { ...item, status: "queued", attempts: 0, retryCount: 0 };
  delete next.lastError;
  delete next.nextRetryAt;
  return next;
}

export function buildSettledMutation<T extends BaseQueuedMutation>(
  item: T,
  status: "queued" | "failed",
  nextAttempts: number,
  detail: string | undefined,
  nextRetryAt: number | undefined
): T {
  const next: T = { ...item, status, attempts: nextAttempts, retryCount: nextAttempts };
  const resolvedError = detail ?? item.lastError;
  if (resolvedError !== undefined) next.lastError = resolvedError;
  else delete next.lastError;
  if (nextRetryAt !== undefined) next.nextRetryAt = nextRetryAt;
  else delete next.nextRetryAt;
  return next;
}

export function enqueueItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  fullItem: T,
  maxItems: number | undefined
): Promise<{ items: T[]; evicted: T[] }> {
  return withStoreTx<{ items: T[]; evicted: T[] }>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const existing = (req.result as T[]) || [];
        const { next, evicted, replacedIds } = applyDedupeAndBound(existing, fullItem, maxItems);
        setResult({ items: next, evicted });
        for (const id of replacedIds) store.delete(id);
        for (const dropped of evicted) store.delete(dropped.id);
        if (!evicted.some((d) => d.id === fullItem.id)) store.put(fullItem);
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    { items: [], evicted: [] }
  );
}

export function applySettledUpdateInMemory<T extends BaseQueuedMutation>(
  existing: T[],
  settledItem: T
): { updated: boolean; items: T[] } {
  if (hasSupersededEntry(existing, settledItem)) {
    return { updated: false, items: existing };
  }
  const expectedTs = settledItem.timestamp ?? 0;
  let updated = false;
  const items = existing.map((rec) => {
    if (rec.id === settledItem.id && (rec.timestamp ?? 0) === expectedTs) {
      updated = true;
      return settledItem;
    }
    return rec;
  });
  return { updated, items };
}

export function updateSettledItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  settledItem: T,
  isCancelled?: () => boolean
): Promise<{ updated: boolean; items: T[] }> {
  return withStoreTx<{ updated: boolean; items: T[] }>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const existing = (req.result as T[]) || [];
        if (isCancelled?.()) {
          setResult({ updated: false, items: existing });
          return;
        }
        const { updated, items } = applySettledUpdateInMemory(existing, settledItem);
        if (updated) store.put(settledItem);
        setResult({ updated, items });
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    { updated: false, items: [] }
  );
}

export function removeItemFromDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  id: string,
  expectedEnqueuedAt?: number,
  activeScope?: string
): Promise<boolean> {
  return withStoreTx<boolean>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.get(id);
      req.onsuccess = () => {
        const current = req.result as T | undefined;
        if (
          !current ||
          (activeScope !== undefined && current.scope !== activeScope) ||
          (expectedEnqueuedAt !== undefined && (current.timestamp ?? 0) > expectedEnqueuedAt)
        ) {
          return;
        }
        store.delete(id);
        setResult(true);
      };
      req.onerror = () => fail(req.error || new Error("IndexedDB read failed"));
    },
    false
  );
}

export function clearScopeInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  targetScope: string
): Promise<T[]> {
  return withStoreTx<T[]>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const remaining: T[] = [];
        for (const record of (req.result as T[]) || []) {
          if (record.scope === targetScope) store.delete(record.id);
          else remaining.push(record);
        }
        setResult(remaining);
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    []
  );
}

export function retryItemInDB<T extends BaseQueuedMutation>(
  dbName: string,
  storeName: string,
  id: string,
  activeScope: string | undefined,
  isInFlight: () => boolean
): Promise<{ updated: boolean; items: T[] }> {
  return withStoreTx<{ updated: boolean; items: T[] }>(
    dbName,
    storeName,
    "readwrite",
    (store, setResult, fail) => {
      const req = store.getAll();
      req.onsuccess = () => {
        const existing = (req.result as T[]) || [];
        if (isInFlight()) {
          setResult({ updated: false, items: existing });
          return;
        }
        let updated = false;
        const next = existing.map((rec) => {
          if (
            rec.id !== id ||
            rec.status === "sending" ||
            (activeScope !== undefined && rec.scope !== activeScope)
          ) {
            return rec;
          }
          updated = true;
          const resetRec = buildResetQueuedItem(rec);
          store.put(resetRec);
          return resetRec;
        });
        setResult({ updated, items: next });
      };
      req.onerror = () => fail(req.error || new Error("Failed to read store"));
    },
    { updated: false, items: [] }
  );
}
