import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createSignOutStateWiper,
  type CacheStorageLike,
  type SignOutIDBFactoryLike,
  type SignOutIDBRequestLike,
  type VersionCacheStorageLike,
} from "../utils";

function createMapStorage(initial: Record<string, string> = {}): VersionCacheStorageLike & {
  map: Map<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    get length() {
      return map.size;
    },
    key: (index) => Array.from(map.keys()).at(index) ?? null,
  };
}

describe("createSignOutStateWiper", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("deterministically wipes allowlisted localStorage/sessionStorage keys & prefixes, preserves guards, deletes IDB & caches, and runs onClear callbacks", async () => {
    const local = createMapStorage({
      "app.user.epoch": "7",
      "app.inbox.draft.1": "hello",
      "app.inbox.draft.2": "world",
      "app.theme": "dark",
    });
    const session = createMapStorage({
      "app.wizard.step": "2",
      "app.pending": "1",
      "app.reloadGuard": "keep-me",
      "other.key": "untouched",
    });

    const deletedDbs: string[] = [];
    const idb: SignOutIDBFactoryLike = {
      deleteDatabase: (name) => {
        deletedDbs.push(name);
        const req: SignOutIDBRequestLike = {
          onsuccess: null,
          onerror: null,
          onblocked: null,
        };
        queueMicrotask(() => {
          (req.onsuccess as (() => void) | null)?.();
        });
        return req;
      },
    };

    const cacheNames = new Set(["user-api-v1", "user-avatars-v2", "static-shell-v1"]);
    const caches: CacheStorageLike = {
      keys: async () => Array.from(cacheNames),
      delete: async (name) => cacheNames.delete(name),
    };

    const cleared: string[] = [];
    const wiper = createSignOutStateWiper({
      localStorage: {
        keys: ["app.user.epoch", "app.missing.key"],
        prefixes: ["app.inbox."],
      },
      sessionStorage: {
        keys: ["app.pending"],
        prefixes: ["app."],
        preserveKeys: ["app.reloadGuard"],
      },
      indexedDBDatabases: ["app.outbox.v1", "app.outbox.v1", "app.cache.v1"],
      cachePrefixes: ["user-"],
      onClear: [
        () => {
          cleared.push("memory");
        },
        async () => {
          await Promise.resolve();
          cleared.push("async-store");
        },
      ],
      localStorageAdapter: local,
      sessionStorageAdapter: session,
      indexedDB: idb,
      caches,
    });

    const report = await wiper.wipe();
    expect(report).toEqual({
      completed: true,
      removedLocalStorageKeys: ["app.inbox.draft.1", "app.inbox.draft.2", "app.user.epoch"],
      removedSessionStorageKeys: ["app.pending", "app.wizard.step"],
      deletedCaches: ["user-api-v1", "user-avatars-v2"],
      indexedDB: [
        { name: "app.outbox.v1", status: "deleted" },
        { name: "app.cache.v1", status: "deleted" },
      ],
      callbacksExecuted: 2,
      errors: [],
    });

    expect(local.getItem("app.theme")).toBe("dark");
    expect(session.getItem("app.reloadGuard")).toBe("keep-me");
    expect(session.getItem("other.key")).toBe("untouched");
    expect(Array.from(cacheNames)).toEqual(["static-shell-v1"]);
    expect(deletedDbs).toEqual(["app.outbox.v1", "app.cache.v1"]);
    expect(cleared).toEqual(["memory", "async-store"]);
  });

  it("enforces bounded IndexedDB timeout so hung or blocked IDB handles never stall sign-out", async () => {
    vi.useFakeTimers();

    const idb: SignOutIDBFactoryLike = {
      deleteDatabase: (name) => {
        const req: SignOutIDBRequestLike = {
          onsuccess: null,
          onerror: null,
          onblocked: null,
          error: name === "broken.db" ? new Error("disk locked") : undefined,
        };
        if (name === "blocked.db") {
          queueMicrotask(() => {
            (req.onblocked as (() => void) | null)?.();
          });
        } else if (name === "broken.db") {
          queueMicrotask(() => {
            (req.onerror as (() => void) | null)?.();
          });
        }
        // "hung.db" never fires any handler
        return req;
      },
    };

    const wiper = createSignOutStateWiper({
      indexedDBDatabases: ["hung.db", "blocked.db", "broken.db"],
      indexedDBTimeoutMs: 50,
      indexedDB: idb,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
      caches: null,
    });

    const pending = wiper.wipe();
    await vi.advanceTimersByTimeAsync(60);
    const report = await pending;

    expect(report.completed).toBe(false);
    expect(report.indexedDB).toEqual([
      { name: "hung.db", status: "timed_out" },
      { name: "blocked.db", status: "blocked" },
      { name: "broken.db", status: "error" },
    ]);
    expect(report.errors).toEqual([
      { stage: "indexedDB", target: "broken.db", message: "disk locked" },
    ]);
  });

  it("isolates storage, Cache API, synchronous IDB, and callback errors and coalesces concurrent wipes", async () => {
    vi.useFakeTimers();
    const onClearRuns = vi.fn();

    const brokenStorage: VersionCacheStorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => undefined,
      removeItem: () => {
        throw new Error("QuotaError");
      },
      keys: () => {
        throw new Error("ListBlocked");
      },
    };

    const hangingCaches: CacheStorageLike = {
      keys: () => new Promise(() => undefined),
      delete: async () => false,
    };

    const throwingIdb: SignOutIDBFactoryLike = {
      deleteDatabase: () => {
        throw new Error("IDB disabled in private mode");
      },
    };

    const wiper = createSignOutStateWiper({
      localStorage: { keys: ["a"], prefixes: ["p."] },
      indexedDBDatabases: ["db1"],
      cachePrefixes: ["c-"],
      cacheTimeoutMs: 25,
      onClear: [
        () => {
          throw new Error("callback boom");
        },
        async () => {
          onClearRuns();
        },
      ],
      localStorageAdapter: brokenStorage,
      sessionStorageAdapter: null,
      indexedDB: throwingIdb,
      caches: hangingCaches,
    });

    // Concurrent wipe calls coalesce onto one run
    const p1 = wiper.wipe();
    const p2 = wiper.wipe();
    expect(p1).toBe(p2);

    await vi.advanceTimersByTimeAsync(30);
    const report = await p1;

    expect(report.completed).toBe(false);
    expect(report.callbacksExecuted).toBe(1);
    expect(onClearRuns).toHaveBeenCalledTimes(1);
    expect(report.indexedDB).toEqual([{ name: "db1", status: "error" }]);
    expect(report.errors.map((e) => e.stage)).toEqual([
      "localStorage",
      "localStorage",
      "indexedDB",
      "onClear",
      "caches",
    ]);
  });

  it("accepts structural browser globalThis.indexedDB compatibility without type casts", async () => {
    const adapter: SignOutIDBFactoryLike | null =
      typeof globalThis.indexedDB !== "undefined" ? globalThis.indexedDB : null;
    const wiper = createSignOutStateWiper({
      indexedDBDatabases: ["noop.db"],
      indexedDB: adapter,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
      caches: null,
    });
    const report = await wiper.wipe();
    expect(report.indexedDB).toHaveLength(1);
  });

  it("preserves partial deletedCaches, avoids unhandled rejections or late errors mutation on cache timeout, and detaches IDB handlers", async () => {
    vi.useFakeTimers();

    let rejectLateKeys: ((err: Error) => void) | null = null;
    const lateRejectingCaches: CacheStorageLike = {
      keys: () =>
        new Promise((_resolve, reject) => {
          rejectLateKeys = reject;
        }),
      delete: async () => false,
    };

    const requests: SignOutIDBRequestLike[] = [];
    const hungIdb: SignOutIDBFactoryLike = {
      deleteDatabase: () => {
        const req: SignOutIDBRequestLike = {
          onsuccess: null,
          onerror: null,
          onblocked: null,
        };
        requests.push(req);
        return req;
      },
    };

    const wiper = createSignOutStateWiper({
      cachePrefixes: ["app-"],
      cacheTimeoutMs: 20,
      indexedDBDatabases: ["stuck.db"],
      indexedDBTimeoutMs: 20,
      caches: lateRejectingCaches,
      indexedDB: hungIdb,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
    });

    const pending = wiper.wipe();
    await vi.advanceTimersByTimeAsync(25);
    const report = await pending;
    const errorCountAtResolution = report.errors.length;

    // Late rejection after timeout must neither trigger unhandledRejection nor mutate report.errors
    rejectLateKeys?.(new Error("late cache failure"));
    await Promise.resolve();
    await Promise.resolve();
    expect(report.errors).toHaveLength(errorCountAtResolution);

    // IDB request handlers are detached on timeout so closures are not retained
    expect(requests[0]?.onsuccess).toBeNull();
    expect(requests[0]?.onerror).toBeNull();
    expect(requests[0]?.onblocked).toBeNull();

    // Partial cache deletions completed prior to timeout are preserved in report.deletedCaches
    const partialCaches: CacheStorageLike = {
      keys: async () => ["app-a", "app-b"],
      delete: (name) =>
        name === "app-a" ? Promise.resolve(true) : new Promise<boolean>(() => undefined),
    };
    const partialWiper = createSignOutStateWiper({
      cachePrefixes: ["app-"],
      cacheTimeoutMs: 20,
      caches: partialCaches,
      indexedDB: null,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
    });
    const partialPending = partialWiper.wipe();
    await vi.advanceTimersByTimeAsync(25);
    const partialReport = await partialPending;
    expect(partialReport.completed).toBe(false);
    expect(partialReport.deletedCaches).toEqual(["app-a"]);
  });

  it("clears matching open object stores via readwrite transaction fallback when deleteDatabase is blocked or times out", async () => {
    vi.useFakeTimers();

    const clearedByDb: Record<string, string[]> = {};
    const closedDbs: string[] = [];

    const callOrder: string[] = [];
    const makeMockDb = (name: string, existingStores: string[]) => ({
      objectStoreNames: {
        length: existingStores.length,
        contains: (store: string) => existingStores.includes(store),
      },
      transaction: (storeNames: string | string[], mode?: string) => {
        expect(mode).toBe("readwrite");
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        const tx = {
          oncomplete: null as ((this: never, event: never) => unknown) | null,
          onerror: null as ((this: never, event: never) => unknown) | null,
          onabort: null as ((this: never, event: never) => unknown) | null,
          objectStore: (storeName: string) => ({
            clear: () => {
              clearedByDb[name] = [...(clearedByDb[name] ?? []), storeName];
              const clearReq: SignOutIDBRequestLike = { onsuccess: null, onerror: null };
              return clearReq;
            },
          }),
        };
        queueMicrotask(() => {
          expect(names.length).toBeGreaterThan(0);
          (tx.oncomplete as (() => void) | null)?.();
        });
        return tx;
      },
      close: () => {
        callOrder.push(`close:${name}`);
        closedDbs.push(name);
      },
    });

    const idb: SignOutIDBFactoryLike = {
      deleteDatabase: (name) => {
        callOrder.push(`delete:${name}`);
        const req: SignOutIDBRequestLike = { onsuccess: null, onerror: null, onblocked: null };
        if (name === "blocked.db") {
          queueMicrotask(() => {
            (req.onblocked as (() => void) | null)?.();
          });
        }
        // "timedout.db" and "empty-stores.db" never resolve deleteDatabase
        return req;
      },
      open: (name) => {
        callOrder.push(`open:${name}`);
        const storesByDb: Record<string, string[]> = {
          "blocked.db": ["drafts", "outbox", "untouched"],
          "timedout.db": ["sessions"],
        };
        const existing = storesByDb[name] ?? [];
        const db = makeMockDb(name, existing);
        const openReq = {
          result: db,
          onsuccess: null as ((this: never, event: never) => unknown) | null,
          onerror: null as ((this: never, event: never) => unknown) | null,
          onblocked: null as ((this: never, event: never) => unknown) | null,
        };
        queueMicrotask(() => {
          (openReq.onsuccess as (() => void) | null)?.();
        });
        return openReq;
      },
    };

    const wiper = createSignOutStateWiper({
      indexedDBDatabases: ["blocked.db", "timedout.db", "empty-stores.db"],
      clearOpenStoresOnBlocked: {
        "blocked.db": ["drafts", "outbox", "missing-store", "drafts"],
        "timedout.db": ["sessions"],
        "empty-stores.db": ["nonexistent"],
      },
      indexedDBTimeoutMs: 40,
      indexedDB: idb,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
      caches: null,
    });

    const pending = wiper.wipe();
    await vi.advanceTimersByTimeAsync(50);
    const report = await pending;

    expect(report.completed).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.indexedDB).toEqual([
      { name: "blocked.db", status: "cleared_open_stores", clearedStores: ["drafts", "outbox"] },
      { name: "timedout.db", status: "cleared_open_stores", clearedStores: ["sessions"] },
      { name: "empty-stores.db", status: "cleared_open_stores", clearedStores: [] },
    ]);
    expect(clearedByDb["blocked.db"]).toEqual(["drafts", "outbox"]);
    expect(clearedByDb["timedout.db"]).toEqual(["sessions"]);
    expect(clearedByDb["empty-stores.db"]).toBeUndefined();
    expect(closedDbs.sort()).toEqual(["blocked.db", "empty-stores.db", "timedout.db"]);
    // W3C IDB connection-queue deadlock guard: open -> clear -> close runs BEFORE deleteDatabase
    expect(callOrder.indexOf("open:blocked.db")).toBeLessThan(callOrder.indexOf("close:blocked.db"));
    expect(callOrder.indexOf("close:blocked.db")).toBeLessThan(callOrder.indexOf("delete:blocked.db"));
  });

  it("handles clearOpenStoresOnBlocked open/tx errors, timeouts, and late-resolving handles safely without throwing", async () => {
    vi.useFakeTimers();

    const lateClosed = vi.fn();
    let triggerLateOpenSuccess: (() => void) | null = null;

    const idb: SignOutIDBFactoryLike = {
      deleteDatabase: (name) => {
        const req: SignOutIDBRequestLike = { onsuccess: null, onerror: null, onblocked: null };
        if (name !== "timeout-fallback.db") {
          queueMicrotask(() => {
            (req.onblocked as (() => void) | null)?.();
          });
        }
        return req;
      },
      open: (name) => {
        if (name === "sync-throw.db") {
          throw new Error("open denied");
        }
        if (name === "tx-abort.db") {
          const db = {
            objectStoreNames: { contains: () => true },
            transaction: () => {
              const tx = {
                oncomplete: null as ((this: never, event: never) => unknown) | null,
                onerror: null as ((this: never, event: never) => unknown) | null,
                onabort: null as ((this: never, event: never) => unknown) | null,
                error: new Error("quota aborted"),
                objectStore: () => ({
                  clear: () => ({ onsuccess: null, onerror: null }),
                }),
              };
              queueMicrotask(() => {
                (tx.onabort as (() => void) | null)?.();
              });
              return tx;
            },
            close: vi.fn(),
          };
          const openReq = {
            result: db,
            onsuccess: null as ((this: never, event: never) => unknown) | null,
            onerror: null as ((this: never, event: never) => unknown) | null,
            onblocked: null as ((this: never, event: never) => unknown) | null,
          };
          queueMicrotask(() => {
            (openReq.onsuccess as (() => void) | null)?.();
          });
          return openReq;
        }
        // "timeout-fallback.db" hangs during open, then resolves late after timeout
        const lateDb = {
          objectStoreNames: { contains: () => false },
          transaction: () => {
            throw new Error("should not start tx after timeout");
          },
          close: lateClosed,
        };
        const hangingReq = {
          result: lateDb,
          onsuccess: null as ((this: never, event: never) => unknown) | null,
          onerror: null as ((this: never, event: never) => unknown) | null,
          onblocked: null as ((this: never, event: never) => unknown) | null,
        };
        triggerLateOpenSuccess = () => {
          (hangingReq.onsuccess as (() => void) | null)?.();
        };
        return hangingReq;
      },
    };

    const wiper = createSignOutStateWiper({
      indexedDBDatabases: ["sync-throw.db", "tx-abort.db", "timeout-fallback.db"],
      clearOpenStoresOnBlocked: {
        "sync-throw.db": ["items"],
        "tx-abort.db": ["items"],
        "timeout-fallback.db": ["items"],
      },
      indexedDBTimeoutMs: 30,
      indexedDB: idb,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
      caches: null,
    });

    const pending = wiper.wipe();
    await vi.advanceTimersByTimeAsync(70);
    const report = await pending;

    expect(report.completed).toBe(false);
    expect(report.indexedDB).toEqual([
      { name: "sync-throw.db", status: "blocked" },
      { name: "tx-abort.db", status: "blocked" },
      { name: "timeout-fallback.db", status: "timed_out" },
    ]);
    expect(report.errors).toHaveLength(3);

    // Late open resolution after timeout must close the DB handle so it doesn't leak
    triggerLateOpenSuccess?.();
    expect(lateClosed).toHaveBeenCalledTimes(1);
  });

  it("aborts onupgradeneeded to prevent zombie DB creation (even post-timeout) and preserves blocked status when configured stores do not match a non-empty DB", async () => {
    vi.useFakeTimers();

    const activeAbortSpy = vi.fn();
    const lateAbortSpy = vi.fn();
    let triggerLateUpgrade: (() => void) | null = null;

    const idb: SignOutIDBFactoryLike = {
      deleteDatabase: (name) => {
        const req: SignOutIDBRequestLike = { onsuccess: null, onerror: null, onblocked: null };
        if (name === "nonexistent.db") {
          queueMicrotask(() => (req.onsuccess as (() => void) | null)?.());
        } else if (name === "mistyped-stores.db") {
          queueMicrotask(() => (req.onblocked as (() => void) | null)?.());
        }
        return req;
      },
      open: (name) => {
        if (name === "nonexistent.db") {
          const openReq = {
            result: {
              objectStoreNames: { length: 0, contains: () => false },
              transaction: () => {
                throw new Error("should not open tx on aborted upgrade");
              },
              close: vi.fn(),
            },
            transaction: {
              abort: () => {
                activeAbortSpy();
                queueMicrotask(() => (openReq.onerror as (() => void) | null)?.());
              },
            },
            onsuccess: null as ((this: never, event: never) => unknown) | null,
            onerror: null as ((this: never, event: never) => unknown) | null,
            onblocked: null as ((this: never, event: never) => unknown) | null,
            onupgradeneeded: null as ((this: never, event: never) => unknown) | null,
          };
          queueMicrotask(() => (openReq.onupgradeneeded as (() => void) | null)?.());
          return openReq;
        }
        if (name === "mistyped-stores.db") {
          const openReq = {
            result: {
              // Non-empty DB with "actual_store", while caller configured mistyped "typo_store"
              objectStoreNames: { length: 1, contains: (s: string) => s === "actual_store" },
              transaction: () => {
                throw new Error("should not open tx when no configured stores match");
              },
              close: vi.fn(),
            },
            onsuccess: null as ((this: never, event: never) => unknown) | null,
            onerror: null as ((this: never, event: never) => unknown) | null,
            onblocked: null as ((this: never, event: never) => unknown) | null,
            onupgradeneeded: null as ((this: never, event: never) => unknown) | null,
          };
          queueMicrotask(() => (openReq.onsuccess as (() => void) | null)?.());
          return openReq;
        }
        // "late-upgrade.db" hangs past timeout, then fires onupgradeneeded late
        const lateReq = {
          result: {
            objectStoreNames: { length: 0, contains: () => false },
            transaction: () => {
              throw new Error("should not open tx after timeout");
            },
            close: vi.fn(),
          },
          transaction: { abort: lateAbortSpy },
          onsuccess: null as ((this: never, event: never) => unknown) | null,
          onerror: null as ((this: never, event: never) => unknown) | null,
          onblocked: null as ((this: never, event: never) => unknown) | null,
          onupgradeneeded: null as ((this: never, event: never) => unknown) | null,
        };
        triggerLateUpgrade = () => (lateReq.onupgradeneeded as (() => void) | null)?.();
        return lateReq;
      },
    };

    const wiper = createSignOutStateWiper({
      indexedDBDatabases: ["nonexistent.db", "mistyped-stores.db", "late-upgrade.db"],
      clearOpenStoresOnBlocked: {
        "nonexistent.db": ["items"],
        "mistyped-stores.db": ["typo_store"],
        "late-upgrade.db": ["items"],
      },
      indexedDBTimeoutMs: 30,
      indexedDB: idb,
      localStorageAdapter: null,
      sessionStorageAdapter: null,
      caches: null,
    });

    const pending = wiper.wipe();
    // Bounded total budget (30ms, NOT 2x 60ms)
    await vi.advanceTimersByTimeAsync(35);
    const report = await pending;

    expect(activeAbortSpy).toHaveBeenCalledTimes(1);
    expect(report.completed).toBe(false);
    expect(report.indexedDB).toEqual([
      { name: "nonexistent.db", status: "deleted" },
      { name: "mistyped-stores.db", status: "blocked" },
      { name: "late-upgrade.db", status: "timed_out" },
    ]);
    // Non-existent DB upgrade abort is NOT recorded as an error; only late-upgrade.db timed out
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]?.target).toBe("late-upgrade.db");

    // Late onupgradeneeded after timeout MUST still abort the upgrade transaction
    triggerLateUpgrade?.();
    expect(lateAbortSpy).toHaveBeenCalledTimes(1);
  });
});
