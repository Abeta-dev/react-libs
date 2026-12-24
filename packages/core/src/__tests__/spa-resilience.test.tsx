import * as React from "react";
import * as vm from "node:vm";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import {
  isChunkLoadError,
  createChunkRecoveryHandler,
  importWithRetry,
  createVersionCacheEvictor,
  detectInAppWebView,
  buildAndroidIntentBreakoutUrl,
  normalizeDecodedDates,
  createServerClockOffsetTracker,
  safeOAuthRedirectUrl,
  type ChunkRecoveryStorageLike,
  type VersionCacheStorageLike,
  type CacheStorageLike,
} from "../utils";
import {
  lazyWithRetry,
  useConnectionQuality,
  SSR_DEFAULT_CONNECTION_QUALITY,
  useTableKeyboardNav,
} from "../hooks/index";

function createMemoryStorage(): VersionCacheStorageLike & ChunkRecoveryStorageLike & { map: Map<string, string> } {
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

describe("SPA Resilience Utilities (@abeta.dev/core)", () => {
  describe("chunkRecovery & lazyWithRetry", () => {
    it("detects Vite, Safari, Webpack, CSS, and nested cause chunk-load errors", () => {
      expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/app.js"))).toBe(true);
      expect(isChunkLoadError(new Error("Importing a module script failed."))).toBe(true);
      expect(isChunkLoadError(new Error("error loading dynamically imported module"))).toBe(true);
      expect(isChunkLoadError(new Error("Loading chunk 19 failed."))).toBe(true);
      expect(isChunkLoadError(new Error("Loading CSS chunk styles failed"))).toBe(true);
      expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
      expect(isChunkLoadError({ name: "ChunkLoadError", message: "timeout" })).toBe(true);
      expect(
        isChunkLoadError(new Error("outer", { cause: new Error("Failed to fetch dynamically imported module") }))
      ).toBe(true);
      // Stale-SPA HTML-fallback MIME mismatch patterns across Chromium, Safari, and Firefox
      expect(
        isChunkLoadError(
          new TypeError(
            'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".'
          )
        )
      ).toBe(true);
      expect(isChunkLoadError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
      expect(
        isChunkLoadError(
          new Error('Loading module from "/assets/chunk.js" was blocked because of a disallowed MIME type ("text/html").')
        )
      ).toBe(true);

      expect(isChunkLoadError(new Error("Network timeout 504"))).toBe(false);
      expect(isChunkLoadError(null)).toBe(false);
      expect(isChunkLoadError(undefined)).toBe(false);
    });

    it("throttles hard reloads within cooldown window and survives storage failures", () => {
      const storage = createMemoryStorage();
      let nowMs = 100_000;
      const reload = vi.fn();
      const onRecover = vi.fn();

      const handler = createChunkRecoveryHandler({
        storage,
        reload,
        now: () => nowMs,
        cooldownMs: 30_000,
        onRecover,
      });

      const chunkErr = new Error("Failed to fetch dynamically imported module");
      expect(handler.tryRecover(new Error("regular error"))).toEqual({
        recovered: false,
        reason: "not_chunk_error",
      });

      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reload).toHaveBeenCalledTimes(1);
      expect(onRecover).toHaveBeenCalledTimes(1);

      // Inside cooldown window -> throttled
      nowMs += 10_000;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(reload).toHaveBeenCalledTimes(1);

      // After cooldown window -> allowed again
      nowMs += 25_000;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reload).toHaveBeenCalledTimes(2);

      // Clear throttle allows immediate retry
      handler.clearThrottle();
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reload).toHaveBeenCalledTimes(3);

      // Privacy-mode / blocked storage falls back to a 1-shot in-memory timestamp map honoring cooldownMs
      const brokenStorage: ChunkRecoveryStorageLike = {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("SecurityError");
        },
      };
      const privateReload = vi.fn();
      const privateHandler = createChunkRecoveryHandler({
        storage: brokenStorage,
        reload: privateReload,
        now: () => nowMs,
        cooldownMs: 30_000,
      });
      expect(privateHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(privateReload).toHaveBeenCalledTimes(1);

      nowMs += 10_000;
      expect(privateHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(privateReload).toHaveBeenCalledTimes(1);

      nowMs += 25_000;
      expect(privateHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(privateReload).toHaveBeenCalledTimes(2);

      privateHandler.clearThrottle();
      expect(privateHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(privateReload).toHaveBeenCalledTimes(3);

      // Null storage (e.g. sandboxed iframe without sessionStorage) also uses the 1-shot in-memory fallback
      const nullStorageReload = vi.fn();
      const nullStorageHandler = createChunkRecoveryHandler({
        storage: null,
        reload: nullStorageReload,
        now: () => nowMs,
        cooldownMs: 30_000,
      });
      expect(nullStorageHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(nullStorageHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(nullStorageReload).toHaveBeenCalledTimes(1);
    });

    it("attaches and detaches window preload/error/rejection listeners including real prototype-backed browser events", () => {
      const listeners = new Map<string, (e: unknown) => void>();
      const reload = vi.fn();
      const handler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload,
        cooldownMs: 0,
      });

      const detach = handler.attachWindowListeners({
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type) => listeners.delete(type),
      });

      // Real Event instance where preventDefault lives on Event.prototype and payload on prototype getter
      const preloadEvent = new Event("vite:preloadError", { cancelable: true });
      Object.defineProperty(preloadEvent, "payload", {
        get: () => new Error("Failed to fetch dynamically imported module"),
        configurable: true,
      });
      listeners.get("vite:preloadError")?.(preloadEvent);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(preloadEvent.defaultPrevented).toBe(true);

      // Real browser ErrorEvent where error/message are prototype getters
      const errorEventWithErr = new ErrorEvent("error", {
        error: new Error("Loading chunk 42 failed"),
      });
      listeners.get("error")?.(errorEventWithErr);
      expect(reload).toHaveBeenCalledTimes(2);

      const errorEventWithMsg = new ErrorEvent("error", {
        message: "Importing a module script failed.",
      });
      listeners.get("error")?.(errorEventWithMsg);
      expect(reload).toHaveBeenCalledTimes(3);

      // Prototype-getter PromiseRejectionEvent-like object
      const rejectionProto = {
        get reason() {
          return new Error("Loading chunk 7 failed");
        },
      };
      listeners.get("unhandledrejection")?.(Object.create(rejectionProto));
      expect(reload).toHaveBeenCalledTimes(4);

      // Prototype-backed error & hostile getter handling
      const protoErr = Object.create({
        get name() {
          return "ChunkLoadError";
        },
        get message() {
          return "stale bundle";
        },
      });
      expect(isChunkLoadError(protoErr)).toBe(true);

      const hostileErr = Object.create({
        get name() {
          throw new Error("hostile getter");
        },
        get message() {
          throw new Error("hostile getter");
        },
      });
      expect(isChunkLoadError(hostileErr)).toBe(false);

      detach();
      expect(listeners.size).toBe(0);
    });

    it("guards backward clock skew within cooldownMs while still recovering after larger NTP steps", () => {
      const storage = createMemoryStorage();
      let nowMs = 500_000;
      const reload = vi.fn();
      const handler = createChunkRecoveryHandler({
        storage,
        reload,
        now: () => nowMs,
        cooldownMs: 30_000,
      });
      const chunkErr = new Error("Failed to fetch dynamically imported module");

      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reload).toHaveBeenCalledTimes(1);

      // Small backward clock skew within cooldownMs (< 30s) MUST stay throttled (Math.abs guard)
      nowMs = 490_000;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(reload).toHaveBeenCalledTimes(1);

      // Large NTP step-back (> cooldownMs) must not permanently lock recovery
      nowMs = 400_000;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reload).toHaveBeenCalledTimes(2);

      // Normal forward cooldown still throttles after timestamp reset
      nowMs = 410_000;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(reload).toHaveBeenCalledTimes(2);
    });

    it("prevents infinite reload loops when storage.setItem fails, handles NaN/Infinity options, cyclic/cross-realm causes, and calls preventDefault before reload", async () => {
      // 1. Failing storage.setItem (QuotaExceededError) still allows a single safe reload via in-memory fallback and throttles repeats
      let nowMs = 400_000;
      const reload = vi.fn();
      const staleFutureStorage: ChunkRecoveryStorageLike = {
        getItem: () => "500000",
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      };
      const handler = createChunkRecoveryHandler({
        storage: staleFutureStorage,
        reload,
        now: () => nowMs,
        cooldownMs: 30_000,
      });
      const chunkErr = new Error("Failed to fetch dynamically imported module");
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      nowMs += 1;
      expect(handler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
      expect(reload).toHaveBeenCalledTimes(1);

      // 2. NaN / Infinity options must fall back safely instead of disabling cooldown or looping infinitely
      const nanReload = vi.fn();
      const nanHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload: nanReload,
        now: () => 1_000_000,
        cooldownMs: Number.NaN,
      });
      expect(nanHandler.tryRecover(chunkErr).recovered).toBe(true);
      expect(nanHandler.tryRecover(chunkErr).reason).toBe("throttled");
      expect(nanReload).toHaveBeenCalledTimes(1);

      let infCalls = 0;
      await expect(
        importWithRetry(
          async () => {
            infCalls += 1;
            throw chunkErr;
          },
          { retries: Number.POSITIVE_INFINITY, baseDelayMs: Number.NaN, maxDelayMs: Number.NaN, sleep: async () => {} }
        )
      ).rejects.toThrow("Failed to fetch dynamically imported module");
      expect(infCalls).toBe(3); // default 2 retries -> 3 total attempts

      // 3. Cross-realm & plain .cause chains + cyclic .cause graphs
      const crossRealmWithCause = vm.runInNewContext(
        `new Error("outer", { cause: new TypeError("Failed to fetch dynamically imported module") })`
      );
      expect(isChunkLoadError(crossRealmWithCause)).toBe(true);
      expect(isChunkLoadError({ message: "outer", cause: { message: "Loading chunk 12 failed" } })).toBe(true);

      const cyclicErr: Record<string, unknown> = { message: "unrelated" };
      cyclicErr.cause = cyclicErr;
      expect(isChunkLoadError(cyclicErr)).toBe(false);

      // 4. preventDefault() must execute BEFORE triggerReload()
      const callOrder: string[] = [];
      const listeners = new Map<string, (e: unknown) => void>();
      const orderHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        cooldownMs: 0,
        reload: () => callOrder.push("reload"),
      });
      const detach = orderHandler.attachWindowListeners({
        addEventListener: (type, fn) => listeners.set(type, fn),
        removeEventListener: (type) => listeners.delete(type),
      });
      const preloadEvt = {
        payload: chunkErr,
        preventDefault: () => callOrder.push("preventDefault"),
      };
      listeners.get("vite:preloadError")?.(preloadEvt);
      expect(callOrder).toEqual(["preventDefault", "reload"]);
      detach();

      // 5. Corrupt non-numeric persisted timestamp is ignored and throwing onRecover must not block reload
      const corruptStorage = createMemoryStorage();
      corruptStorage.setItem("abeta:chunk-recovery-ts", "999999abc");
      const resilientReload = vi.fn();
      const resilientHandler = createChunkRecoveryHandler({
        storage: corruptStorage,
        reload: resilientReload,
        now: () => 1_000_000,
        cooldownMs: 30_000,
        onRecover: () => {
          throw new Error("telemetry failed");
        },
      });
      expect(resilientHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(resilientReload).toHaveBeenCalledTimes(1);
    });

    it("retries dynamic imports with bounded exponential backoff and supports lazyWithRetry", async () => {
      const delays: number[] = [];
      let calls = 0;
      const value = await importWithRetry(
        async () => {
          calls += 1;
          if (calls < 3) {
            throw new Error("Failed to fetch dynamically imported module");
          }
          return "loaded-module";
        },
        {
          retries: 2,
          baseDelayMs: 100,
          maxDelayMs: 500,
          sleep: async (ms) => {
            delays.push(ms);
          },
        }
      );

      expect(value).toBe("loaded-module");
      expect(calls).toBe(3);
      expect(delays).toEqual([100, 200]);

      // Exhausted retries trigger recoveryHandler (hangOnReload: false rethrows immediately)
      const reload = vi.fn();
      const recoveryHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload,
      });
      await expect(
        importWithRetry(
          async () => {
            throw new Error("Loading chunk 99 failed");
          },
          { retries: 1, baseDelayMs: 0, recoveryHandler, hangOnReload: false }
        )
      ).rejects.toThrow("Loading chunk 99 failed");
      expect(reload).toHaveBeenCalledTimes(1);

      // Non-chunk error does NOT retry
      let nonChunkCalls = 0;
      await expect(
        importWithRetry(
          async () => {
            nonChunkCalls += 1;
            throw new Error("Application syntax error");
          },
          { retries: 3, baseDelayMs: 0 }
        )
      ).rejects.toThrow("Application syntax error");
      expect(nonChunkCalls).toBe(1);

      // lazyWithRetry renders recovered component inside Suspense
      let lazyCalls = 0;
      const LazyGreeting = lazyWithRetry(
        async () => {
          lazyCalls += 1;
          if (lazyCalls === 1) {
            throw new Error("Failed to fetch dynamically imported module");
          }
          const Comp = ({ name }: { name: string }) => <div>Hello {name}</div>;
          return { default: Comp };
        },
        { retries: 2, baseDelayMs: 0, autoRecover: false }
      );

      render(
        <React.Suspense fallback={<div>Loading...</div>}>
          <LazyGreeting name="World" />
        </React.Suspense>
      );
      await waitFor(() => {
        expect(screen.getByText("Hello World")).toBeInTheDocument();
      });
      expect(lazyCalls).toBe(2);
    });

    it("guards reloads when navigator.onLine is false, supports checkOnline opt-out and injectable isOnline, and preserves cooldown", () => {
      const onlineSpy = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
      try {
        const storage = createMemoryStorage();
        const reload = vi.fn();
        const onRecover = vi.fn();
        const listeners = new Map<string, (e: unknown) => void>();
        const handler = createChunkRecoveryHandler({
          storage,
          reload,
          onRecover,
          now: () => 200_000,
          cooldownMs: 30_000,
        });
        const chunkErr = new Error("Failed to fetch dynamically imported module");

        // Offline -> skips reload and does NOT consume cooldown or call preventDefault/onRecover
        expect(handler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "offline" });
        expect(reload).not.toHaveBeenCalled();
        expect(onRecover).not.toHaveBeenCalled();
        expect(storage.map.size).toBe(0);

        const detach = handler.attachWindowListeners({
          addEventListener: (type, fn) => listeners.set(type, fn),
          removeEventListener: (type) => listeners.delete(type),
        });
        const preloadEvent = new Event("vite:preloadError", { cancelable: true });
        Object.defineProperty(preloadEvent, "payload", { value: chunkErr, configurable: true });
        listeners.get("vite:preloadError")?.(preloadEvent);
        expect(preloadEvent.defaultPrevented).toBe(false);
        expect(reload).not.toHaveBeenCalled();
        detach();

        // Coming back online immediately allows recovery without waiting for cooldown
        onlineSpy.mockReturnValue(true);
        expect(handler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(reload).toHaveBeenCalledTimes(1);
        expect(onRecover).toHaveBeenCalledTimes(1);

        // checkOnline: false opts out of navigator.onLine guard
        onlineSpy.mockReturnValue(false);
        const optOutReload = vi.fn();
        const optOutHandler = createChunkRecoveryHandler({
          storage: createMemoryStorage(),
          reload: optOutReload,
          checkOnline: false,
        });
        expect(optOutHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(optOutReload).toHaveBeenCalledTimes(1);

        // Injectable isOnline overrides global navigator.onLine and handles throwing getters safely
        const overrideReload = vi.fn();
        const overrideOnlineHandler = createChunkRecoveryHandler({
          storage: createMemoryStorage(),
          reload: overrideReload,
          isOnline: () => true,
        });
        expect(overrideOnlineHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(overrideReload).toHaveBeenCalledTimes(1);

        const offlinePredReload = vi.fn();
        const offlinePredHandler = createChunkRecoveryHandler({
          storage: createMemoryStorage(),
          reload: offlinePredReload,
          isOnline: () => false,
        });
        expect(offlinePredHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "offline" });
        expect(offlinePredReload).not.toHaveBeenCalled();

        const throwingPredReload = vi.fn();
        const throwingPredHandler = createChunkRecoveryHandler({
          storage: createMemoryStorage(),
          reload: throwingPredReload,
          isOnline: () => {
            throw new Error("connectivity probe failed");
          },
        });
        expect(throwingPredHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(throwingPredReload).toHaveBeenCalledTimes(1);

        // Hostile navigator.onLine getter fails open and still recovers cleanly
        onlineSpy.mockImplementation(() => {
          throw new Error("restricted navigator");
        });
        const hostileNavReload = vi.fn();
        const hostileNavHandler = createChunkRecoveryHandler({
          storage: createMemoryStorage(),
          reload: hostileNavReload,
        });
        expect(hostileNavHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(hostileNavReload).toHaveBeenCalledTimes(1);

        // Non-browser / unavailable reload returns reason: "unavailable" without crashing
        onlineSpy.mockReturnValue(true);
        const origLocationDesc = Object.getOwnPropertyDescriptor(globalThis, "location");
        try {
          vi.stubGlobal("location", {});
          const noReloadHandler = createChunkRecoveryHandler({
            storage: createMemoryStorage(),
          });
          expect(noReloadHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "unavailable" });
          expect(noReloadHandler.attachWindowListeners(null)).toBeTypeOf("function");
        } finally {
          if (origLocationDesc) {
            Object.defineProperty(globalThis, "location", origLocationDesc);
          } else {
            vi.unstubAllGlobals();
          }
        }
      } finally {
        onlineSpy.mockRestore();
      }
    });

    it("returns a non-flashing pending promise on triggered reload in importWithRetry and lazyWithRetry, and rejects when recovery does not reload", async () => {
      const reload = vi.fn();
      const recoveryHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload,
        now: () => 500_000,
        cooldownMs: 30_000,
      });

      // 1. Default hangOnReload: true -> reload triggered and promise remains pending
      const pendingPromise = importWithRetry(
        async () => {
          throw new Error("Loading chunk 404 failed");
        },
        { retries: 1, baseDelayMs: 0, recoveryHandler }
      );
      const raceResult = await Promise.race([
        pendingPromise.then(
          () => "resolved",
          () => "rejected"
        ),
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("still-pending"), 25);
        }),
      ]);
      expect(raceResult).toBe("still-pending");
      expect(reload).toHaveBeenCalledTimes(1);

      // 2. Subsequent attempt within cooldown (recovered: false) STILL rejects even with hangOnReload: true
      await expect(
        importWithRetry(
          async () => {
            throw new Error("Loading chunk 404 failed");
          },
          { retries: 0, baseDelayMs: 0, recoveryHandler }
        )
      ).rejects.toThrow("Loading chunk 404 failed");
      expect(reload).toHaveBeenCalledTimes(1);

      // 3. Offline recovery (recovered: false) STILL rejects immediately with hangOnReload: true
      const offlineReload = vi.fn();
      const offlineHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload: offlineReload,
        isOnline: () => false,
      });
      await expect(
        importWithRetry(
          async () => {
            throw new Error("Failed to fetch dynamically imported module");
          },
          { retries: 0, baseDelayMs: 0, recoveryHandler: offlineHandler }
        )
      ).rejects.toThrow("Failed to fetch dynamically imported module");
      expect(offlineReload).not.toHaveBeenCalled();

      // 4. lazyWithRetry keeps Suspense fallback mounted (no ErrorBoundary flash) when reload is triggered
      class TestErrorBoundary extends React.Component<
        { children: React.ReactNode },
        { error: Error | null }
      > {
        override state: { error: Error | null } = { error: null };
        static getDerivedStateFromError(error: Error) {
          return { error };
        }
        override render() {
          if (this.state.error) {
            return <div role="alert">Boundary: {this.state.error.message}</div>;
          }
          return this.props.children;
        }
      }

      const lazyReload = vi.fn();
      const LazyPending = lazyWithRetry(
        async () => {
          throw new Error("Failed to fetch dynamically imported module");
        },
        {
          retries: 0,
          baseDelayMs: 0,
          recoveryOptions: {
            storage: createMemoryStorage(),
            reload: lazyReload,
            now: () => 600_000,
          },
        }
      );

      render(
        <TestErrorBoundary>
          <React.Suspense fallback={<div>Loading route...</div>}>
            <LazyPending />
          </React.Suspense>
        </TestErrorBoundary>
      );

      await waitFor(() => {
        expect(lazyReload).toHaveBeenCalledTimes(1);
      });
      await new Promise((resolve) => {
        setTimeout(resolve, 25);
      });
      expect(screen.getByText("Loading route...")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();

      // 5. lazyWithRetry with hangOnReload: false propagates to ErrorBoundary after calling reload
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const optOutLazyReload = vi.fn();
        const LazyThrowing = lazyWithRetry(
          async () => {
            throw new Error("Loading chunk 55 failed");
          },
          {
            retries: 0,
            baseDelayMs: 0,
            hangOnReload: false,
            recoveryOptions: {
              storage: createMemoryStorage(),
              reload: optOutLazyReload,
              now: () => 700_000,
            },
          }
        );

        render(
          <TestErrorBoundary>
            <React.Suspense fallback={<div>Loading throwing route...</div>}>
              <LazyThrowing />
            </React.Suspense>
          </TestErrorBoundary>
        );

        await waitFor(() => {
          expect(screen.getByRole("alert")).toHaveTextContent("Boundary: Loading chunk 55 failed");
        });
        expect(optOutLazyReload).toHaveBeenCalledTimes(1);
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });

    it("persists cross-reload throttle via window.name when sessionStorage throws on default reload, never clobbers host window.name, auto-recovers on online, and guards re-entrancy / throwing reload / fractional clocks", async () => {
      const chunkErr = new Error("Failed to fetch dynamically imported module");
      const origWindowName = window.name;
      const origLocationDesc = Object.getOwnPropertyDescriptor(globalThis, "location");
      const origStorageDesc = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
      try {
        // 1. Simulated real-browser reload when sessionStorage throws SecurityError:
        //    persists across reload in window.name so a freshly created handler throttles cleanly.
        window.name = "";
        const browserReload = vi.fn();
        vi.stubGlobal("location", { reload: browserReload });
        Object.defineProperty(globalThis, "sessionStorage", {
          configurable: true,
          get: () => {
            throw new Error("SecurityError");
          },
        });

        let nowMs = 800_000;
        const firstPageHandler = createChunkRecoveryHandler({ now: () => nowMs, cooldownMs: 30_000 });
        expect(firstPageHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
        expect(browserReload).toHaveBeenCalledTimes(1);
        expect(window.name.startsWith("__abeta_chunk_recovery__:")).toBe(true);

        // Fresh handler simulates post-reload page boot where JS heap is empty
        nowMs += 5_000;
        const reloadedPageHandler = createChunkRecoveryHandler({ now: () => nowMs, cooldownMs: 30_000 });
        expect(reloadedPageHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });
        expect(browserReload).toHaveBeenCalledTimes(1);

        reloadedPageHandler.clearThrottle();
        expect(window.name).toBe("");

        // 2. Host-owned non-empty window.name MUST NOT be clobbered and fails closed on default reload
        window.name = "checkout-popup";
        const hostNameHandler = createChunkRecoveryHandler({ now: () => nowMs, cooldownMs: 30_000 });
        expect(hostNameHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "unavailable" });
        expect(window.name).toBe("checkout-popup");
        expect(browserReload).toHaveBeenCalledTimes(1);
        window.name = "";
      } finally {
        window.name = origWindowName;
        if (origLocationDesc) {
          Object.defineProperty(globalThis, "location", origLocationDesc);
        }
        if (origStorageDesc) {
          Object.defineProperty(globalThis, "sessionStorage", origStorageDesc);
        }
      }

      // 3. Offline deferral automatically recovers once browser "online" fires (and supports recoverOnOnline: false)
      let online = false;
      const onlineReload = vi.fn();
      const onlineListeners = new Map<string, (e: unknown) => void>();
      const onlineHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload: onlineReload,
        isOnline: () => online,
        now: () => 900_000,
      });
      const detachOnline = onlineHandler.attachWindowListeners({
        addEventListener: (type, fn) => onlineListeners.set(type, fn),
        removeEventListener: (type) => onlineListeners.delete(type),
      });
      expect(onlineHandler.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "offline" });
      expect(onlineReload).not.toHaveBeenCalled();

      online = true;
      onlineListeners.get("online")?.(new Event("online"));
      expect(onlineReload).toHaveBeenCalledTimes(1);
      // Subsequent online event does not double-reload
      onlineListeners.get("online")?.(new Event("online"));
      expect(onlineReload).toHaveBeenCalledTimes(1);
      detachOnline();
      expect(onlineListeners.size).toBe(0);

      // recoverOnOnline: false opts out of registering the "online" listener
      const optOutOnlineListeners = new Map<string, (e: unknown) => void>();
      const optOutOnlineHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload: vi.fn(),
        recoverOnOnline: false,
      });
      const detachOptOut = optOutOnlineHandler.attachWindowListeners({
        addEventListener: (type, fn) => optOutOnlineListeners.set(type, fn),
        removeEventListener: (type) => optOutOnlineListeners.delete(type),
      });
      expect(optOutOnlineListeners.has("online")).toBe(false);
      detachOptOut();

      // 4. Re-entrancy guard prevents recursive reloads even with cooldownMs: 0
      const reentrantReload = vi.fn();
      let reentrantResult: ReturnType<ReturnType<typeof createChunkRecoveryHandler>["tryRecover"]> | undefined;
      const reentrantHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        cooldownMs: 0,
        reload: reentrantReload,
        onRecover: () => {
          reentrantResult = reentrantHandler.tryRecover(chunkErr);
        },
      });
      expect(reentrantHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(reentrantResult).toEqual({ recovered: false, reason: "throttled" });
      expect(reentrantReload).toHaveBeenCalledTimes(1);

      // 5. Throwing reload() fails safely with reason: "unavailable", rolls back throttle, and lets importWithRetry reject with original error
      const rollbackStorage = createMemoryStorage();
      let shouldThrowReload = true;
      const flakyReload = vi.fn(() => {
        if (shouldThrowReload) {
          throw new Error("reload blocked");
        }
      });
      const flakyHandler = createChunkRecoveryHandler({
        storage: rollbackStorage,
        reload: flakyReload,
        now: () => 950_000,
      });
      await expect(
        importWithRetry(
          async () => {
            throw chunkErr;
          },
          { retries: 0, baseDelayMs: 0, recoveryHandler: flakyHandler }
        )
      ).rejects.toThrow("Failed to fetch dynamically imported module");
      expect(rollbackStorage.map.size).toBe(0);
      shouldThrowReload = false;
      expect(flakyHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });

      // 6. Fractional monotonic clock (e.g. performance.now()) + throwing clock + blank storageKey + custom isChunkLoadError
      const fracStorage = createMemoryStorage();
      let fracNow = 1234.567;
      const fracReload = vi.fn();
      const fracHandler = createChunkRecoveryHandler({
        storageKey: "   ",
        storage: fracStorage,
        reload: fracReload,
        now: () => fracNow,
        cooldownMs: 30_000,
      });
      expect(fracHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });
      expect(fracStorage.getItem("abeta:chunk-recovery-ts")).toBe("1234");
      // Fresh handler reading persisted integer timestamp stays throttled
      fracNow = 5000.9;
      const fracHandler2 = createChunkRecoveryHandler({
        storage: fracStorage,
        reload: fracReload,
        now: () => fracNow,
        cooldownMs: 30_000,
      });
      expect(fracHandler2.tryRecover(chunkErr)).toEqual({ recovered: false, reason: "throttled" });

      const throwingClockHandler = createChunkRecoveryHandler({
        storage: createMemoryStorage(),
        reload: vi.fn(),
        now: () => {
          throw new Error("broken clock");
        },
      });
      expect(throwingClockHandler.tryRecover(chunkErr)).toEqual({ recovered: true, reason: "reloaded" });

      // Custom recoveryHandler.isChunkLoadError is consulted by importWithRetry
      const customTryRecover = vi.fn(() => ({ recovered: true, reason: "reloaded" as const }));
      const customHandler = {
        isChunkLoadError: (e: unknown) => e instanceof Error && e.message === "CUSTOM_STALE_ASSET",
        tryRecover: customTryRecover,
        clearThrottle: vi.fn(),
        attachWindowListeners: () => () => {},
      };
      await expect(
        importWithRetry(
          async () => {
            throw new Error("CUSTOM_STALE_ASSET");
          },
          { retries: 0, baseDelayMs: 0, recoveryHandler: customHandler, hangOnReload: false }
        )
      ).rejects.toThrow("CUSTOM_STALE_ASSET");
      expect(customTryRecover).toHaveBeenCalledTimes(1);
    });
  });

  describe("createVersionCacheEvictor", () => {
    it("records initial install without evicting and evicts matching prefixes on version bump", async () => {
      const storage = createMemoryStorage();
      storage.setItem("app:cache:profile", "v1-data");
      storage.setItem("user:theme", "dark");

      const cacheNames = new Set(["app-static-v1", "app-api-v1", "other-cache"]);
      const caches: CacheStorageLike = {
        keys: async () => Array.from(cacheNames),
        delete: async (name) => cacheNames.delete(name),
      };
      const unregister = vi.fn(async () => true);

      // Initial install
      const evictorV1 = createVersionCacheEvictor({
        appVersion: "1.0.0",
        storage,
        caches,
        cachePrefixes: ["app-"],
        storageKeyPrefixes: ["app:cache:"],
      });
      const first = await evictorV1.checkAndEvict();
      expect(first.evicted).toBe(false);
      expect(first.reason).toBe("initial_install");
      expect(evictorV1.getStoredVersion()).toBe("1.0.0");
      expect(cacheNames.size).toBe(3);

      // Unchanged version
      const same = await evictorV1.checkAndEvict();
      expect(same.evicted).toBe(false);
      expect(same.reason).toBe("unchanged");

      // Version bump -> evicts matching caches, matching storage keys, and SW registrations
      const onEvicted = vi.fn();
      const evictorV2 = createVersionCacheEvictor({
        appVersion: "1.1.0",
        storage,
        caches,
        cachePrefixes: ["app-"],
        storageKeyPrefixes: ["app:cache:"],
        unregisterServiceWorkers: true,
        serviceWorker: {
          getRegistrations: async () => [{ unregister }],
        },
        onEvicted,
      });

      const bumped = await evictorV2.checkAndEvict();
      expect(bumped.evicted).toBe(true);
      expect(bumped.reason).toBe("version_changed");
      expect(bumped.previousVersion).toBe("1.0.0");
      expect(bumped.currentVersion).toBe("1.1.0");
      expect(bumped.deletedCaches.sort()).toEqual(["app-api-v1", "app-static-v1"]);
      expect(bumped.deletedStorageKeys).toEqual(["app:cache:profile"]);
      expect(bumped.unregisteredWorkers).toBe(1);
      expect(cacheNames.has("other-cache")).toBe(true);
      expect(storage.getItem("user:theme")).toBe("dark");
      expect(evictorV2.getStoredVersion()).toBe("1.1.0");
      expect(onEvicted).toHaveBeenCalledTimes(1);
    });

    it("returns unavailable when storage adapter is null", async () => {
      const evictor = createVersionCacheEvictor({ appVersion: "2.0.0", storage: null });
      const res = await evictor.checkAndEvict();
      expect(res.evicted).toBe(false);
      expect(res.reason).toBe("unavailable");
    });

    it("coalesces concurrent checkAndEvict() calls to prevent duplicate evictions and onEvicted callbacks", async () => {
      const storage = createMemoryStorage();
      storage.setItem("abeta:app-version", "1.0.0");

      const cacheNames = new Set(["app-v1"]);
      const deleteSpy = vi.fn(async (name: string) => {
        await Promise.resolve();
        return cacheNames.delete(name);
      });
      const onEvicted = vi.fn();
      const evictor = createVersionCacheEvictor({
        appVersion: "2.0.0",
        storage,
        caches: {
          keys: async () => {
            await Promise.resolve();
            return Array.from(cacheNames);
          },
          delete: deleteSpy,
        },
        cachePrefixes: ["app-"],
        onEvicted,
      });

      const [r1, r2] = await Promise.all([evictor.checkAndEvict(), evictor.checkAndEvict()]);
      expect(r1).toBe(r2);
      expect(r1.evicted).toBe(true);
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(onEvicted).toHaveBeenCalledTimes(1);
      expect(evictor.getStoredVersion()).toBe("2.0.0");
    });

    it("serializes differing concurrent evictNow(v2) instead of swallowing it onto an in-flight checkAndEvict()", async () => {
      const storage = createMemoryStorage();
      storage.setItem("abeta:app-version", "1.0.0");
      const cacheNames = new Set(["app-v1"]);

      let releaseInitialCheck: (() => void) | null = null;
      const slowStorage: VersionCacheStorageLike = {
        ...storage,
        getItem: (k) => storage.getItem(k),
      };
      const evictor = createVersionCacheEvictor({
        appVersion: "1.0.0",
        storage: slowStorage,
        caches: {
          keys: async () => {
            await new Promise<void>((resolve) => {
              if (releaseInitialCheck) resolve();
              else {
                releaseInitialCheck = resolve;
                queueMicrotask(resolve);
              }
            });
            return Array.from(cacheNames);
          },
          delete: async (name) => cacheNames.delete(name),
        },
        cachePrefixes: ["app-"],
      });

      const [checkRes, forcedRes] = await Promise.all([
        evictor.checkAndEvict(),
        evictor.evictNow("2.0.0"),
      ]);
      expect(checkRes.evicted).toBe(false);
      expect(checkRes.reason).toBe("unchanged");
      expect(forcedRes.evicted).toBe(true);
      expect(forcedRes.currentVersion).toBe("2.0.0");
      expect(forcedRes.deletedCaches).toEqual(["app-v1"]);
      expect(evictor.getStoredVersion()).toBe("2.0.0");
    });

    it("isolates per-item cache/SW eviction failures and refuses to persist targetVersion on partial failure", async () => {
      const storage = createMemoryStorage();
      storage.setItem("abeta:app-version", "1.0.0");
      const deletedCalls: string[] = [];
      const swCalls: string[] = [];

      const evictor = createVersionCacheEvictor({
        appVersion: "2.0.0",
        storage,
        cachePrefixes: ["app-"],
        caches: {
          keys: async () => ["app-broken", "app-healthy"],
          delete: async (name) => {
            deletedCalls.push(name);
            if (name === "app-broken") throw new Error("IDB busy");
            return true;
          },
        },
        unregisterServiceWorkers: true,
        serviceWorker: {
          getRegistrations: async () => [
            {
              unregister: async () => {
                swCalls.push("sw-1");
                throw new Error("SW locked");
              },
            },
            {
              unregister: async () => {
                swCalls.push("sw-2");
                return true;
              },
            },
          ],
        },
      });

      const res = await evictor.checkAndEvict();
      expect(deletedCalls).toEqual(["app-broken", "app-healthy"]);
      expect(res.deletedCaches).toEqual(["app-healthy"]);
      expect(swCalls).toEqual(["sw-1", "sw-2"]);
      expect(res.unregisteredWorkers).toBe(1);
      // Partial failure must NOT advance stored version so next boot retries cleanly
      expect(evictor.getStoredVersion()).toBe("1.0.0");
    });
  });

  describe("detectInAppWebView & buildAndroidIntentBreakoutUrl", () => {
    it("identifies major social/messaging WebViews and standard browsers accurately", () => {
      const cases: Array<[string, string | null, boolean, boolean]> = [
        ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Instagram 320.0.0.0", "instagram", true, true],
        ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]", "facebook", true, false],
        ["Mozilla/5.0 (Linux; Android 13) LinkedInApp/4.1", "linkedin", true, true],
        ["Mozilla/5.0 (Linux; Android 13) Line/14.0.0", "line", true, true],
        ["Mozilla/5.0 (Linux; Android 14) BytedanceWebview/d8a21c6", "tiktok", true, true],
        ["Mozilla/5.0 (Linux; Android 14) WhatsApp/2.24", "whatsapp", true, true],
        ["Mozilla/5.0 (iPhone) Snapchat/12.80", "snapchat", true, false],
        ["Mozilla/5.0 (Linux; Android 14) TwitterAndroid/10.0", "twitter", true, true],
        ["Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0", "wechat", true, true],
        ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Messenger/420.0", "facebook", true, true],
        ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) AppleWebKit/605.1.15 MessengerLite/210.0", "facebook", true, false],
        ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 MessengerKids/12.0", "facebook", true, true],
        ["Mozilla/5.0 (Linux; Android 14) Chrome/126.0 YahooMessenger/5.0 Mobile Safari/537.36", null, false, false],
        ["Mozilla/5.0 (Linux; Android 14) Chrome/126.0 AcmeMessenger/2.1 Mobile Safari/537.36", null, false, false],
        ["Mozilla/5.0 (Linux; Android 14) Chrome/126.0 CustomMessengerApp/1.0 Mobile Safari/537.36", null, false, false],
        ["Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Enterprise-Messenger/1.0 Mobile Safari/537.36", null, false, false],
        ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) [Messenger/450.0] Mobile/15E148", "facebook", true, false],
        ["Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36", "unknown", true, true],
        ["Mozilla/5.0 (Linux; Android 14) Chrome/126.0.0.0 Mobile Safari/537.36", null, false, false],
      ];

      for (const [ua, expectedApp, expectedWebView, expectedBreakout] of cases) {
        const info = detectInAppWebView(ua);
        expect(info.app).toBe(expectedApp);
        expect(info.isInAppWebView).toBe(expectedWebView);
        expect(info.canAndroidIntentBreakout).toBe(expectedBreakout);
      }

      // Generic iOS WKWebView (AppleWebKit without Safari/) & iPadOS desktop-mode
      const iosWk = detectInAppWebView(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
      );
      expect(iosWk).toEqual({
        isInAppWebView: true,
        app: "unknown",
        isAndroid: false,
        isIOS: true,
        canAndroidIntentBreakout: false,
      });

      const iosSafari = detectInAppWebView(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
      );
      expect(iosSafari.isInAppWebView).toBe(false);
      expect(iosSafari.isIOS).toBe(true);

      const ipadDesktopWk = detectInAppWebView(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
        { maxTouchPoints: 5 }
      );
      expect(ipadDesktopWk.isIOS).toBe(true);
      expect(ipadDesktopWk.isInAppWebView).toBe(true);
      expect(ipadDesktopWk.app).toBe("unknown");
    });

    it("builds strict https-only Android intent URLs and blocks unsafe schemes/injections", () => {
      const intentUrl = buildAndroidIntentBreakoutUrl("https://app.example.com/invite?code=42#top");
      expect(intentUrl).toBe(
        "intent://app.example.com/invite?code=42#Intent;scheme=https;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=https%3A%2F%2Fapp.example.com%2Finvite%3Fcode%3D42%23top;end"
      );
      // Single `#Intent;` delimiter only (no dual-`#` malformed intent URI)
      expect(intentUrl?.split("#")).toHaveLength(2);

      // Rejects http: by default, permits when explicitly enabled
      expect(buildAndroidIntentBreakoutUrl("http://app.example.com/test")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("http://app.example.com/test", { allowHttp: true })).toContain(
        "scheme=http;"
      );

      // Rejects embedded userinfo credentials (prevents credential leakage into fallback URL)
      expect(buildAndroidIntentBreakoutUrl("https://user:secret@app.example.com/path")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("https://user@app.example.com/path")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("https://:secret@app.example.com/path")).toBeNull();

      // Strips embedded #Intent directive injection in hash (from both prefix and fallback URL) & encodes semicolons
      const sanitized = buildAndroidIntentBreakoutUrl("https://app.example.com/a;b#Intent;package=evil;end");
      expect(sanitized).toContain("intent://app.example.com/a%3Bb#Intent;scheme=https;package=com.android.chrome;");
      expect(sanitized).not.toContain("package=evil");
      expect(sanitized).not.toContain("package%3Devil");

      // Rejects dangerous schemes, malformed URLs, and invalid package names
      expect(buildAndroidIntentBreakoutUrl("javascript:alert(1)")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("data:text/html,hi")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("intent://evil.example#Intent;end")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("file:///etc/passwd")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("//evil.example/path")).toBeNull();
      expect(buildAndroidIntentBreakoutUrl("/relative/path")).toBeNull();
      expect(
        buildAndroidIntentBreakoutUrl("https://app.example.com", { packageName: "bad;package" })
      ).toBeNull();
    });
  });

  describe("normalizeDecodedDates", () => {
    it("normalizes Date instances, ISO strings, and opted-in timestampKeys immutably", () => {
      const input = {
        createdAt: new Date("2026-05-01T12:00:00.000Z"),
        updatedAt: "2026-05-01T17:30:00+05:30",
        expiresAt: 1700000000000,
        amount: 1700000000000,
        invalidDate: new Date("invalid"),
        nested: [{ at: new Date("2026-01-02T00:00:00Z") }],
      };

      const normalized = normalizeDecodedDates(input, { timestampKeys: ["expiresAt"] }) as Record<string, unknown>;
      expect(normalized.createdAt).toBe("2026-05-01T12:00:00.000Z");
      expect(normalized.updatedAt).toBe("2026-05-01T12:00:00.000Z");
      expect(normalized.expiresAt).toBe("2023-11-14T22:13:20.000Z");
      expect(normalized.amount).toBe(1700000000000);
      expect(normalized.invalidDate).toBeNull();
      expect((normalized.nested as Array<{ at: string }>)[0]?.at).toBe("2026-01-02T00:00:00.000Z");
      // Input remains untouched
      expect(input.createdAt instanceof Date).toBe(true);

      // Date output mode
      const asDates = normalizeDecodedDates(
        { ts: "2026-05-01T12:00:00.000Z" },
        { output: "date" }
      ) as { ts: Date };
      expect(asDates.ts instanceof Date).toBe(true);
      expect(asDates.ts.toISOString()).toBe("2026-05-01T12:00:00.000Z");
    });

    it("guards against circular references, deep nesting DoS, and prototype pollution", () => {
      const shared = { at: new Date("2026-01-01T00:00:00Z") };
      const cyclic: Record<string, unknown> = { a: shared, b: shared };
      cyclic.self = cyclic;

      const safe = normalizeDecodedDates(cyclic) as Record<string, unknown>;
      expect((safe.a as { at: string }).at).toBe("2026-01-01T00:00:00.000Z");
      expect((safe.b as { at: string }).at).toBe("2026-01-01T00:00:00.000Z");
      expect(safe.self).toBeNull();

      expect(() => normalizeDecodedDates(cyclic, { onCycle: "throw" })).toThrow(TypeError);

      // Deep nesting bounded by maxDepth
      let deep: Record<string, unknown> = { leaf: new Date("2026-01-01T00:00:00Z") };
      for (let i = 0; i < 40; i += 1) {
        deep = { child: deep };
      }
      expect(() => normalizeDecodedDates(deep, { maxDepth: 10 })).not.toThrow();

      // Prototype-pollution keys stripped
      const rawJson = JSON.parse('{"__proto__":{"polluted":true},"ok":"2026-01-01T00:00:00Z"}');
      const cleaned = normalizeDecodedDates(rawJson) as Record<string, unknown>;
      expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it("rejects impossible calendar dates, rejects Symbol.toStringTag spoofing, detects real cross-realm Dates, memoizes DAGs, and fails closed on limits", () => {
      const realCrossRealmDate = vm.runInNewContext(`new Date("2026-05-01T12:00:00.000Z")`);
      expect(realCrossRealmDate instanceof Date).toBe(false);

      const spoofedDate = {
        [Symbol.toStringTag]: "Date",
        getTime: () => Date.UTC(2026, 4, 1, 12, 0, 0),
        toISOString: () => "<script>alert(1)</script>",
      };

      const out = normalizeDecodedDates({
        feb31: "2026-02-31T00:00:00Z",
        apr31: "2026-04-31T00:00:00Z",
        nonLeapFeb29: "2026-02-29T00:00:00Z",
        leapFeb29: "2024-02-29T00:00:00Z",
        badOffset: "2026-05-01T12:00:00+25:00",
        badMinuteOffset: "2026-05-01T12:00:00+05:60",
        crossRealm: realCrossRealmDate,
        spoofed: spoofedDate,
        outOfRangeTs: 1e20,
      }, { timestampKeys: ["outOfRangeTs"] }) as Record<string, unknown>;

      expect(out.feb31).toBe("2026-02-31T00:00:00Z");
      expect(out.apr31).toBe("2026-04-31T00:00:00Z");
      expect(out.nonLeapFeb29).toBe("2026-02-29T00:00:00Z");
      expect(out.leapFeb29).toBe("2024-02-29T00:00:00.000Z");
      expect(out.badOffset).toBe("2026-05-01T12:00:00+25:00");
      expect(out.badMinuteOffset).toBe("2026-05-01T12:00:00+05:60");
      expect(out.crossRealm).toBe("2026-05-01T12:00:00.000Z");
      expect(out.spoofed).not.toBe("<script>alert(1)</script>");
      expect(out.outOfRangeTs).toBeNull();

      // Diamond DAG with 30 shared levels (2^30 paths) memoizes in O(V) time
      let dag: Record<string, unknown> = { at: "2026-05-01T12:00:00Z" };
      for (let i = 0; i < 30; i += 1) {
        dag = { left: dag, right: dag };
      }
      const startMs = Date.now();
      const bounded = normalizeDecodedDates(dag, { maxNodes: 200 }) as Record<string, unknown>;
      expect(Date.now() - startMs).toBeLessThan(1000);
      expect(bounded).toBeDefined();

      // Exhausting maxDepth or maxNodes on a cyclic tail must FAIL CLOSED (JSON.stringify never throws)
      const cyclicTail: Record<string, unknown> = { a: 1 };
      cyclicTail.self = cyclicTail;
      const wrapped = { n1: { n2: { n3: cyclicTail } } };
      const depthCapped = normalizeDecodedDates(wrapped, { maxDepth: 2 });
      expect(() => JSON.stringify(depthCapped)).not.toThrow();
      const nodeCapped = normalizeDecodedDates(wrapped, { maxNodes: 2 });
      expect(() => JSON.stringify(nodeCapped)).not.toThrow();

      // NaN bounds must fall back to safe defaults (never disable DoS guards)
      const nanGuarded = normalizeDecodedDates(wrapped, { maxDepth: Number.NaN, maxNodes: Number.NaN });
      expect(() => JSON.stringify(nanGuarded)).not.toThrow();
    });

    it("recursively normalizes Map instances (including nested & cross-realm Maps) and supports invalidDateValue", () => {
      const innerMap = new Map<unknown, unknown>([
        ["updatedAt", new Date("2026-07-10T08:30:00Z")],
        ["expiresAt", 1700000000000],
        ["badDate", new Date("invalid")],
      ]);
      const rootMap = new Map<unknown, unknown>([
        ["createdAt", new Date("2026-07-01T00:00:00Z")],
        ["nestedObj", { at: new Date("2026-07-02T12:00:00Z") }],
        ["nestedMap", innerMap],
        [new Date("2026-07-03T00:00:00Z"), "date-keyed-entry"],
      ]);

      const normalized = normalizeDecodedDates(rootMap, {
        timestampKeys: ["expiresAt"],
      }) as Map<unknown, unknown>;

      expect(normalized).toBeInstanceOf(Map);
      expect(normalized).not.toBe(rootMap);
      expect(normalized.get("createdAt")).toBe("2026-07-01T00:00:00.000Z");
      expect((normalized.get("nestedObj") as { at: string }).at).toBe("2026-07-02T12:00:00.000Z");
      expect(normalized.get("2026-07-03T00:00:00.000Z")).toBe("date-keyed-entry");

      const normInner = normalized.get("nestedMap") as Map<unknown, unknown>;
      expect(normInner).toBeInstanceOf(Map);
      expect(normInner).not.toBe(innerMap);
      expect(normInner.get("updatedAt")).toBe("2026-07-10T08:30:00.000Z");
      expect(normInner.get("expiresAt")).toBe("2023-11-14T22:13:20.000Z");
      expect(normInner.get("badDate")).toBeNull();
      // Original Map stays untouched
      expect(rootMap.get("createdAt")).toBeInstanceOf(Date);

      // Cross-realm Map (e.g. msgpackr across realms) and spoofed Symbol.toStringTag Map
      const crossRealmMap = vm.runInNewContext(
        `new Map([["at", new Date("2026-08-01T00:00:00Z")]])`
      );
      const normCross = normalizeDecodedDates(crossRealmMap) as Map<unknown, unknown>;
      expect(normCross).toBeInstanceOf(Map);
      expect(normCross.get("at")).toBe("2026-08-01T00:00:00.000Z");

      const spoofedMap = {
        [Symbol.toStringTag]: "Map",
        entries: () => [["x", "spoofed"]],
      };
      const normSpoofed = normalizeDecodedDates(spoofedMap);
      expect(normSpoofed).not.toBeInstanceOf(Map);

      // Cyclic Map handling (self-value and self-key: null, omit, throw)
      const cyclicMap = new Map<unknown, unknown>([["ok", new Date("2026-08-01T00:00:00Z")]]);
      cyclicMap.set("self", cyclicMap);
      cyclicMap.set(cyclicMap, "self-key-val");
      const cyclicNull = normalizeDecodedDates(cyclicMap) as Map<unknown, unknown>;
      expect(cyclicNull.get("ok")).toBe("2026-08-01T00:00:00.000Z");
      expect(cyclicNull.get("self")).toBeNull();
      expect(cyclicNull.get(null)).toBe("self-key-val");
      const cyclicOmit = normalizeDecodedDates(cyclicMap, { onCycle: "omit" }) as Map<unknown, unknown>;
      expect(cyclicOmit.has("self")).toBe(false);
      expect(cyclicOmit.has(null)).toBe(false);
      expect(() => normalizeDecodedDates(cyclicMap, { onCycle: "throw" })).toThrow(TypeError);

      // Set and RegExp instances are preserved untouched alongside Maps
      const tagSet = new Set(["alpha", "beta"]);
      const pattern = /^2026-\d{2}$/;
      const mixed = normalizeDecodedDates({
        tags: tagSet,
        pattern,
        dates: new Map([["d", new Date("2026-08-01T00:00:00Z")]]),
      }) as { tags: Set<string>; pattern: RegExp; dates: Map<string, string> };
      expect(mixed.tags).toBe(tagSet);
      expect(mixed.pattern).toBe(pattern);
      expect(mixed.dates.get("d")).toBe("2026-08-01T00:00:00.000Z");

      // Configurable invalidDateValue: "" | undefined | null (default)
      const withInvalid = {
        bad: new Date("invalid"),
        map: new Map([["badInMap", new Date("invalid")]]),
        outOfRangeTs: 1e20,
      };
      const emptyFallback = normalizeDecodedDates(withInvalid, {
        invalidDateValue: "",
        timestampKeys: ["outOfRangeTs"],
      }) as { bad: unknown; map: Map<string, unknown>; outOfRangeTs: unknown };
      expect(emptyFallback.bad).toBe("");
      expect(emptyFallback.map.get("badInMap")).toBe("");
      expect(emptyFallback.outOfRangeTs).toBe("");

      const undefFallback = normalizeDecodedDates(withInvalid, {
        invalidDateValue: undefined,
      }) as { bad: unknown; map: Map<string, unknown> };
      expect(undefFallback.bad).toBeUndefined();
      expect(undefFallback.map.get("badInMap")).toBeUndefined();
    });

    it("preserves circular reference object identity immutably when preserveCycles is true", () => {
      // 1. Plain object self-cycle & mutual cycle with Date normalization
      const nodeA: Record<string, unknown> = {
        name: "A",
        createdAt: new Date("2026-09-01T10:00:00Z"),
      };
      const nodeB: Record<string, unknown> = {
        name: "B",
        updatedAt: "2026-09-02T12:00:00+02:00",
        parent: nodeA,
      };
      nodeA.self = nodeA;
      nodeA.child = nodeB;

      // Default remains backward-compatible (null on cycle)
      const defaultOut = normalizeDecodedDates(nodeA) as Record<string, unknown>;
      expect(defaultOut.self).toBeNull();

      // preserveCycles: true keeps cloned cycle identity without mutating original input
      const preserved = normalizeDecodedDates(nodeA, { preserveCycles: true }) as Record<string, unknown>;
      expect(preserved).not.toBe(nodeA);
      expect(preserved.createdAt).toBe("2026-09-01T10:00:00.000Z");
      expect(preserved.self).toBe(preserved);
      const childOut = preserved.child as Record<string, unknown>;
      expect(childOut).not.toBe(nodeB);
      expect(childOut.updatedAt).toBe("2026-09-02T10:00:00.000Z");
      expect(childOut.parent).toBe(preserved);
      expect(nodeA.createdAt).toBeInstanceOf(Date);

      // 2. Array cycle
      const cyclicArr: unknown[] = [new Date("2026-09-03T00:00:00Z")];
      cyclicArr.push(cyclicArr);
      const preservedArr = normalizeDecodedDates(cyclicArr, { preserveCycles: true }) as unknown[];
      expect(preservedArr).not.toBe(cyclicArr);
      expect(preservedArr[0]).toBe("2026-09-03T00:00:00.000Z");
      expect(preservedArr[1]).toBe(preservedArr);

      // 3. Map key & value cycles
      const cyclicMap = new Map<unknown, unknown>([["at", new Date("2026-09-04T00:00:00Z")]]);
      cyclicMap.set("self", cyclicMap);
      cyclicMap.set(cyclicMap, "self-key");
      const preservedMap = normalizeDecodedDates(cyclicMap, { preserveCycles: true }) as Map<unknown, unknown>;
      expect(preservedMap).not.toBe(cyclicMap);
      expect(preservedMap.get("at")).toBe("2026-09-04T00:00:00.000Z");
      expect(preservedMap.get("self")).toBe(preservedMap);
      expect(preservedMap.get(preservedMap)).toBe("self-key");

      // 4. Shared diamond + cycle preserves shared identity and still strips __proto__
      const polluted = JSON.parse('{"__proto__":{"pwned":true},"ts":"2026-09-05T00:00:00Z"}') as Record<string, unknown>;
      polluted.self = polluted;
      const cleaned = normalizeDecodedDates(polluted, { preserveCycles: true }) as Record<string, unknown>;
      expect(cleaned.self).toBe(cleaned);
      expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);

      // 5. Unresolved ancestor back-edges under maxDepth must NOT poison memo for shallower sibling visits
      const deepA: Record<string, unknown> = { deep: { inner: { leaf: "ok" } } };
      const sharedB: Record<string, unknown> = { a: deepA };
      deepA.b = sharedB;
      const root = { first: { wrap: { a: deepA } }, second: sharedB };
      const normalized = normalizeDecodedDates(root, { preserveCycles: true, maxDepth: 5 }) as {
        first: { wrap: { a: { deep: { inner: unknown } } } };
        second: { a: { deep: { inner: { leaf: string } } } };
      };
      expect(normalized.first.wrap.a.deep.inner).toBeNull();
      expect(normalized.second.a.deep.inner).toEqual({ leaf: "ok" });
    });
  });

  describe("createServerClockOffsetTracker", () => {
    it("parses HTTP Date headers, smooths clock skew, and clamps outliers", () => {
      const localMs = Date.parse("2026-06-01T10:00:00.000Z");
      const tracker = createServerClockOffsetTracker({
        now: () => localMs,
        smoothingFactor: 0.5,
        maxAbsOffsetMs: 60_000,
      });

      expect(tracker.getOffsetMs()).toBe(0);
      expect(tracker.updateFromHttpDate("not-a-date")).toBeNull();
      expect(tracker.updateFromHttpDate(null)).toBeNull();
      // Reject V8 permissive Date.parse garbage strings that would poison clock offset
      expect(tracker.updateFromHttpDate("1")).toBeNull();
      expect(tracker.updateFromHttpDate("2026")).toBeNull();
      expect(tracker.updateFromHttpDate("foo 2025")).toBeNull();
      expect(tracker.updateFromHttpDate("2026-06-01")).toBeNull();
      expect(tracker.updateFromHttpDate("Sun, 31 Feb 2026 10:00:00 GMT")).toBeNull();
      expect(tracker.getOffsetMs()).toBe(0);
      expect(tracker.getSnapshot().sampleCount).toBe(0);

      // Accepts RFC 850, ANSI C asctime(), and strict ISO-8601
      const rfc850Tracker = createServerClockOffsetTracker({ now: () => localMs, smoothingFactor: 1 });
      expect(rfc850Tracker.updateFromHttpDate("Monday, 01-Jun-26 10:00:02 GMT", localMs)).toBe(2000);
      expect(rfc850Tracker.updateFromHttpDate("Mon Jun  1 10:00:03 2026", localMs)).toBe(3000);
      expect(rfc850Tracker.updateFromHttpDate("2026-06-01T10:00:05.000Z", localMs)).toBe(5000);

      // First sample: server is +4000ms ahead
      const first = tracker.updateFromHttpDate("Mon, 01 Jun 2026 10:00:04 GMT", localMs);
      expect(first).toBe(4000);
      expect(tracker.serverNowMs(localMs)).toBe(localMs + 4000);

      // Second sample: server is +6000ms ahead -> EMA alpha 0.5 -> +5000ms
      const second = tracker.updateFromHttpDate("Mon, 01 Jun 2026 10:00:06 GMT", localMs);
      expect(second).toBe(5000);

      // Extreme outlier (+10 days) clamped to maxAbsOffsetMs (+60_000ms) -> EMA: 5000 + 0.5*(60000-5000) = 32500
      const outlier = tracker.updateFromHttpDate("Thu, 11 Jun 2026 10:00:00 GMT", localMs);
      expect(outlier).toBe(32_500);
      expect(tracker.getSnapshot().sampleCount).toBe(3);

      tracker.reset();
      expect(tracker.getOffsetMs()).toBe(0);
      expect(tracker.getSnapshot().sampleCount).toBe(0);
    });

    it("clamps offsets within deadbandMs to 0 without starving convergence above the deadband", () => {
      const localMs = Date.parse("2026-06-01T10:00:00.000Z");
      const tracker = createServerClockOffsetTracker({
        now: () => localMs,
        smoothingFactor: 0.5,
        deadbandMs: 5_000,
      });

      // Within deadband (+2000ms, -5000ms exact boundary) -> clamped to 0 (never -0)
      expect(tracker.updateFromServerTimestamp(localMs + 2_000, localMs)).toBe(0);
      expect(tracker.getOffsetMs()).toBe(0);
      expect(tracker.serverNowMs(localMs)).toBe(localMs);
      expect(tracker.getSnapshot().offsetMs).toBe(0);
      expect(tracker.getSnapshot().sampleCount).toBe(1);

      const boundaryTracker = createServerClockOffsetTracker({
        now: () => localMs,
        smoothingFactor: 1,
        deadbandMs: 5_000,
      });
      expect(boundaryTracker.updateFromServerTimestamp(localMs - 5_000, localMs)).toBe(0);
      expect(Object.is(boundaryTracker.getOffsetMs(), -0)).toBe(false);
      // Outside deadband (+5001ms) -> reported faithfully
      expect(boundaryTracker.updateFromServerTimestamp(localMs + 5_001, localMs)).toBe(5_001);
      expect(boundaryTracker.serverNowMs(localMs)).toBe(localMs + 5_001);

      // Sustained real skew (+10_000ms) after small initial jitter (+2_000ms) converges past deadband
      // EMA: 2000 + 0.5*(10000 - 2000) = 6000 (> 5000 deadband)
      expect(tracker.updateFromServerTimestamp(localMs + 10_000, localMs)).toBe(6_000);
      expect(tracker.getOffsetMs()).toBe(6_000);

      // Returning inside deadband clamps back to 0: 6000 + 0.5*(1000 - 6000) = 3500 <= 5000
      expect(tracker.updateFromServerTimestamp(localMs + 1_000, localMs)).toBe(0);
      expect(tracker.getOffsetMs()).toBe(0);

      // Extreme finite timestamps whose delta overflows to Infinity are rejected without polluting state
      const beforeOverflow = tracker.getSnapshot();
      expect(tracker.updateFromServerTimestamp(1e308, -1e308)).toBeNull();
      expect(tracker.getSnapshot()).toEqual(beforeOverflow);

      // Invalid deadbandMs (NaN, Infinity, negative) safely defaults to 0
      const nanDeadband = createServerClockOffsetTracker({
        now: () => localMs,
        deadbandMs: Number.NaN,
      });
      expect(nanDeadband.updateFromServerTimestamp(localMs + 250, localMs)).toBe(250);
    });
  });
});

describe("SSR-Safe SPA Hooks (@abeta.dev/core/hooks)", () => {
  const originalConnection = Object.getOwnPropertyDescriptor(navigator, "connection");
  const originalOnLine = Object.getOwnPropertyDescriptor(navigator, "onLine");

  afterEach(() => {
    if (originalConnection) {
      Object.defineProperty(navigator, "connection", originalConnection);
    } else {
      Reflect.deleteProperty(navigator, "connection");
    }
    if (originalOnLine) {
      Object.defineProperty(navigator, "onLine", originalOnLine);
    }
  });

  it("useConnectionQuality reads navigator.connection & online/offline reactively", () => {
    expect(SSR_DEFAULT_CONNECTION_QUALITY).toEqual({
      online: true,
      effectiveType: "unknown",
      saveData: false,
      downlink: null,
      rtt: null,
      isSlow: false,
      quality: "good",
    });

    const changeListeners = new Set<() => void>();
    const connState = {
      effectiveType: "2g",
      saveData: false,
      downlink: 0.5,
      rtt: 400,
      addEventListener: (_: string, fn: () => void) => changeListeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => changeListeners.delete(fn),
    };

    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    Object.defineProperty(navigator, "connection", { value: connState, configurable: true });

    function Probe() {
      const info = useConnectionQuality();
      return (
        <div
          data-testid="conn"
          data-online={String(info.online)}
          data-type={info.effectiveType}
          data-quality={info.quality}
          data-savedata={String(info.saveData)}
        />
      );
    }

    const { unmount } = render(<Probe />);
    const el = screen.getByTestId("conn");
    expect(el.getAttribute("data-online")).toBe("true");
    expect(el.getAttribute("data-type")).toBe("2g");
    expect(el.getAttribute("data-quality")).toBe("slow");

    act(() => {
      connState.effectiveType = "4g";
      connState.downlink = 10;
      changeListeners.forEach((fn) => fn());
    });
    expect(el.getAttribute("data-quality")).toBe("good");

    // downlink === 0 while online must classify as "slow" (not "good")
    act(() => {
      connState.effectiveType = "4g";
      connState.downlink = 0;
      changeListeners.forEach((fn) => fn());
    });
    expect(el.getAttribute("data-quality")).toBe("slow");

    act(() => {
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
      window.dispatchEvent(new Event("offline"));
    });
    expect(el.getAttribute("data-quality")).toBe("offline");

    unmount();
    expect(changeListeners.size).toBe(0);
  });

  it("useConnectionQuality preserves referential stability when change events have unchanged metrics", () => {
    const changeListeners = new Set<() => void>();
    const connState = {
      effectiveType: "4g",
      saveData: false,
      downlink: 10,
      rtt: 50,
      addEventListener: (_: string, fn: () => void) => changeListeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => changeListeners.delete(fn),
    };
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    Object.defineProperty(navigator, "connection", { value: connState, configurable: true });

    let renderCount = 0;
    let lastSnapshot: ReturnType<typeof useConnectionQuality> | null = null;
    function RenderCounter() {
      renderCount += 1;
      lastSnapshot = useConnectionQuality();
      return <div data-testid="stable-conn">{lastSnapshot.quality}</div>;
    }

    render(<RenderCounter />);
    const countAfterMount = renderCount;
    const snapshotAfterMount = lastSnapshot;

    // Dispatching change with identical attributes must NOT trigger re-render
    act(() => {
      changeListeners.forEach((fn) => fn());
    });
    expect(renderCount).toBe(countAfterMount);
    expect(lastSnapshot).toBe(snapshotAfterMount);
  });

  it("useConnectionQuality classifies high RTT as slow and survives throwing navigator.connection getters", () => {
    const connState = {
      effectiveType: "4g",
      saveData: false,
      downlink: 10,
      rtt: 650,
      addEventListener: () => {
        throw new Error("Restricted WebView");
      },
      removeEventListener: () => {
        throw new Error("Restricted WebView");
      },
    };
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    Object.defineProperty(navigator, "connection", { value: connState, configurable: true });

    function RttProbe() {
      const info = useConnectionQuality();
      return <div data-testid="rtt-probe">{`${info.quality}:${info.isSlow}`}</div>;
    }

    const { unmount } = render(<RttProbe />);
    expect(screen.getByTestId("rtt-probe")).toHaveTextContent("slow:true");
    expect(() => unmount()).not.toThrow();
  });

  it("useTableKeyboardNav supports ArrowUp/ArrowDown/Home/End/Enter/Space and Vim keys", () => {
    const activated: number[] = [];

    function ListDemo({ enableVimKeys = false }: { enableVimKeys?: boolean }) {
      const rows = ["Alpha", "Beta", "Gamma"];
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        loop: true,
        enableVimKeys,
        onActivate: (idx) => activated.push(idx),
      });

      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...nav.getRowProps(idx)}>
              {label}
              <button type="button">Action {label}</button>
            </div>
          ))}
        </div>
      );
    }

    render(<ListDemo enableVimKeys />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveAttribute("tabindex", "0");
    expect(items[1]).toHaveAttribute("tabindex", "-1");

    items[0]?.focus();
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    expect(items[1]).toHaveAttribute("tabindex", "0");

    fireEvent.keyDown(items[1]!, { key: "End" });
    expect(items[2]).toHaveFocus();

    // Wrap around with loop: true
    fireEvent.keyDown(items[2]!, { key: "ArrowDown" });
    expect(items[0]).toHaveFocus();

    // Vim j/k navigation
    fireEvent.keyDown(items[0]!, { key: "j" });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1]!, { key: "k" });
    expect(items[0]).toHaveFocus();

    // Home & Enter / Space activation
    fireEvent.keyDown(items[0]!, { key: "Enter" });
    fireEvent.keyDown(items[0]!, { key: " " });
    expect(activated).toEqual([0, 0]);

    // Pressing Enter on nested button must NOT hijack nested button activation
    const nestedBtn = screen.getByRole("button", { name: "Action Alpha" });
    fireEvent.keyDown(nestedBtn, { key: "Enter" });
    expect(activated).toEqual([0, 0]);
  });

  it("useTableKeyboardNav keeps stable per-row ref identities and ignores IME composition & nested composite widgets", () => {
    const refSnapshots: Array<Array<(node: HTMLElement | null) => void>> = [];

    function StabilityDemo() {
      const rows = ["Row 0", "Row 1"];
      const nav = useTableKeyboardNav({ rowCount: rows.length });
      const rowProps = rows.map((_, idx) => nav.getRowProps(idx));
      refSnapshots.push(rowProps.map((p) => p.ref));

      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...rowProps[idx]}>
              <span>{label}</span>
              <div role="listbox" aria-label={`Menu ${idx}`} tabIndex={0}>
                Option A
              </div>
              <div role="slider" aria-label={`Slider ${idx}`} aria-valuenow={50} tabIndex={0} />
            </div>
          ))}
        </div>
      );
    }

    render(<StabilityDemo />);
    const items = screen.getAllByRole("listitem");
    items[0]?.focus();

    // IME composing event must be ignored
    fireEvent.keyDown(items[0]!, { key: "ArrowDown", isComposing: true });
    expect(items[0]).toHaveAttribute("tabindex", "0");

    // Nested listbox and slider ArrowDown/Home/End must NOT be hijacked by row nav
    const listbox = screen.getByRole("listbox", { name: "Menu 0" });
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    expect(items[0]).toHaveAttribute("tabindex", "0");

    const slider = screen.getByRole("slider", { name: "Slider 0" });
    fireEvent.keyDown(slider, { key: "End" });
    expect(items[0]).toHaveAttribute("tabindex", "0");

    // Move to row 1 and verify ref callbacks kept identical function references across renders
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(items[1]).toHaveAttribute("tabindex", "0");
    expect(refSnapshots.length).toBeGreaterThanOrEqual(2);
    const firstRefs = refSnapshots[0]!;
    const latestRefs = refSnapshots.at(-1)!;
    expect(latestRefs[0]).toBe(firstRefs[0]);
    expect(latestRefs[1]).toBe(firstRefs[1]);
  });

  it("useTableKeyboardNav skips preventDefault without onActivate, ignores nested ARIA controls, guards NaN index, and keeps stable onFocus/handleKeyDown", () => {
    const focusHandlerSnapshots: Array<Array<() => void>> = [];
    const keyDownSnapshots: Array<(e: React.KeyboardEvent) => void> = [];

    function HardenedTableDemo() {
      const rows = ["Row 0", "Row 1"];
      const nav = useTableKeyboardNav({ rowCount: rows.length, initialIndex: Number.NaN });
      const rowProps = rows.map((_, idx) => nav.getRowProps(idx));
      focusHandlerSnapshots.push(rowProps.map((p) => p.onFocus));
      keyDownSnapshots.push(nav.handleKeyDown);

      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...rowProps[idx]}>
              <span>{label}</span>
              <span role="checkbox" aria-checked="false" tabIndex={0}>
                Check {idx}
              </span>
              <span role="switch" aria-checked="false" tabIndex={0}>
                Switch {idx}
              </span>
              <span role="tab" tabIndex={0}>
                Tab {idx}
              </span>
            </div>
          ))}
        </div>
      );
    }

    render(<HardenedTableDemo />);
    const items = screen.getAllByRole("listitem");
    // NaN initialIndex safely clamps to 0 (row 0 remains tabbable)
    expect(items[0]).toHaveAttribute("tabindex", "0");

    // Space without onActivate must NOT call preventDefault()
    const spaceEvt = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    items[0]!.dispatchEvent(spaceEvt);
    expect(spaceEvt.defaultPrevented).toBe(false);

    // Nested checkbox/switch/tab ArrowDown must NOT move active row
    fireEvent.keyDown(screen.getByRole("checkbox", { name: "Check 0" }), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("switch", { name: "Switch 0" }), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("tab", { name: "Tab 0" }), { key: "ArrowDown" });
    expect(items[0]).toHaveAttribute("tabindex", "0");

    // Move active row and verify onFocus & handleKeyDown kept identical function references
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(items[1]).toHaveAttribute("tabindex", "0");
    expect(focusHandlerSnapshots[0]![0]).toBe(focusHandlerSnapshots.at(-1)![0]);
    expect(keyDownSnapshots[0]).toBe(keyDownSnapshots.at(-1));
  });

  it("useTableKeyboardNav supports global window shortcut mode (j/k, / search focus, drawer ArrowLeft/ArrowRight) while ignoring editable inputs and ARIA controls", () => {
    const onActiveIndexChange = vi.fn();
    const onDrawerPrev = vi.fn();
    const onDrawerNext = vi.fn();

    function WindowNavDemo({
      drawerOpen = false,
      disabled = false,
    }: {
      drawerOpen?: boolean;
      disabled?: boolean;
    }) {
      const searchRef = React.useRef<HTMLInputElement | null>(null);
      const rows = ["Row A", "Row B", "Row C"];
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        loop: true,
        listenOnWindow: true,
        searchInputRef: searchRef,
        drawerOpen,
        disabled,
        onActiveIndexChange,
        onDrawerPrev,
        onDrawerNext,
      });

      return (
        <div>
          <input ref={searchRef} aria-label="Search table" />
          <textarea aria-label="Notes" />
          <select aria-label="Status">
            <option value="open">Open</option>
          </select>
          <div contentEditable suppressContentEditableWarning data-testid="rich-editor">
            <span>Editable child</span>
          </div>
          <div role="textbox" tabIndex={0} aria-label="Custom textbox" />
          <div role="slider" tabIndex={0} aria-label="Volume slider" aria-valuenow={50} />
          <div role="list">
            {rows.map((label, idx) => (
              <div key={label} role="listitem" {...nav.getRowProps(idx)}>
                {label}
              </div>
            ))}
          </div>
        </div>
      );
    }

    const { rerender, unmount } = render(<WindowNavDemo drawerOpen={false} />);
    const items = screen.getAllByRole("listitem");
    const searchInput = screen.getByLabelText("Search table");
    const textarea = screen.getByLabelText("Notes");
    const select = screen.getByLabelText("Status");
    const richEditorChild = screen.getByText("Editable child");
    const customTextbox = screen.getByRole("textbox", { name: "Custom textbox" });
    const volumeSlider = screen.getByRole("slider", { name: "Volume slider" });

    // Global j / k navigate rows even when focus is on document.body (single callback per move)
    fireEvent.keyDown(window, { key: "j" });
    expect(items[1]).toHaveFocus();
    expect(items[1]).toHaveAttribute("tabindex", "0");
    expect(onActiveIndexChange).toHaveBeenCalledTimes(1);
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);

    // Pressing j while focused on a row must NOT double-step
    fireEvent.keyDown(items[1]!, { key: "j" });
    expect(items[2]).toHaveFocus();
    expect(onActiveIndexChange).toHaveBeenCalledTimes(2);
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(2);

    fireEvent.keyDown(window, { key: "k" });
    expect(items[1]).toHaveFocus();
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);

    // ArrowLeft / ArrowRight do NOT fire when drawerOpen === false
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onDrawerPrev).not.toHaveBeenCalled();
    expect(onDrawerNext).not.toHaveBeenCalled();

    // Pressing '/' focuses searchInputRef and prevents default
    const slashEvt = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(slashEvt);
    });
    expect(slashEvt.defaultPrevented).toBe(true);
    expect(searchInput).toHaveFocus();

    // Events inside input / textarea / select / contenteditable / ARIA textbox & slider are completely ignored
    const countBeforeInputs = onActiveIndexChange.mock.calls.length;
    fireEvent.keyDown(searchInput, { key: "j" });
    fireEvent.keyDown(window, { key: "j" }); // searchInput is still document.activeElement
    textarea.focus();
    fireEvent.keyDown(textarea, { key: "k" });
    select.focus();
    fireEvent.keyDown(select, { key: "j" });
    fireEvent.keyDown(richEditorChild, { key: "j" });
    customTextbox.focus();
    fireEvent.keyDown(customTextbox, { key: "j" });
    expect(onActiveIndexChange).toHaveBeenCalledTimes(countBeforeInputs);

    // Blur editable element and enable drawerOpen -> ArrowLeft / ArrowRight step drawer
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(<WindowNavDemo drawerOpen />);
    volumeSlider.focus();
    fireEvent.keyDown(volumeSlider, { key: "ArrowLeft" });
    fireEvent.keyDown(volumeSlider, { key: "ArrowRight" });
    expect(onDrawerPrev).not.toHaveBeenCalled();
    expect(onDrawerNext).not.toHaveBeenCalled();

    volumeSlider.blur();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onDrawerPrev).toHaveBeenCalledTimes(1);
    expect(onDrawerNext).toHaveBeenCalledTimes(1);

    // Modifier keys & disabled mode are ignored
    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    expect(onDrawerNext).toHaveBeenCalledTimes(1);

    rerender(<WindowNavDemo drawerOpen disabled />);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onDrawerPrev).toHaveBeenCalledTimes(1);

    // Unmount detaches window listener cleanly
    unmount();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onDrawerNext).toHaveBeenCalledTimes(1);
  });

  it("useTableKeyboardNav fires onActiveIndexChange ONCE (not twice) per keyboard move in uncontrolled and controlled modes", () => {
    const uncontrolledChanges: number[] = [];
    function UncontrolledList() {
      const rows = ["R0", "R1", "R2"];
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        onActiveIndexChange: (idx) => uncontrolledChanges.push(idx),
      });
      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...nav.getRowProps(idx)}>
              {label}
            </div>
          ))}
        </div>
      );
    }

    const { unmount } = render(<UncontrolledList />);
    const items = screen.getAllByRole("listitem");
    items[0]!.focus();
    uncontrolledChanges.length = 0;

    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    expect(uncontrolledChanges).toEqual([1]);

    fireEvent.keyDown(items[1]!, { key: "End" });
    expect(items[2]).toHaveFocus();
    expect(uncontrolledChanges).toEqual([1, 2]);

    fireEvent.keyDown(items[2]!, { key: "ArrowUp" });
    expect(items[1]).toHaveFocus();
    expect(uncontrolledChanges).toEqual([1, 2, 1]);
    unmount();

    const controlledChanges: number[] = [];
    function ControlledList() {
      const [activeIndex, setActiveIndex] = React.useState(0);
      const rows = ["C0", "C1", "C2"];
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        activeIndex,
        onActiveIndexChange: (idx) => {
          controlledChanges.push(idx);
          setActiveIndex(idx);
        },
      });
      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...nav.getRowProps(idx)}>
              {label}
            </div>
          ))}
        </div>
      );
    }

    render(<ControlledList />);
    const cItems = screen.getAllByRole("listitem");
    cItems[0]!.focus();
    controlledChanges.length = 0;

    fireEvent.keyDown(cItems[0]!, { key: "ArrowDown" });
    expect(cItems[1]).toHaveFocus();
    expect(controlledChanges).toEqual([1]);

    fireEvent.keyDown(cItems[1]!, { key: "Home" });
    expect(cItems[0]).toHaveFocus();
    expect(controlledChanges).toEqual([1, 0]);
  });

  it("useTableKeyboardNav does not desync stateRef when a controlled parent rejects an active index update", () => {
    const requestedIndices: number[] = [];
    function RejectingControlledList() {
      const rows = ["R0", "R1", "R2"];
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        activeIndex: 0,
        onActiveIndexChange: (idx) => {
          requestedIndices.push(idx);
          // Deliberately reject the update (activeIndex remains 0)
        },
      });
      return (
        <div role="list">
          {rows.map((label, idx) => (
            <div key={label} role="listitem" {...nav.getRowProps(idx)}>
              {label}
            </div>
          ))}
        </div>
      );
    }

    render(<RejectingControlledList />);
    const items = screen.getAllByRole("listitem");
    items[0]!.focus();
    requestedIndices.length = 0;

    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    fireEvent.keyDown(items[0]!, { key: "ArrowDown" });
    // Because parent kept activeIndex at 0, BOTH ArrowDown presses must request index 1 (never phantom index 2)
    expect(requestedIndices).toEqual([1, 1]);
  });

  it("useTableKeyboardNav supports initialIndex=-1 unengaged state and global window Enter onSelect without hijacking buttons/links", () => {
    const selected: number[] = [];

    function UnengagedWindowNav({ rows }: { rows: string[] }) {
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        initialIndex: -1,
        listenOnWindow: true,
        onSelect: (idx) => selected.push(idx),
      });

      return (
        <div>
          <span data-testid="active-idx">{nav.activeIndex}</span>
          <button type="button" onClick={() => nav.setActiveIndex(-1)}>
            Clear
          </button>
          <a href="#settings">Settings</a>
          <div role="list">
            {rows.map((label, idx) => (
              <div key={label} role="listitem" {...nav.getRowProps(idx)}>
                {label}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Start empty (0 rows) and hydrate asynchronously -> remains unengaged (-1)
    const { rerender } = render(<UnengagedWindowNav rows={[]} />);
    expect(screen.getByTestId("active-idx")).toHaveTextContent("-1");

    rerender(<UnengagedWindowNav rows={["Row 0", "Row 1", "Row 2"]} />);
    expect(screen.getByTestId("active-idx")).toHaveTextContent("-1");

    const items = screen.getAllByRole("listitem");
    expect(items[0]).not.toHaveAttribute("data-active-row");
    expect(items[0]).toHaveAttribute("tabindex", "0");
    expect(items[1]).toHaveAttribute("tabindex", "-1");

    // Enter while activeIndex === -1 does NOT call onSelect
    const enterUnengaged = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(enterUnengaged);
    });
    expect(enterUnengaged.defaultPrevented).toBe(false);
    expect(selected).toEqual([]);

    // First 'j' engages index 0
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByTestId("active-idx")).toHaveTextContent("0");
    expect(items[0]).toHaveAttribute("data-active-row", "true");

    // Enter on window fires onSelect(0) once
    (document.activeElement as HTMLElement | null)?.blur();
    const enterWindow = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(enterWindow);
    });
    expect(enterWindow.defaultPrevented).toBe(true);
    expect(selected).toEqual([0]);

    // Move to index 1 and press Enter directly on the focused row -> fires ONCE (no window double-fire)
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByTestId("active-idx")).toHaveTextContent("1");
    fireEvent.keyDown(items[1]!, { key: "Enter" });
    expect(selected).toEqual([0, 1]);

    // Enter while focused on an interactive <button> or <a> does NOT hijack it
    const clearBtn = screen.getByRole("button", { name: "Clear" });
    clearBtn.focus();
    fireEvent.keyDown(clearBtn, { key: "Enter" });
    const link = screen.getByRole("link", { name: "Settings" });
    link.focus();
    fireEvent.keyDown(link, { key: "Enter" });
    expect(selected).toEqual([0, 1]);

    // Explicit setActiveIndex(-1) disengages cleanly
    fireEvent.click(clearBtn);
    expect(screen.getByTestId("active-idx")).toHaveTextContent("-1");
    clearBtn.blur();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(selected).toEqual([0, 1]);
  });

  it("useTableKeyboardNav skips window Enter onSelect on nested ARIA widgets, open dialogs/drawers, Shift+Enter, key repeat, and clamps empty-table setActiveIndex", () => {
    const selected: number[] = [];

    function HardenedWindowEnter({
      rows,
      drawerOpen = false,
    }: {
      rows: string[];
      drawerOpen?: boolean;
    }) {
      const nav = useTableKeyboardNav({
        rowCount: rows.length,
        initialIndex: 0,
        listenOnWindow: true,
        drawerOpen,
        onSelect: (idx) => selected.push(idx),
      });

      return (
        <div>
          <span data-testid="hardened-idx">{nav.activeIndex}</span>
          <button type="button" onClick={() => nav.setActiveIndex(5)}>
            Jump Out Of Bounds
          </button>
          <div role="treeitem" aria-selected="false" tabIndex={0}>Tree Item</div>
          <div role="listbox" tabIndex={0}>Listbox</div>
          <div role="menu" tabIndex={0}>Menu</div>
          <div role="menuitemcheckbox" aria-checked="false" tabIndex={0}>Menu Check</div>
          <div role="menuitemradio" aria-checked="false" tabIndex={0}>Menu Radio</div>
          <map name="demo-map">
            <area href="#region" alt="Map Region" />
          </map>
          <dialog open data-testid="native-dialog">
            <div tabIndex={-1} data-testid="native-dialog-body">Native Dialog Content</div>
          </dialog>
          <div role="dialog" aria-label="Modal Dialog">
            <div tabIndex={-1} data-testid="aria-dialog-body">ARIA Dialog Content</div>
          </div>
          <div role="alertdialog" aria-label="Confirm Dialog">
            <div tabIndex={-1} data-testid="alert-dialog-body">Alert Dialog Content</div>
          </div>
          <div role="list">
            {rows.map((label, idx) => (
              <div key={label} role="listitem" {...nav.getRowProps(idx)}>
                {label}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Empty table: setActiveIndex(5) clamps to -1 and stays -1 when rows arrive later
    const { rerender } = render(<HardenedWindowEnter rows={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Jump Out Of Bounds" }));
    expect(screen.getByTestId("hardened-idx")).toHaveTextContent("-1");
    rerender(<HardenedWindowEnter rows={["R0", "R1"]} />);
    expect(screen.getByTestId("hardened-idx")).toHaveTextContent("-1");

    // Engage row 0
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByTestId("hardened-idx")).toHaveTextContent("0");

    // Shift+Enter and repeat Enter must not trigger onSelect
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(selected).toEqual([]);

    // drawerOpen=true blocks window Enter onSelect
    rerender(<HardenedWindowEnter rows={["R0", "R1"]} drawerOpen />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(selected).toEqual([]);
    rerender(<HardenedWindowEnter rows={["R0", "R1"]} drawerOpen={false} />);

    // Nested ARIA interactive widgets & area[href] must not be hijacked
    const interactiveTargets = [
      screen.getByRole("treeitem"),
      screen.getByRole("listbox"),
      screen.getByRole("menu"),
      screen.getByRole("menuitemcheckbox"),
      screen.getByRole("menuitemradio"),
      screen.getByAltText("Map Region"),
    ];
    for (const el of interactiveTargets) {
      el.focus();
      fireEvent.keyDown(el, { key: "Enter" });
    }
    expect(selected).toEqual([]);

    // Focus/target inside open <dialog>, [role=dialog], or [role=alertdialog] must not trigger onSelect
    for (const testId of ["native-dialog-body", "aria-dialog-body", "alert-dialog-body"]) {
      const dialogNode = screen.getByTestId(testId);
      dialogNode.focus();
      fireEvent.keyDown(dialogNode, { key: "Enter" });
      fireEvent.keyDown(window, { key: "Enter" });
    }
    expect(selected).toEqual([]);

    // Outside dialogs/widgets, plain Enter triggers onSelect once
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(selected).toEqual([0]);
  });

  it("safeOAuthRedirectUrl rejects leading and trailing dot hostnames to preserve exact-host pinning", () => {
    const allowed = ["accounts.example.com", "auth.provider.org"];
    expect(safeOAuthRedirectUrl("https://accounts.example.com/callback", allowed)).toBe(
      "https://accounts.example.com/callback"
    );
    expect(safeOAuthRedirectUrl("https://.accounts.example.com/callback", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com./callback", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts.example.com../callback", allowed)).toBeNull();
    expect(safeOAuthRedirectUrl("https://accounts..example.com/cb", allowed)).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://accounts..example.com/cb", allowed, {
        allowSubdomains: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://accounts.example.com./callback", allowed, {
        allowSubdomains: false,
      })
    ).toBeNull();
    expect(
      safeOAuthRedirectUrl("https://.auth.provider.org/callback", allowed, {
        allowSubdomains: false,
      })
    ).toBeNull();
  });
});
