import { describe, it, expect, vi, afterEach } from "vitest";
import {
  parseCacheEpochHeader,
  createLiveCacheInvalidator,
  createVersionCacheEvictor,
  type CacheStorageLike,
  type LiveCacheFetchLike,
  type LiveCacheInvalidationEvent,
  type LiveCacheVisibilityDocumentLike,
  type VersionCacheStorageLike,
} from "../utils";

function createMemoryStorage(): VersionCacheStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    keys: () => Array.from(map.keys()),
  };
}

function createMockDocument(initialState: "visible" | "hidden" = "visible"): {
  doc: LiveCacheVisibilityDocumentLike;
  setVisibility: (state: "visible" | "hidden") => void;
  dispatchVisibilityChange: () => void;
  listenerCount: () => number;
} {
  let state: "visible" | "hidden" = initialState;
  const listeners = new Set<() => void>();
  const doc: LiveCacheVisibilityDocumentLike = {
    get visibilityState() {
      return state;
    },
    get hidden() {
      return state === "hidden";
    },
    addEventListener: (_type, fn) => {
      listeners.add(fn);
    },
    removeEventListener: (_type, fn) => {
      listeners.delete(fn);
    },
  };
  return {
    doc,
    setVisibility: (next) => {
      state = next;
    },
    dispatchVisibilityChange: () => {
      for (const fn of Array.from(listeners)) fn();
    },
    listenerCount: () => listeners.size,
  };
}

describe("parseCacheEpochHeader & createLiveCacheInvalidator", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("parseCacheEpochHeader", () => {
    it("strictly parses valid g:<uint>:u:<uint> header values", () => {
      expect(parseCacheEpochHeader("g:0:u:0")).toEqual({ global: 0, user: 0 });
      expect(parseCacheEpochHeader("g:1:u:2")).toEqual({ global: 1, user: 2 });
      expect(parseCacheEpochHeader("  g:42:u:108  ")).toEqual({ global: 42, user: 108 });
      expect(parseCacheEpochHeader("\tg:7:u:9\t")).toEqual({ global: 7, user: 9 });
      expect(parseCacheEpochHeader(`g:${Number.MAX_SAFE_INTEGER}:u:0`)).toEqual({
        global: Number.MAX_SAFE_INTEGER,
        user: 0,
      });
    });

    it("rejects malformed, partial, negative, overflow, and control-character inputs", () => {
      const invalidInputs: Array<string | null | undefined> = [
        null,
        undefined,
        "",
        "   ",
        "g:1",
        "u:1",
        "g:1:u:",
        "g::u:1",
        "g:-1:u:0",
        "g:1:u:-2",
        "g:+1:u:2",
        "g:1.5:u:2",
        "g:1:u:2:x:3",
        "G:1:U:2",
        "g: 1:u:2",
        "g:abc:u:0",
        "g:1:u:2\r\nX-Injected: 1",
        "g:1:u:2\r\n",
        "g:1:u:2\0",
        "g:99999999999999999999:u:0",
        "g:0:u:9007199254740992",
        `g:${"1".repeat(80)}:u:0`,
      ];
      for (const raw of invalidInputs) {
        expect(parseCacheEpochHeader(raw)).toBeNull();
      }
    });
  });

  describe("epoch tracking & VersionCacheEvictor composition", () => {
    it("seeds baseline on first header and invalidates when global or user epoch advances", async () => {
      const events: LiveCacheInvalidationEvent[] = [];
      const storage = createMemoryStorage();
      storage.setItem("app:cache:feed", "stale");
      const cacheNames = new Set(["app-api-v1", "unrelated"]);
      const caches: CacheStorageLike = {
        keys: async () => Array.from(cacheNames),
        delete: async (name) => cacheNames.delete(name),
      };
      const evictor = createVersionCacheEvictor({
        appVersion: "1.0.0",
        storage,
        caches,
        cachePrefixes: ["app-"],
        storageKeyPrefixes: ["app:cache:"],
      });
      const evictSpy = vi.spyOn(evictor, "evictNow");

      const invalidator = createLiveCacheInvalidator({
        evictor,
        onInvalidate: (event) => {
          events.push(event);
        },
      });

      // Baseline observation does not trigger invalidation
      expect(invalidator.observeHeader("g:1:u:5")).toBeNull();
      expect(invalidator.getLastEpoch()).toEqual({ global: 1, user: 5 });
      expect(events).toHaveLength(0);
      expect(evictSpy).not.toHaveBeenCalled();

      // Identical or stale out-of-order response does not invalidate or roll back
      expect(invalidator.observeHeader("g:1:u:5")).toBeNull();
      expect(invalidator.observeHeader("g:0:u:2")).toBeNull();
      expect(invalidator.getLastEpoch()).toEqual({ global: 1, user: 5 });

      // User epoch advance
      const userEvent = invalidator.observeHeader("g:1:u:6");
      expect(userEvent).toEqual({
        reason: "user_epoch",
        previous: { global: 1, user: 5 },
        next: { global: 1, user: 6 },
      });
      expect(evictSpy).toHaveBeenCalledTimes(1);

      // Wait for composed evictor flush to settle
      await vi.waitFor(() => {
        expect(cacheNames.has("app-api-v1")).toBe(false);
      });
      expect(cacheNames.has("unrelated")).toBe(true);
      expect(storage.getItem("app:cache:feed")).toBeNull();

      // Global epoch advance (and simultaneous user advance reports global_epoch once)
      const globalEvent = invalidator.observeHeader("g:2:u:8");
      expect(globalEvent).toEqual({
        reason: "global_epoch",
        previous: { global: 1, user: 6 },
        next: { global: 2, user: 8 },
      });
      expect(events).toHaveLength(2);
      expect(evictSpy).toHaveBeenCalledTimes(2);
    });

    it("reads configurable response headers, supports seedEpoch/resetUserEpoch/storage persistence, and isolates callback failures", () => {
      const storage = createMemoryStorage();
      const first = createLiveCacheInvalidator({
        headerName: "X-Custom-Epoch",
        storage,
        onInvalidate: () => {
          throw new Error("listener boom");
        },
      });

      const response = {
        headers: new Headers({ "X-Custom-Epoch": "g:3:u:4" }),
      };
      expect(first.observeResponse(response)).toBeNull();
      expect(first.getLastEpoch()).toEqual({ global: 3, user: 4 });

      // New instance hydrates persisted epochs from storage
      const hydratedEvents: LiveCacheInvalidationEvent[] = [];
      const second = createLiveCacheInvalidator({
        headerName: "X-Custom-Epoch",
        storage,
        onInvalidate: (ev) => {
          hydratedEvents.push(ev);
        },
      });
      expect(second.getLastEpoch()).toEqual({ global: 3, user: 4 });

      // Seed local global epoch so admin tab does not self-invalidate
      second.seedEpoch({ global: 4 });
      expect(second.observeHeader("g:4:u:4")).toBeNull();

      // Reset user epoch on sign-out preserves global epoch while letting next user start lower
      second.resetUserEpoch();
      expect(second.getLastEpoch()).toBeNull();
      expect(second.observeHeader("g:4:u:1")).toBeNull();
      expect(second.getLastEpoch()).toEqual({ global: 4, user: 1 });

      // Full reset clears stored keys
      second.reset();
      expect(second.getLastEpoch()).toBeNull();
      expect(storage.map.size).toBe(0);

      // Null or throwing response headers fail safely
      expect(second.observeResponse(null)).toBeNull();
      expect(
        second.observeResponse({
          headers: {
            get: () => {
              throw new Error("header access failed");
            },
          },
        })
      ).toBeNull();
      expect(hydratedEvents).toHaveLength(0);
    });
  });

  describe("deploy version polling & visibilitychange deadband", () => {
    it("polls /version.json on visibilitychange with 60s deadband, triggers deploy_version invalidation, and cleans up on dispose", async () => {
      let nowMs = 100_000;
      let remoteVersion = "2026.12.22-a";
      const fetchMock = vi.fn<LiveCacheFetchLike>(async () => ({
        ok: true,
        json: async () => ({ version: remoteVersion }),
      }));
      const evictNow = vi.fn(async () => ({
        evicted: true,
        previousVersion: "2026.12.22-a",
        currentVersion: remoteVersion,
        deletedCaches: [],
        deletedStorageKeys: [],
        unregisteredWorkers: 0,
        reason: "version_changed" as const,
      }));
      const events: LiveCacheInvalidationEvent[] = [];
      const { doc, setVisibility, dispatchVisibilityChange, listenerCount } = createMockDocument("visible");

      const invalidator = createLiveCacheInvalidator({
        currentVersion: "2026.12.22-a",
        fetch: fetchMock,
        document: doc,
        now: () => nowMs,
        minCheckIntervalMs: 60_000,
        evictor: { evictNow },
        onInvalidate: (ev) => {
          events.push(ev);
        },
      });

      // Idempotent start attaches exactly one visibilitychange listener
      invalidator.startDeployPoll();
      invalidator.startDeployPoll();
      expect(listenerCount()).toBe(1);

      // Hidden tab does not poll
      setVisibility("hidden");
      dispatchVisibilityChange();
      expect(fetchMock).not.toHaveBeenCalled();

      // Returning visible polls once (same version -> no invalidation)
      setVisibility("visible");
      dispatchVisibilityChange();
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
      // Let in-flight check promise settle completely
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(fetchMock).toHaveBeenCalledWith("/version.json", {
        cache: "no-store",
        signal: expect.any(AbortSignal),
      });
      expect(events).toHaveLength(0);

      // Within 60s deadband (including small backward clock skew) -> throttled
      nowMs += 30_000;
      remoteVersion = "2026.12.22-b";
      dispatchVisibilityChange();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      nowMs = 95_000;
      expect(await invalidator.checkDeployVersion()).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Past 60s deadband -> detects new deploy version and triggers invalidation + evictor
      nowMs = 161_000;
      const ev = await invalidator.checkDeployVersion();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(ev).toEqual({
        reason: "deploy_version",
        previous: "2026.12.22-a",
        next: "2026.12.22-b",
      });
      expect(evictNow).toHaveBeenCalledWith("2026.12.22-b");
      expect(invalidator.getCurrentDeployVersion()).toBe("2026.12.22-b");
      expect(events).toEqual([ev]);

      // Force bypasses deadband
      remoteVersion = "2026.12.22-c";
      const forced = await invalidator.checkDeployVersion({ force: true });
      expect(forced?.next).toBe("2026.12.22-c");

      // Dispose removes listener and suppresses future checks and epoch observations
      invalidator.dispose();
      expect(listenerCount()).toBe(0);
      invalidator.startDeployPoll();
      expect(listenerCount()).toBe(0);
      expect(await invalidator.checkDeployVersion({ force: true })).toBeNull();
      expect(invalidator.observeHeader("g:99:u:99")).toBeNull();
    });

    it("handles offline state, fetch failures, non-OK HTTP responses, invalid URLs, ignored versions, and periodic timers cleanly", async () => {
      let online = false;
      const fetchMock = vi.fn<LiveCacheFetchLike>(async () => {
        throw new Error("ECONNRESET");
      });
      const invalidator = createLiveCacheInvalidator({
        currentVersion: "1.0.0",
        isOnline: () => online,
        fetch: fetchMock,
        minCheckIntervalMs: 60_000,
        now: () => 500_000,
      });

      // Offline skips fetch and does NOT consume deadband
      expect(await invalidator.checkDeployVersion()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();

      // Coming online immediately executes without deadband penalty and swallows network error
      online = true;
      expect(await invalidator.checkDeployVersion()).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Non-OK status and ignored versions do not throw or invalidate
      const nonOkInvalidator = createLiveCacheInvalidator({
        currentVersion: "1.0.0",
        ignoreVersions: ["dev"],
        fetch: vi
          .fn<LiveCacheFetchLike>()
          .mockResolvedValueOnce({ ok: false, json: async () => ({ sha: "abc" }) })
          .mockResolvedValueOnce({ ok: true, json: async () => ({ sha: "dev" }) })
          .mockResolvedValueOnce({ ok: true, json: async () => ({ sha: "prod-2" }) }),
        minCheckIntervalMs: 0,
      });
      expect(await nonOkInvalidator.checkDeployVersion()).toBeNull();
      expect(await nonOkInvalidator.checkDeployVersion()).toBeNull();
      expect(await nonOkInvalidator.checkDeployVersion()).toEqual({
        reason: "deploy_version",
        previous: "1.0.0",
        next: "prod-2",
      });

      // Unsafe versionUrl is rejected fail-closed without calling fetch
      const unsafeFetch = vi.fn<LiveCacheFetchLike>();
      const unsafeInvalidator = createLiveCacheInvalidator({
        versionUrl: "javascript:alert(1)",
        fetch: unsafeFetch,
        minCheckIntervalMs: 0,
      });
      expect(await unsafeInvalidator.checkDeployVersion()).toBeNull();
      expect(unsafeFetch).not.toHaveBeenCalled();

      // Periodic pollIntervalMs cleans up on stop()
      vi.useFakeTimers();
      const periodicFetch = vi.fn<LiveCacheFetchLike>(async () => ({
        ok: true,
        json: async () => ({ buildId: "b-1" }),
      }));
      const periodic = createLiveCacheInvalidator({
        fetch: periodicFetch,
        document: null,
        pollIntervalMs: 5_000,
        minCheckIntervalMs: 0,
      });
      periodic.startDeployPoll({ immediate: true });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(periodicFetch).toHaveBeenCalledTimes(3);
      periodic.stop();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(periodicFetch).toHaveBeenCalledTimes(3);
    });

    it("coalesces concurrent checkDeployVersion calls into a single in-flight fetch", async () => {
      let resolveFetch: (() => void) | null = null;
      const slowFetch = vi.fn<LiveCacheFetchLike>(
        () =>
          new Promise((resolve) => {
            resolveFetch = () =>
              resolve({
                ok: true,
                json: async () => ({ version: "2.0.0" }),
              });
          })
      );
      const invalidator = createLiveCacheInvalidator({
        currentVersion: "1.0.0",
        fetch: slowFetch,
        minCheckIntervalMs: 0,
      });

      const p1 = invalidator.checkDeployVersion();
      const p2 = invalidator.checkDeployVersion();
      expect(p1).toBe(p2);
      expect(slowFetch).toHaveBeenCalledTimes(1);

      resolveFetch?.();
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toEqual({ reason: "deploy_version", previous: "1.0.0", next: "2.0.0" });
      expect(r2).toEqual(r1);
    });

    it("aborts and suppresses in-flight deploy checks on dispose()/reset(), clamps 32-bit pollIntervalMs, and prevents monotonic epoch downgrades in seedEpoch", async () => {
      const observedSignals: AbortSignal[] = [];
      let resolveFetch: ((ver: string) => void) | null = null;
      const slowFetch = vi.fn<LiveCacheFetchLike>((_url, init) => {
        if (init?.signal) observedSignals.push(init.signal);
        return new Promise((resolve) => {
          resolveFetch = (ver) =>
            resolve({
              ok: true,
              json: async () => ({ version: ver }),
            });
        });
      });
      const evictNow = vi.fn(async () => ({
        evicted: true,
        previousVersion: "1.0.0",
        currentVersion: "2.0.0",
        deletedCaches: [],
        deletedStorageKeys: [],
        unregisteredWorkers: 0,
        reason: "version_changed" as const,
      }));
      const onInvalidate = vi.fn();
      const storage = createMemoryStorage();

      const invalidator = createLiveCacheInvalidator({
        currentVersion: "1.0.0",
        storage,
        evictor: { evictNow },
        onInvalidate,
        fetch: slowFetch,
        minCheckIntervalMs: 0,
      });

      // seedEpoch is strictly monotonic and never downgrades existing epochs
      invalidator.seedEpoch({ global: 10, user: 20 });
      invalidator.seedEpoch({ global: 4, user: 5 });
      expect(invalidator.getLastEpoch()).toEqual({ global: 10, user: 20 });

      // reset() aborts in-flight check and prevents stale resolution from mutating state/evicting
      const resetRace = invalidator.checkDeployVersion();
      expect(observedSignals[0]?.aborted).toBe(false);
      invalidator.reset();
      expect(observedSignals[0]?.aborted).toBe(true);
      resolveFetch?.("2.0.0");
      expect(await resetRace).toBeNull();
      expect(invalidator.getCurrentDeployVersion()).toBe("1.0.0");
      expect(evictNow).not.toHaveBeenCalled();
      expect(onInvalidate).not.toHaveBeenCalled();

      // dispose() aborts in-flight check and blocks subsequent seedEpoch/resetUserEpoch mutations
      const disposeRace = invalidator.checkDeployVersion();
      invalidator.dispose();
      expect(observedSignals[1]?.aborted).toBe(true);
      resolveFetch?.("3.0.0");
      expect(await disposeRace).toBeNull();
      expect(invalidator.getCurrentDeployVersion()).toBe("1.0.0");
      expect(evictNow).not.toHaveBeenCalled();
      expect(onInvalidate).not.toHaveBeenCalled();

      invalidator.seedEpoch({ global: 99, user: 99 });
      expect(invalidator.getLastEpoch()).toBeNull();
      expect(storage.map.size).toBe(0);

      // Oversized pollIntervalMs (> 2^31 - 1) is clamped to 32-bit safe maximum instead of wrapping to 1ms
      vi.useFakeTimers();
      const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
      const throwingDoc: LiveCacheVisibilityDocumentLike = {
        addEventListener: () => {
          throw new Error("listener blocked");
        },
        removeEventListener: () => undefined,
      };
      const clamped = createLiveCacheInvalidator({
        document: throwingDoc,
        pollIntervalMs: 9_999_999_999,
        fetch: vi.fn<LiveCacheFetchLike>(),
      });
      expect(() => clamped.startDeployPoll()).not.toThrow();
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 2_147_483_647);
      clamped.dispose();
    });
  });
});
