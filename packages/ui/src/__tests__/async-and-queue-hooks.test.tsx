import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, act, waitFor, screen } from "@testing-library/react";
import {
  useKeyedAsyncResource,
  useMutationAction,
  useOfflineQueue,
  useFocusTrap,
  useDebounce,
  useLocalStorage,
  useClickBackpressure,
  useIsMobile,
  usePlatform,
  usePWAInstall,
} from "../hooks/index";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("@abeta.dev/ui/hooks barrel", () => {
  it("exports all 10 pure hooks cleanly", () => {
    expect(typeof useFocusTrap).toBe("function");
    expect(typeof useKeyedAsyncResource).toBe("function");
    expect(typeof useMutationAction).toBe("function");
    expect(typeof useOfflineQueue).toBe("function");
    expect(typeof usePWAInstall).toBe("function");
    expect(typeof useClickBackpressure).toBe("function");
    expect(typeof useDebounce).toBe("function");
    expect(typeof useLocalStorage).toBe("function");
    expect(typeof useIsMobile).toBe("function");
    expect(typeof usePlatform).toBe("function");
  });
});

describe("useKeyedAsyncResource", () => {
  it("synchronously hides stale data on key change, aborts prior request, and drops late responses", async () => {
    const reqA = createDeferred<string>();
    const reqB = createDeferred<string>();
    const signals = new Map<string, AbortSignal>();

    const fetcher = vi.fn((key: string, signal: AbortSignal) => {
      signals.set(key, signal);
      return key === "entity-a" ? reqA.promise : reqB.promise;
    });

    const { result, rerender } = renderHook(
      ({ key }: { key: string }) =>
        useKeyedAsyncResource(key, (signal) => fetcher(key, signal)),
      { initialProps: { key: "entity-a" } }
    );

    expect(result.current.isLoading).toBe(true);
    expect(result.current.data).toBeUndefined();

    await act(async () => {
      reqA.resolve("Payload A");
      await reqA.promise;
    });

    expect(result.current.data).toBe("Payload A");
    expect(result.current.resolvedKey).toBe("entity-a");
    expect(result.current.isLoading).toBe(false);

    // Switch key from entity-a -> entity-b
    rerender({ key: "entity-b" });

    // Synchronously hidden on first render of entity-b (zero stale entity-a flash)
    expect(result.current.data).toBeUndefined();
    expect(result.current.resolvedKey).toBeNull();
    expect(result.current.isLoading).toBe(true);
    expect(signals.get("entity-a")?.aborted).toBe(true);

    // Start another overlapping request C while B is still pending, then resolve B late
    const reqC = createDeferred<string>();
    fetcher.mockImplementationOnce((_k, signal) => {
      signals.set("entity-c", signal);
      return reqC.promise;
    });
    rerender({ key: "entity-c" });
    expect(signals.get("entity-b")?.aborted).toBe(true);

    await act(async () => {
      reqB.resolve("Stale Payload B");
      await Promise.resolve();
    });
    // Stale B MUST be dropped by monotonic requestSeqRef
    expect(result.current.data).toBeUndefined();

    await act(async () => {
      reqC.resolve("Fresh Payload C");
      await reqC.promise;
    });
    expect(result.current.data).toBe("Fresh Payload C");
    expect(result.current.resolvedKey).toBe("entity-c");
    expect(result.current.isLoading).toBe(false);
  });

  it("suppresses AbortError rejections without setting error or invoking onError", async () => {
    const onError = vi.fn();
    const fetcher = vi.fn(
      (signal: AbortSignal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );

    const { result, rerender } = renderHook(
      ({ key }: { key: string | null }) =>
        useKeyedAsyncResource(key, fetcher, { onError }),
      { initialProps: { key: "k1" as string | null } }
    );

    rerender({ key: null });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.error).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps initialData StrictMode-safe without redundant mount fetches and supports refetch", async () => {
    const fetcher = vi.fn(async () => "Refetched Value");

    function Harness() {
      const resource = useKeyedAsyncResource("doc-1", fetcher, {
        initialData: "Hydrated Initial",
      });
      return (
        <div>
          <span data-testid="val">{resource.data}</span>
          <button type="button" onClick={resource.refetch}>
            Refetch
          </button>
        </div>
      );
    }

    render(
      <React.StrictMode>
        <Harness />
      </React.StrictMode>
    );

    expect(screen.getByTestId("val")).toHaveTextContent("Hydrated Initial");
    expect(fetcher).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByRole("button", { name: "Refetch" }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId("val")).toHaveTextContent("Refetched Value");
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("preserves truthful resolvedKey when keepPreviousData is true and does not re-fetch on toggle", async () => {
    const reqA = createDeferred<string>();
    const reqB = createDeferred<string>();
    const fetcher = vi.fn((key: string, _signal: AbortSignal) =>
      key === "entity-a" ? reqA.promise : reqB.promise
    );

    const { result, rerender } = renderHook(
      ({ key, keepPreviousData }: { key: string; keepPreviousData: boolean }) =>
        useKeyedAsyncResource(key, (signal) => fetcher(key, signal), { keepPreviousData }),
      { initialProps: { key: "entity-a", keepPreviousData: true } }
    );

    await act(async () => {
      reqA.resolve("Data A");
      await reqA.promise;
    });
    expect(result.current.data).toBe("Data A");
    expect(result.current.resolvedKey).toBe("entity-a");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Toggling keepPreviousData must NOT re-fetch the same key
    rerender({ key: "entity-a", keepPreviousData: false });
    rerender({ key: "entity-a", keepPreviousData: true });
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Switching to entity-b keeps Data A visible, but resolvedKey stays "entity-a" (never lies!)
    rerender({ key: "entity-b", keepPreviousData: true });
    expect(result.current.data).toBe("Data A");
    expect(result.current.resolvedKey).toBe("entity-a");
    expect(result.current.isRefreshing).toBe(true);

    // Even if entity-b fails, resolvedKey still truthfully reflects "entity-a"
    await act(async () => {
      reqB.reject(new Error("Entity B failed"));
      await Promise.resolve();
    });
    expect(result.current.error?.message).toBe("Entity B failed");
    expect(result.current.data).toBe("Data A");
    expect(result.current.resolvedKey).toBe("entity-a");
  });
});

describe("useMutationAction", () => {
  it("enforces synchronous inFlightRef double-submit lock and tracks per-row busyId", async () => {
    const deferred = createDeferred<string>();
    const action = vi.fn((_id: string) => deferred.promise);

    const { result } = renderHook(() =>
      useMutationAction(action, {
        getBusyId: (id) => id,
      })
    );

    let firstPromise: Promise<string | undefined>;
    let secondResult: string | undefined;

    await act(async () => {
      firstPromise = result.current.execute("row-42");
      // Immediate second call before React re-renders MUST be blocked synchronously
      secondResult = await result.current.execute("row-42");
    });

    expect(action).toHaveBeenCalledTimes(1);
    expect(secondResult).toBeUndefined();
    expect(result.current.isPending).toBe(true);
    expect(result.current.busyId).toBe("row-42");
    expect(result.current.isBusyId("row-42")).toBe(true);
    expect(result.current.isBusyId("row-99")).toBe(false);

    await act(async () => {
      deferred.resolve("saved");
      await firstPromise!;
    });

    expect(result.current.isPending).toBe(false);
    expect(result.current.busyId).toBeNull();
    expect(result.current.data).toBe("saved");
  });

  it("guards unmount cleanly and supports executeForId and error reset", async () => {
    const deferred = createDeferred<string>();
    const onSuccess = vi.fn();
    const onSettled = vi.fn();

    const { result, unmount } = renderHook(() =>
      useMutationAction(() => deferred.promise, { onSuccess, onSettled })
    );

    act(() => {
      void result.current.executeForId("item-7");
    });
    expect(result.current.busyId).toBe("item-7");

    unmount();

    await act(async () => {
      deferred.resolve("late");
      await deferred.promise;
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it("captures errors and allows reset", async () => {
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useMutationAction(async () => {
        throw new Error("Validation failed");
      }, { onError })
    );

    await act(async () => {
      await result.current.execute();
    });

    expect(result.current.error?.message).toBe("Validation failed");
    expect(onError).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.reset();
    });
    expect(result.current.error).toBeNull();
  });

  it("releases inFlightRef lock even if getBusyId throws synchronously", async () => {
    let shouldThrowBusyId = true;
    const action = vi.fn(async (id: string) => `ok:${id}`);
    const { result } = renderHook(() =>
      useMutationAction(action, {
        getBusyId: (id) => {
          if (shouldThrowBusyId) throw new Error("Busy ID failure");
          return id;
        },
      })
    );

    await act(async () => {
      await result.current.execute("row-1");
    });
    expect(result.current.error?.message).toBe("Busy ID failure");
    expect(result.current.isPending).toBe(false);

    // Subsequent execution must NOT be deadlocked
    shouldThrowBusyId = false;
    await act(async () => {
      const res = await result.current.execute("row-2");
      expect(res).toBe("ok:row-2");
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe("ok:row-2");
  });
});

describe("useOfflineQueue (v0.24.0 upgrades)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("drops 4xx / 'drop' immediately while retrying 5xx / 'retry', deduplicates, and caps maxItems", async () => {
    const onItemDropped = vi.fn();
    const syncHandler = vi.fn(async (item: { id: string; op: string }) => {
      if (item.op === "client-422") return { status: "drop" as const, reason: "HTTP 422" };
      if (item.op === "throw-400") throw Object.assign(new Error("Bad Request"), { status: 400 });
      if (item.op === "server-503") return "retry" as const;
      return "ok" as const;
    });

    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; op: string; entity: string }>({
        dbName: "v024_upgrade_db",
        storeName: "v024_upgrade_store",
        syncHandler,
        maxRetries: 3,
        maxItems: 3,
        dedupeKey: (item) => item.entity,
        onItemDropped,
      })
    );

    await act(async () => {
      await result.current.enqueue({ id: "1", op: "old", entity: "ent-a", timestamp: 100 });
      await result.current.enqueue({ id: "2", op: "client-422", entity: "ent-a", timestamp: 200 }); // replaces id "1"
      await result.current.enqueue({ id: "3", op: "throw-400", entity: "ent-b", timestamp: 300 });
      await result.current.enqueue({ id: "4", op: "server-503", entity: "ent-c", timestamp: 400 });
      await result.current.enqueue({ id: "5", op: "ok", entity: "ent-d", timestamp: 500 }); // evicts oldest ("2") due to maxItems=3
    });

    expect(result.current.queue.map((x) => x.id)).toEqual(["3", "4", "5"]);
    expect(onItemDropped).toHaveBeenCalledWith(
      expect.objectContaining({ id: "2" }),
      "max_items"
    );

    await act(async () => {
      const stats = await result.current.flushQueue();
      expect(stats.successCount).toBe(1);
      expect(stats.droppedCount).toBe(1); // id "3" threw 400 -> dropped immediately
      expect(stats.retriedCount).toBe(1); // id "4" returned 'retry'
      expect(stats.failedCount).toBe(2);
    });

    expect(result.current.pendingCount).toBe(1);
    expect(result.current.queue[0]?.id).toBe("4");
    expect(result.current.queue[0]?.retryCount).toBe(1);
  });

  it("surfaces QuotaExceededError via storageError and onStorageError without throwing", async () => {
    const onStorageError = vi.fn();
    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; text: string }>({
        dbName: "v024_quota_db",
        storeName: "v024_quota_store",
        onStorageError,
      })
    );

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    });

    await act(async () => {
      await result.current.enqueue({ id: "big-1", text: "payload" });
    });

    expect(result.current.storageError).toBeInstanceOf(Error);
    expect(onStorageError).toHaveBeenCalledTimes(1);
    expect(result.current.pendingCount).toBe(1);

    setItemSpy.mockRestore();
  });

  it("flushes in-memory items when localStorage hits QuotaExceededError and never deadlocks isSyncing", async () => {
    const syncHandler = vi.fn(async () => "ok" as const);
    const { result } = renderHook(() =>
      useOfflineQueue<{ id: string; text: string }>({
        dbName: "v024_quota_flush_db",
        storeName: "v024_quota_flush_store",
        syncHandler,
      })
    );

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    });

    await act(async () => {
      await result.current.enqueue({ id: "mem-1", text: "in-memory" });
    });
    expect(result.current.pendingCount).toBe(1);

    await act(async () => {
      const stats = await result.current.flushQueue();
      expect(stats.successCount).toBe(1);
    });
    expect(syncHandler).toHaveBeenCalledWith(expect.objectContaining({ id: "mem-1" }));
    expect(result.current.pendingCount).toBe(0);
    expect(result.current.isSyncing).toBe(false);

    setItemSpy.mockRestore();
  });
});
