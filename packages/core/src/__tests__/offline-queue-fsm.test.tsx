import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  createOfflineRetryQueue,
  computeOfflineBackoffMs,
  createEphemeralBlobRegistry,
  type StorageLike,
} from "../index";
import { createEphemeralBlobRegistry as createEphemeralBlobRegistryFromUtils } from "../utils";
import { useOfflineQueue, type BaseQueuedMutation } from "../hooks/index";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockObjectStore<T extends BaseQueuedMutation>(
  storedRecords: Map<string, T>,
  tx: Record<string, unknown>
) {
  const completeTx = () => {
    queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
  };
  return {
    getAll: () => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        req.result = Array.from(storedRecords.values()).map((r) => ({ ...r }));
        (req.onsuccess as (() => void) | undefined)?.();
        completeTx();
      });
      return req;
    },
    get: (id: string) => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        const found = storedRecords.get(id);
        req.result = found ? { ...found } : undefined;
        (req.onsuccess as (() => void) | undefined)?.();
        completeTx();
      });
      return req;
    },
    put: (rec: T) => {
      storedRecords.set(rec.id, { ...rec });
      return {};
    },
    delete: (id: string) => {
      storedRecords.delete(id);
      return {};
    },
    clear: () => {
      storedRecords.clear();
      completeTx();
      return {};
    },
  };
}

function createMockIndexedDB<T extends BaseQueuedMutation>(storedRecords: Map<string, T>) {
  const makeTransaction = () => {
    const tx: Record<string, unknown> = {};
    tx.objectStore = () => createMockObjectStore(storedRecords, tx);
    return tx;
  };
  return {
    open: () => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          close: vi.fn(),
          transaction: makeTransaction,
        };
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  };
}

describe("@abeta.dev/core — createOfflineRetryQueue FSM, Backoff, Tombstones & Scopes", () => {
  it("computes capped exponential backoff deterministically via computeOfflineBackoffMs", () => {
    expect(computeOfflineBackoffMs(0, 0, 10_000)).toBe(0);
    expect(computeOfflineBackoffMs(0, -100, 10_000)).toBe(0);
    expect(computeOfflineBackoffMs(0, Number.NaN, 10_000)).toBe(0);
    expect(computeOfflineBackoffMs(0, 1000, 5000)).toBe(1000);
    expect(computeOfflineBackoffMs(1, 1000, 5000)).toBe(2000);
    expect(computeOfflineBackoffMs(2, 1000, 5000)).toBe(4000);
    expect(computeOfflineBackoffMs(3, 1000, 5000)).toBe(5000);
    expect(computeOfflineBackoffMs(99, 1000, 5000)).toBe(5000);
  });

  it("transitions queued -> sending -> failed -> queued via retryItem and supports discardItem when retainFailed is true", async () => {
    let clock = 10_000;
    const storage = createMemoryStorage();
    const queue = createOfflineRetryQueue<{ op: string }>({
      storageKey: "fsm_q",
      storage,
      maxRetries: 2,
      retainFailed: true,
      baseBackoffMs: 1000,
      maxBackoffMs: 5000,
      now: () => clock,
      generateId: () => "job-1",
    });

    queue.enqueue({ op: "upload" });
    expect(queue.list()[0]?.status).toBe("queued");
    expect(queue.list()[0]?.attempts).toBe(0);

    // 1st attempt: inspect 'sending' mid-flight, then fail transiently
    const gate = createDeferred<"retry">();
    let seenStatusInProcessor: string | undefined;
    const flush1Promise = queue.flush(async (entry) => {
      seenStatusInProcessor = entry.status;
      return gate.promise;
    });

    await vi.waitFor(() => {
      expect(seenStatusInProcessor).toBe("sending");
    });
    expect(queue.list()[0]?.status).toBe("sending");

    gate.resolve("retry");
    const flush1 = await flush1Promise;
    expect(flush1.retried).toBe(1);
    expect(flush1.failed).toBe(0);
    expect(flush1.remaining[0]?.status).toBe("queued");
    expect(flush1.remaining[0]?.attempts).toBe(1);
    expect(flush1.remaining[0]?.nextRetryAt).toBe(11_000);
    expect(queue.getNextRetryAt()).toBe(11_000);

    // Before backoff due -> skipped
    clock = 10_500;
    const processor = vi.fn().mockResolvedValue({ status: "retry" as const, error: "HTTP 503" });
    const skippedFlush = await queue.flush(processor);
    expect(skippedFlush.skipped).toBe(1);
    expect(processor).not.toHaveBeenCalled();

    // Advance past nextRetryAt -> 2nd failure hits maxRetries (2) -> transitions to 'failed'
    clock = 11_000;
    const flush2 = await queue.flush(processor);
    expect(processor).toHaveBeenCalledTimes(1);
    expect(flush2.failed).toBe(1);
    expect(flush2.dropped).toBe(0);
    expect(flush2.remaining[0]?.status).toBe("failed");
    expect(flush2.remaining[0]?.attempts).toBe(2);
    expect(flush2.remaining[0]?.lastError).toBe("HTTP 503");
    expect(flush2.remaining[0]?.nextRetryAt).toBeUndefined();
    expect(queue.getNextRetryAt()).toBeNull();

    // Subsequent flushes skip failed items automatically
    const flush3 = await queue.flush(processor);
    expect(flush3.skipped).toBe(1);
    expect(processor).toHaveBeenCalledTimes(1);

    // retryItem moves failed -> queued and resets attempts/lastError/nextRetryAt
    const retried = queue.retryItem("job-1");
    expect(retried.entries[0]?.status).toBe("queued");
    expect(retried.entries[0]?.attempts).toBe(0);
    expect(retried.entries[0]?.lastError).toBeUndefined();
    expect(retried.entries[0]?.nextRetryAt).toBeUndefined();

    // Now flush succeeds
    const flush4 = await queue.flush(async () => "ok");
    expect(flush4.succeeded).toBe(1);
    expect(queue.list()).toHaveLength(0);

    // Terminal non-retryable 'drop' with retainFailed: true transitions directly to 'failed'
    queue.enqueue({ op: "bad-422" }, { id: "job-422" });
    const flushDrop = await queue.flush(async () => ({ status: "drop", reason: "Validation error" }));
    expect(flushDrop.failed).toBe(1);
    expect(queue.list()[0]?.status).toBe("failed");
    expect(queue.list()[0]?.lastError).toBe("Validation error");

    // discardItem removes failed item
    queue.discardItem("job-422");
    expect(queue.list()).toHaveLength(0);
  });

  it("recovers crashed persisted 'sending' entries back to 'queued' on cold hydration", () => {
    const storage = createMemoryStorage({
      crash_q: JSON.stringify([
        {
          id: "stuck-1",
          payload: { ok: true },
          createdAt: 100,
          attempts: 1,
          status: "sending",
          scope: "tenant-a",
        },
        {
          id: "failed-1",
          payload: { ok: false },
          createdAt: 200,
          attempts: 3,
          status: "failed",
          lastError: "HTTP 409",
          scope: "tenant-a",
        },
      ]),
    });

    const queue = createOfflineRetryQueue<{ ok: boolean }>({
      storageKey: "crash_q",
      storage,
    });
    const items = queue.list();
    expect(items).toHaveLength(2);
    expect(items[0]?.status).toBe("queued");
    expect(items[1]?.status).toBe("failed");
    expect(items[1]?.lastError).toBe("HTTP 409");
  });

  it("prevents mid-flight discardItem from resurrecting an item on retry/drop settlement and protects re-enqueued same-id items", async () => {
    let clock = 5000;
    const storage = createMemoryStorage();
    const queue = createOfflineRetryQueue<{ version: number }>({
      storageKey: "tombstone_q",
      storage,
      retainFailed: true,
      maxTombstones: 3,
      now: () => (clock += 10),
    });

    queue.enqueue({ version: 1 }, { id: "doc-1" });
    const gate1 = createDeferred<{ status: "retry"; error: string }>();
    let started = false;

    const flush1 = queue.flush(async () => {
      started = true;
      return gate1.promise;
    });
    await vi.waitFor(() => expect(started).toBe(true));

    // Discard mid-flight while status is 'sending'
    expect(queue.list()[0]?.status).toBe("sending");
    // retryItem while in-flight is a no-op
    queue.retryItem("doc-1");
    expect(queue.list()[0]?.status).toBe("sending");

    queue.discardItem("doc-1");
    expect(queue.list()).toHaveLength(0);

    // Mid-flight promise resolves with retry -> tombstone MUST prevent resurrection
    gate1.resolve({ status: "retry", error: "late timeout" });
    await flush1;
    expect(queue.list()).toHaveLength(0);

    // Now test discard mid-flight followed by re-enqueuing the same ID BEFORE old flight settles
    queue.enqueue({ version: 2 }, { id: "doc-2" });
    const gate2 = createDeferred<"ok">();
    let started2 = false;
    const flush2 = queue.flush(async () => {
      started2 = true;
      return gate2.promise;
    });
    await vi.waitFor(() => expect(started2).toBe(true));

    queue.discardItem("doc-2");
    queue.enqueue({ version: 3 }, { id: "doc-2" });

    // Old flight resolves 'ok' -> MUST NOT delete new version 3!
    gate2.resolve("ok");
    await flush2;
    expect(queue.list()).toHaveLength(1);
    expect(queue.list()[0]?.payload.version).toBe(3);

    // Exercise bounded tombstone eviction beyond maxTombstones=3
    queue.discardItem("extra-a");
    queue.discardItem("extra-b");
    queue.discardItem("extra-c");
    queue.discardItem("extra-d");
    const flush3 = await queue.flush(async () => "ok");
    expect(flush3.succeeded).toBe(1);
    expect(queue.list()).toHaveLength(0);
  });

  it("isolates scopes for deduplication, listing, flushing, clearScope, and clearAll", async () => {
    const storage = createMemoryStorage();
    const queue = createOfflineRetryQueue<{ text: string }>({
      storageKey: "scoped_q",
      storage,
      getDedupeKey: () => "draft-1",
    });

    queue.enqueue({ text: "a1" }, { id: "a1", scope: "tenant-a" });
    queue.enqueue({ text: "a2" }, { id: "a2", scope: "tenant-a" }); // replaces a1 in tenant-a
    queue.enqueue({ text: "b1" }, { id: "b1", scope: "tenant-b" }); // same dedupeKey, distinct scope -> preserved!

    expect(queue.listAll()).toHaveLength(2);
    expect(queue.list("tenant-a").map((e) => e.id)).toEqual(["a2"]);
    expect(queue.list("tenant-b").map((e) => e.id)).toEqual(["b1"]);

    // Flushing only tenant-a leaves tenant-b untouched
    const processed: string[] = [];
    const resA = await queue.flush(
      async (entry) => {
        processed.push(entry.id);
        return "ok";
      },
      { scope: "tenant-a" }
    );
    expect(processed).toEqual(["a2"]);
    expect(resA.succeeded).toBe(1);
    expect(resA.skipped).toBe(1);
    expect(queue.list("tenant-a")).toHaveLength(0);
    expect(queue.list("tenant-b")).toHaveLength(1);

    // clearScope mid-flight prevents resurrection for cleared scope while keeping other scopes
    queue.enqueue({ text: "b2" }, { id: "b2", scope: "tenant-b" });
    queue.enqueue({ text: "c1" }, { id: "c1", scope: "tenant-c" });
    const gateB = createDeferred<"retry">();
    let startedB = false;
    const flushB = queue.flush(
      async () => {
        startedB = true;
        return gateB.promise;
      },
      { scope: "tenant-b" }
    );
    await vi.waitFor(() => expect(startedB).toBe(true));

    queue.clearScope("tenant-b");
    expect(queue.list("tenant-b")).toHaveLength(0);
    expect(queue.list("tenant-c")).toHaveLength(1);

    gateB.resolve("retry");
    await flushB;
    expect(queue.list("tenant-b")).toHaveLength(0);
    expect(queue.list("tenant-c")).toHaveLength(1);

    // clearAll wipes everything across every scope
    queue.enqueue({ text: "d1" }, { id: "d1", scope: "tenant-d" });
    queue.clearAll();
    expect(queue.listAll()).toHaveLength(0);
  });

  it("supports a default scoped queue instance where clear() only clears its own scope and clearAll() wipes all", () => {
    const storage = createMemoryStorage();
    const qA = createOfflineRetryQueue<{ v: string }>({
      storageKey: "shared_store",
      storage,
      scope: "tenant-a",
    });
    const qB = createOfflineRetryQueue<{ v: string }>({
      storageKey: "shared_store",
      storage,
      scope: "tenant-b",
    });

    qA.enqueue({ v: "from-a" }, { id: "id-a" });
    qB.enqueue({ v: "from-b" }, { id: "id-b" });

    expect(qA.list().map((e) => e.id)).toEqual(["id-a"]);
    expect(qB.list().map((e) => e.id)).toEqual(["id-b"]);
    expect(qA.listAll()).toHaveLength(2);

    // Scoped discardItem cannot delete another scope's record
    qA.discardItem("id-b");
    expect(qB.list().map((e) => e.id)).toEqual(["id-b"]);

    // Scoped clear() only clears tenant-a
    qA.clear();
    expect(qA.list()).toHaveLength(0);
    expect(qB.list().map((e) => e.id)).toEqual(["id-b"]);

    // clearAll() wipes every scope
    qA.clearAll();
    expect(qB.list()).toHaveLength(0);
  });
});

describe("@abeta.dev/core/hooks — useOfflineQueue FSM, Backoff Timer, Tombstones & Scopes", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("drives queued -> sending -> failed -> queued FSM via retryItem and discardItem with retainFailed: true", async () => {
    const onItemFailed = vi.fn();
    const onItemDropped = vi.fn();
    const gate = createDeferred<
      { status: "retry"; error: string } | { status: "drop"; reason: string } | "ok"
    >();
    let callNum = 0;

    const syncHandler = vi.fn(async () => {
      callNum += 1;
      if (callNum === 1) return gate.promise;
      if (callNum === 2) return { status: "retry" as const, error: "503 Unavailable" };
      return "ok" as const;
    });

    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; text: string }>({
        dbName: "fsm_hook_db",
        storeName: "fsm_hook_store",
        syncHandler,
        maxRetries: 2,
        retainFailed: true,
        onItemFailed,
        onItemDropped,
      })
    );

    await act(async () => {
      await result.current.enqueue({ id: "msg-1", text: "hello" });
    });
    expect(result.current.queue[0]?.status).toBe("queued");
    expect(result.current.pendingCount).toBe(1);
    expect(result.current.failedCount).toBe(0);

    // Flush 1: observe 'sending' while awaiting handler
    let flush1!: Promise<unknown>;
    act(() => {
      flush1 = result.current.flushQueue();
    });

    await vi.waitFor(() => {
      expect(result.current.queue[0]?.status).toBe("sending");
    });

    await act(async () => {
      gate.resolve({ status: "retry", error: "Temporary timeout" });
      await flush1;
    });
    expect(result.current.queue[0]?.status).toBe("queued");
    expect(result.current.queue[0]?.attempts).toBe(1);
    expect(result.current.queue[0]?.retryCount).toBe(1);
    expect(result.current.queue[0]?.lastError).toBe("Temporary timeout");

    // Flush 2: hits maxRetries (2) -> transitions to 'failed' (retained, NOT dropped!)
    await act(async () => {
      const res = await result.current.flushQueue();
      expect(res.retainedFailedCount).toBe(1);
      expect(res.droppedCount).toBe(0);
    });
    expect(result.current.queue[0]?.status).toBe("failed");
    expect(result.current.queue[0]?.lastError).toBe("503 Unavailable");
    expect(result.current.pendingCount).toBe(0);
    expect(result.current.failedCount).toBe(1);
    expect(onItemFailed).toHaveBeenCalledWith(
      expect.objectContaining({ id: "msg-1", status: "failed" }),
      "max_retries",
      "503 Unavailable"
    );
    expect(onItemDropped).not.toHaveBeenCalled();

    // Flush while failed skips the item
    await act(async () => {
      const res = await result.current.flushQueue();
      expect(res.skippedCount).toBe(1);
      expect(res.successCount).toBe(0);
    });
    expect(syncHandler).toHaveBeenCalledTimes(2);

    // Manual retryItem transitions failed -> queued
    let didRetry = false;
    await act(async () => {
      didRetry = await result.current.retryItem("msg-1");
    });
    expect(didRetry).toBe(true);
    expect(result.current.queue[0]?.status).toBe("queued");
    expect(result.current.queue[0]?.attempts).toBe(0);
    expect(result.current.queue[0]?.lastError).toBeUndefined();
    expect(result.current.pendingCount).toBe(1);
    expect(result.current.failedCount).toBe(0);

    // Flush 3 succeeds and clears queue
    await act(async () => {
      const res = await result.current.flushQueue();
      expect(res.successCount).toBe(1);
    });
    expect(result.current.queue).toHaveLength(0);

    // Terminal 4xx drop with retainFailed: true also retains as 'failed' until discardItem
    syncHandler.mockResolvedValueOnce({ status: "drop", reason: "HTTP 400" });
    await act(async () => {
      await result.current.enqueue({ id: "msg-400", text: "invalid" });
    });
    await act(async () => {
      await result.current.flushQueue();
    });
    expect(result.current.queue[0]?.status).toBe("failed");
    expect(result.current.queue[0]?.lastError).toBe("HTTP 400");

    await act(async () => {
      await result.current.discardItem("msg-400");
    });
    expect(result.current.queue).toHaveLength(0);
  });

  it("schedules automatic exponential backoff wake timers and cleans them up cleanly on unmount", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    const syncHandler = vi
      .fn()
      .mockResolvedValueOnce({ status: "retry" as const, error: "fail-1" }) // attempts 0 -> delay 1000
      .mockResolvedValueOnce({ status: "retry" as const, error: "fail-2" }) // attempts 1 -> delay 2000
      .mockResolvedValueOnce({ status: "retry" as const, error: "fail-3" }) // attempts 2 -> delay 3000 (capped)
      .mockResolvedValueOnce("ok" as const);

    const { result, unmount } = renderHook(() =>
      useOfflineQueue<{ id: string; payload: string }>({
        dbName: "backoff_timer_db",
        storeName: "backoff_timer_store",
        syncHandler,
        maxRetries: 5,
        baseBackoffMs: 1000,
        maxBackoffMs: 3000,
      })
    );

    await act(async () => {
      await result.current.enqueue({ id: "b-1", payload: "p" });
    });

    // Trigger 1st failure at t=0 -> nextRetryAt = 1000
    await act(async () => {
      await result.current.flushQueue();
    });
    expect(syncHandler).toHaveBeenCalledTimes(1);
    const t0 = Date.now();
    expect(result.current.queue[0]?.nextRetryAt).toBe(t0 + 1000);

    // At t=500 manual flush skips item because nextRetryAt > now
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      const skipped = await result.current.flushQueue();
      expect(skipped.skippedCount).toBe(1);
    });
    expect(syncHandler).toHaveBeenCalledTimes(1);

    // Advance remaining 500ms -> wake timer auto-fires flush #2 -> delay 2000ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(syncHandler).toHaveBeenCalledTimes(2);
    expect(result.current.queue[0]?.attempts).toBe(2);
    expect(result.current.queue[0]?.nextRetryAt).toBe(t0 + 1000 + 2000);

    // Advance 2000ms -> wake timer auto-fires flush #3 -> capped delay 3000ms (not 4000ms)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(syncHandler).toHaveBeenCalledTimes(3);
    expect(result.current.queue[0]?.attempts).toBe(3);
    expect(result.current.queue[0]?.nextRetryAt).toBe(t0 + 1000 + 2000 + 3000);

    // Unmount before 3rd timer fires -> timer MUST be cleaned up
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(syncHandler).toHaveBeenCalledTimes(3);
  });

  it("prevents in-flight discardItem from resurrecting an item when syncHandler later settles", async () => {
    const gate = createDeferred<"retry">();
    const syncHandler = vi.fn(() => gate.promise);

    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; text: string }>({
        dbName: "inflight_discard_db",
        storeName: "inflight_discard_store",
        syncHandler,
        retainFailed: true,
        maxRetries: 2,
      })
    );

    await act(async () => {
      await result.current.enqueue({ id: "mid-1", text: "sending-item" });
    });

    let flushPromise!: Promise<unknown>;
    act(() => {
      flushPromise = result.current.flushQueue();
    });

    await vi.waitFor(() => {
      expect(result.current.queue[0]?.status).toBe("sending");
    });

    // Discard while in-flight
    await act(async () => {
      await result.current.discardItem("mid-1");
    });
    expect(result.current.queue).toHaveLength(0);

    // Now in-flight syncHandler resolves with 'retry' -> MUST NOT resurrect
    await act(async () => {
      gate.resolve("retry");
      await flushPromise;
    });
    expect(result.current.queue).toHaveLength(0);
    expect(result.current.pendingCount).toBe(0);
    expect(result.current.failedCount).toBe(0);
  });

  it("isolates multi-scope storage across scope switches, clearScope, and clearAll (localStorage & IndexedDB)", async () => {
    const syncHandler = vi.fn(async () => "ok" as const);
    const { result, rerender } = renderHook(
      ({ scope }: { scope?: string }) =>
        useOfflineQueue<{ id: string; body: string }>({
          dbName: "multi_scope_db",
          storeName: "multi_scope_store",
          scope,
          syncHandler,
        }),
      { initialProps: { scope: "tenant-a" as string | undefined } }
    );

    await act(async () => {
      await result.current.enqueue({ id: "a-1", body: "alpha" });
    });
    expect(result.current.queue.map((x) => x.id)).toEqual(["a-1"]);
    expect(result.current.queue[0]?.scope).toBe("tenant-a");

    // Switch active scope to tenant-b -> immediately isolated, zero cross-tenant leak
    rerender({ scope: "tenant-b" });
    expect(result.current.queue).toEqual([]);

    await act(async () => {
      await result.current.enqueue({ id: "b-1", body: "beta" });
    });
    expect(result.current.queue.map((x) => x.id)).toEqual(["b-1"]);

    // clearScope('tenant-a') preserves tenant-b
    await act(async () => {
      await result.current.clearScope("tenant-a");
    });
    expect(result.current.queue.map((x) => x.id)).toEqual(["b-1"]);

    rerender({ scope: "tenant-a" });
    expect(result.current.queue).toEqual([]);

    // Enqueue in tenant-a again, then verify clearAll() wipes ALL scopes (e.g. sign-out)
    await act(async () => {
      await result.current.enqueue({ id: "a-2", body: "alpha-2" });
    });
    await act(async () => {
      await result.current.clearAll();
    });
    expect(result.current.queue).toEqual([]);

    rerender({ scope: "tenant-b" });
    expect(result.current.queue).toEqual([]);
  });

  it("supports IndexedDB retryItem, clearScope, and in-flight discard tombstone protection", async () => {
    const storedRecords = new Map<string, BaseQueuedMutation & { text: string }>();
    const originalIDB = window.indexedDB;
    Object.defineProperty(window, "indexedDB", {
      configurable: true,
      value: createMockIndexedDB(storedRecords),
    });

    try {
      const gate = createDeferred<{ status: "drop"; reason: string }>();
      let calls = 0;
      const syncHandler = vi.fn(async (item: BaseQueuedMutation & { text: string }) => {
        calls += 1;
        if (item.id === "idb-1" && calls === 1) {
          return { status: "drop" as const, reason: "HTTP 422" };
        }
        if (item.id === "idb-2") {
          return gate.promise;
        }
        return "ok" as const;
      });

      const { result } = renderHook(() =>
        useOfflineQueue<{ id: string; text: string }>({
          dbName: "idb_fsm_db",
          storeName: "idb_fsm_store",
          syncHandler,
          retainFailed: true,
        })
      );

      await act(async () => {
        await result.current.enqueue({ id: "idb-1", text: "one", scope: "s1" });
        await result.current.enqueue({ id: "idb-other", text: "keep", scope: "s2" });
      });

      // Flush idb-1 into failed state (idb-other succeeds)
      await act(async () => {
        await result.current.flushQueue();
      });
      expect(result.current.queue.find((x) => x.id === "idb-1")?.status).toBe("failed");

      // Retry via IndexedDB path
      await act(async () => {
        const ok = await result.current.retryItem("idb-1");
        expect(ok).toBe(true);
      });
      expect(result.current.queue.find((x) => x.id === "idb-1")?.status).toBe("queued");

      // clearScope('s1') via IndexedDB path
      await act(async () => {
        await result.current.enqueue({ id: "idb-keep", text: "stay", scope: "s2" });
        await result.current.clearScope("s1");
      });
      expect(storedRecords.has("idb-1")).toBe(false);
      expect(storedRecords.has("idb-keep")).toBe(true);

      // Mid-flight discard in IndexedDB must prevent retainFailed resurrection
      await act(async () => {
        await result.current.clearAll();
        await result.current.enqueue({ id: "idb-2", text: "midflight", scope: "s1" });
      });

      let flushPromise!: Promise<unknown>;
      act(() => {
        flushPromise = result.current.flushQueue();
      });
      await vi.waitFor(() => {
        expect(result.current.queue[0]?.status).toBe("sending");
      });

      await act(async () => {
        await result.current.discardItem("idb-2");
      });
      expect(storedRecords.has("idb-2")).toBe(false);

      await act(async () => {
        gate.resolve({ status: "drop", reason: "late 422" });
        await flushPromise;
      });
      expect(storedRecords.has("idb-2")).toBe(false);
      expect(result.current.queue).toHaveLength(0);
    } finally {
      Object.defineProperty(window, "indexedDB", {
        configurable: true,
        value: originalIDB,
      });
    }
  });
});

describe("@abeta.dev/core — createEphemeralBlobRegistry", () => {
  it("exports identically from root and ./utils and supports put/get/has/delete/clear/size/totalBytes", () => {
    expect(createEphemeralBlobRegistry).toBe(createEphemeralBlobRegistryFromUtils);

    const registry = createEphemeralBlobRegistry();
    const blob = new Blob(["hello"], { type: "text/plain" });
    const file = new File(["world!"], "note.txt", { type: "text/plain" });

    expect(registry.size()).toBe(0);
    expect(registry.totalBytes()).toBe(0);
    expect(registry.put("item-1", blob)).toBe(true);
    expect(registry.put("item-2", file)).toBe(true);

    expect(registry.size()).toBe(2);
    expect(registry.totalBytes()).toBe(blob.size + file.size);
    expect(registry.has("item-1")).toBe(true);
    expect(registry.get("item-1")).toBe(blob);
    expect(registry.get("item-2")).toBe(file);
    expect(registry.keys()).toEqual(["item-1", "item-2"]);

    expect(registry.delete("item-1")).toBe(true);
    expect(registry.delete("item-1")).toBe(false);
    expect(registry.size()).toBe(1);
    expect(registry.totalBytes()).toBe(file.size);

    registry.clear();
    expect(registry.size()).toBe(0);
    expect(registry.totalBytes()).toBe(0);
    expect(registry.get("item-2")).toBeUndefined();
  });

  it("evicts oldest entries FIFO when maxEntries or maxTotalBytes is exceeded and rejects oversized single blobs", () => {
    const evictions: Array<{ id: string; reason: string; sizeDuringCallback: number }> = [];
    const registry = createEphemeralBlobRegistry({
      maxEntries: 3,
      maxTotalBytes: 10,
      onEvict: (id, _blob, reason) => {
        evictions.push({ id, reason, sizeDuringCallback: registry.size() });
      },
    });

    const b4 = new Blob(["1234"]); // 4 bytes
    const b4b = new Blob(["5678"]); // 4 bytes
    const b2 = new Blob(["90"]); // 2 bytes
    const b3 = new Blob(["abc"]); // 3 bytes
    const bOversized = new Blob(["0123456789X"]); // 11 bytes > 10

    expect(registry.put("k1", b4)).toBe(true);
    expect(registry.put("k2", b4b)).toBe(true);
    expect(registry.put("k3", b2)).toBe(true);
    expect(registry.size()).toBe(3);
    expect(registry.totalBytes()).toBe(10);

    // Oversized blob rejected without evicting existing entries or corrupting k1
    expect(registry.put("k-big", bOversized)).toBe(false);
    expect(registry.put("k1", bOversized)).toBe(false);
    expect(registry.size()).toBe(3);
    expect(registry.get("k1")).toBe(b4);

    // Inserting k4 triggers maxEntries eviction of k1 (4 bytes freed -> 6 + 3 = 9 <= 10)
    expect(registry.put("k4", b3)).toBe(true);
    expect(registry.has("k1")).toBe(false);
    expect(registry.keys()).toEqual(["k2", "k3", "k4"]);
    expect(registry.totalBytes()).toBe(9);
    expect(evictions[0]).toEqual({ id: "k1", reason: "max_entries", sizeDuringCallback: 3 });

    // Replacing existing k2 with 4 bytes does NOT evict k3/k4 (moves k2 to tail)
    expect(registry.put("k2", new Blob(["wxyz"]))).toBe(true);
    expect(registry.keys()).toEqual(["k3", "k4", "k2"]);
    expect(registry.totalBytes()).toBe(9);

    // Inserting 7-byte blob under 10-byte cap evicts k3 (2B) and k4 (3B) via max_total_bytes (leaving 4B -> still > 10 so evicts k2 too!)
    const b7 = new Blob(["1234567"]);
    expect(registry.put("k5", b7)).toBe(true);
    expect(registry.keys()).toEqual(["k5"]);
    expect(registry.totalBytes()).toBe(7);
    expect(evictions.some((e) => e.reason === "max_total_bytes")).toBe(true);
  });

  it("handles invalid IDs, invalid blobs, zero-byte caps, and pairs cleanly with JSON-persisted offline retry queue", async () => {
    const zeroCap = createEphemeralBlobRegistry({ maxEntries: Number.NaN, maxTotalBytes: 0 });
    expect(zeroCap.put("", new Blob([]))).toBe(false);
    expect(zeroCap.put("bad", null as unknown as Blob)).toBe(false);
    expect(zeroCap.put("empty-ok", new Blob([]))).toBe(true);
    expect(zeroCap.put("one-byte", new Blob(["a"]))).toBe(false);

    // Pair JSON-serializable metadata queue with ephemeral binary attachment registry
    const storage = createMemoryStorage();
    const blobs = createEphemeralBlobRegistry<File>({ maxEntries: 10, maxTotalBytes: 1024 });
    const queue = createOfflineRetryQueue<{ filename: string }>({
      storageKey: "upload_meta_q",
      storage,
      retainFailed: true,
      maxRetries: 2,
    });

    const uploadFile = new File(["binary-content"], "receipt.pdf", { type: "application/pdf" });
    const entryId = "upload-42";
    blobs.put(entryId, uploadFile);
    const persisted = queue.enqueue({ filename: uploadFile.name }, { id: entryId });
    expect(persisted.persisted).toBe(true);

    let uploadedBytes = 0;
    const res = await queue.flush(async (entry) => {
      const attachment = blobs.get(entry.id);
      if (!attachment) return { status: "drop", reason: "Attachment expired from session" };
      uploadedBytes = attachment.size;
      blobs.delete(entry.id);
      return "ok";
    });
    expect(res.succeeded).toBe(1);
    expect(uploadedBytes).toBe(uploadFile.size);
    expect(blobs.size()).toBe(0);
  });

  it("isolates throwing onEvict callbacks so all evicted entries are notified and put succeeds", () => {
    const notified: string[] = [];
    const registry = createEphemeralBlobRegistry({
      maxEntries: 5,
      maxTotalBytes: 8,
      onEvict: (id) => {
        notified.push(id);
        if (id === "b1") throw new Error("Simulated revoke error");
      },
    });
    expect(registry.put("b1", new Blob(["1234"]))).toBe(true);
    expect(registry.put("b2", new Blob(["5678"]))).toBe(true);
    expect(registry.put("b3", new Blob(["1234567"]))).toBe(true);
    expect(notified).toEqual(["b1", "b2"]);
    expect(registry.keys()).toEqual(["b3"]);
  });
});

describe("@abeta.dev/core — Adversarial Regression Guards (Epoch, Cross-Tenant, Stale Snapshot, Overflow)", () => {
  it("never infinite-replays entries written after clearScope/discardItem (strict > tombstone epoch) and blocks cross-tenant in-flight tombstoning", async () => {
    const storage = createMemoryStorage();
    const qA = createOfflineRetryQueue<{ tag: string }>({
      storageKey: "cross_tab_q",
      storage,
      scope: "tenant-a",
      maxBackoffMs: -50, // negative cap falls back to default instead of disabling backoff
      baseBackoffMs: 1000,
    });
    const qB = createOfflineRetryQueue<{ tag: string }>({
      storageKey: "cross_tab_q",
      storage,
      scope: "tenant-b",
    });

    // Overflow guard: huge baseBackoffMs with Infinity maxBackoffMs stays finite
    expect(Number.isFinite(computeOfflineBackoffMs(50, 1e308, Number.POSITIVE_INFINITY))).toBe(true);

    // 1. qA clears tenant-a (mutationEpoch = 1, scopeClearEpochs['tenant-a'] = 1)
    qA.clearScope("tenant-a");
    // Another tab writes a fresh entry into tenant-a directly to shared storage
    const qAOtherTab = createOfflineRetryQueue<{ tag: string }>({
      storageKey: "cross_tab_q",
      storage,
      scope: "tenant-a",
    });
    qAOtherTab.enqueue({ tag: "fresh-after-clear" }, { id: "new-1" });

    // qA flushes -> MUST succeed once and remove new-1 (NOT get blocked by pre-existing epoch 1!)
    const proc = vi.fn(async () => "ok" as const);
    const res1 = await qA.flush(proc);
    expect(res1.succeeded).toBe(1);
    expect(qA.list()).toHaveLength(0);
    const res2 = await qA.flush(proc);
    expect(res2.succeeded).toBe(0);
    expect(proc).toHaveBeenCalledTimes(1);

    // 2. Cross-tenant discardItem during tenant-a's in-flight flush MUST NOT cancel tenant-a's settlement
    const shared = createOfflineRetryQueue<{ tag: string }>({
      storageKey: "cross_tenant_inflight_q",
      storage,
      scope: "tenant-b",
    });
    shared.enqueue({ tag: "a-item" }, { id: "shared-id", scope: "tenant-a" });
    const gate = createDeferred<"ok">();
    let inFlight = false;
    const flushA = shared.flush(
      async () => {
        inFlight = true;
        return gate.promise;
      },
      { scope: "tenant-a" }
    );
    await vi.waitFor(() => expect(inFlight).toBe(true));

    // tenant-b (defaultScope) tries to discard tenant-a's in-flight item -> MUST be ignored!
    shared.discardItem("shared-id");
    gate.resolve("ok");
    const flushARes = await flushA;
    expect(flushARes.succeeded).toBe(1);
    expect(shared.list("tenant-a")).toHaveLength(0);

    // 3. Negative maxBackoffMs falls back to default positive cap (backoff remains active)
    qA.enqueue({ tag: "retry-me" }, { id: "neg-cap" });
    const retryRes = await qA.flush(async () => "retry");
    expect(retryRes.retried).toBe(1);
    expect(qA.list()[0]?.nextRetryAt).toBeDefined();
    expect(qB.list()).toHaveLength(0);
  });

  it("re-reads live entry state during multi-item flush so mid-flush retryItem applies immediately", async () => {
    let clock = 10_000;
    const storage = createMemoryStorage();
    const queue = createOfflineRetryQueue<{ n: number }>({
      storageKey: "live_flush_q",
      storage,
      retainFailed: true,
      maxRetries: 2,
      baseBackoffMs: 5000,
      now: () => clock,
    });
    queue.enqueue({ n: 1 }, { id: "first" });
    queue.enqueue({ n: 2 }, { id: "second", nextRetryAt: 50_000 });

    const gate = createDeferred<"ok">();
    const seen: Array<{ id: string; attempts: number }> = [];
    const flushP = queue.flush(async (entry) => {
      seen.push({ id: entry.id, attempts: entry.attempts });
      if (entry.id === "first") return gate.promise;
      return "ok";
    });

    await vi.waitFor(() => expect(seen).toHaveLength(1));
    // While 'first' is in-flight, user clicks retryItem('second'), clearing nextRetryAt!
    queue.retryItem("second");
    gate.resolve("ok");
    const res = await flushP;
    expect(res.succeeded).toBe(2);
    expect(seen.map((s) => s.id)).toEqual(["first", "second"]);
    clock += 100;
  });

  it("useOfflineQueue never resurrects evicted items and suppresses onItemFailed when superseded during flight", async () => {
    const onItemFailed = vi.fn();
    const gate = createDeferred<{ status: "drop"; reason: string }>();
    const syncHandler = vi.fn(async (item: BaseQueuedMutation & { v: number }) => {
      if (item.v === 1) return gate.promise;
      return "ok" as const;
    });

    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; v: number }>({
        dbName: "no_resurrect_db",
        storeName: "no_resurrect_store",
        syncHandler,
        retainFailed: true,
        maxItems: 1,
        onItemFailed,
      })
    );

    await act(async () => {
      await result.current.enqueue({ id: "old-1", v: 1 });
    });

    let flushPromise!: Promise<unknown>;
    act(() => {
      flushPromise = result.current.flushQueue();
    });
    await vi.waitFor(() => expect(result.current.queue[0]?.status).toBe("sending"));

    // Enqueue a newer item while maxItems=1 -> evicts old-1 cleanly
    await act(async () => {
      await result.current.enqueue({ id: "new-2", v: 2 });
    });
    expect(result.current.queue.map((q) => q.id)).toEqual(["new-2"]);

    // Old flight now settles with terminal drop -> MUST NOT resurrect old-1 or fire onItemFailed!
    await act(async () => {
      gate.resolve({ status: "drop", reason: "HTTP 422" });
      await flushPromise;
    });
    expect(result.current.queue.map((q) => q.id)).toEqual(["new-2"]);
    expect(onItemFailed).not.toHaveBeenCalled();
  });

  it("supports zero-argument and omitted-storageKey defensive defaults without crashing", async () => {
    const defaultQueue = createOfflineRetryQueue<{ op: string }>();
    defaultQueue.clearAll();
    const enqueued = defaultQueue.enqueue({ op: "ping" }, { id: "def-1" });
    expect(enqueued.entries).toHaveLength(1);
    expect(enqueued.entries[0]?.payload).toEqual({ op: "ping" });
    const flushed = await defaultQueue.flush(async () => "ok");
    expect(flushed.succeeded).toBe(1);
    expect(defaultQueue.list()).toHaveLength(0);
    defaultQueue.clearAll();

    // Runtime null/undefined defensive fallback (e.g. untyped JS callers)
    const nullishQueue = createOfflineRetryQueue<{ n: number }>(
      null as unknown as Parameters<typeof createOfflineRetryQueue<{ n: number }>>[0]
    );
    nullishQueue.clearAll();
    nullishQueue.enqueue({ n: 42 }, { id: "nullish-1" });
    expect(nullishQueue.list()).toHaveLength(1);
    nullishQueue.clearAll();

    // Blank storageKey falls back to default key rather than writing under an empty key
    const storage = createMemoryStorage();
    const blankKeyQueue = createOfflineRetryQueue<{ n: number }>({
      storageKey: "   ",
      storage,
    });
    blankKeyQueue.enqueue({ n: 7 }, { id: "blank-1" });
    expect(storage.getItem("   ")).toBeNull();
    expect(storage.getItem("abeta_offline_retry_queue")).toContain("blank-1");

    // In-memory mode with storage: null works without supplying storageKey
    const memQueue = createOfflineRetryQueue<{ tag: string }>({ storage: null });
    const memRes = memQueue.enqueue({ tag: "mem" }, { id: "mem-1" });
    expect(memRes.persisted).toBe(false);
    expect(memQueue.list().map((e) => e.id)).toEqual(["mem-1"]);

    // Explicit undefined options + unparameterized <T = unknown> inference
    const inferredUnknownQueue = createOfflineRetryQueue(undefined);
    inferredUnknownQueue.clearAll();
    const inferredRes = inferredUnknownQueue.enqueue("raw-payload", { id: "unk-1" });
    expect(inferredRes.entries[0]?.payload).toBe("raw-payload");
    inferredUnknownQueue.clearAll();

    // SSR fallback: undefined or partial-stub globalThis.localStorage (e.g. Node 22/25 without --localstorage-file)
    // falls back cleanly to in-memory mode with persisted: false and zero spurious onStorageError callbacks.
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    try {
      for (const ssrStub of [undefined, {} as unknown as Storage]) {
        Object.defineProperty(globalThis, "localStorage", {
          configurable: true,
          writable: true,
          value: ssrStub,
        });
        const onStorageError = vi.fn();
        const ssrQueue = createOfflineRetryQueue<{ step: number }>({ onStorageError });
        const res = ssrQueue.enqueue({ step: 1 }, { id: "ssr-1" });
        expect(res.persisted).toBe(false);
        expect(res.error).toBeUndefined();
        expect(onStorageError).not.toHaveBeenCalled();
        expect(ssrQueue.list().map((e) => e.id)).toEqual(["ssr-1"]);
      }
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "localStorage", originalDescriptor);
      }
    }
  });
});
