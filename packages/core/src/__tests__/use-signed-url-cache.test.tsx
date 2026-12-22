import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import {
  useSignedUrlCache,
  type SignedUrlEntry,
} from "../hooks/use-signed-url-cache";
import { useSignedUrlCache as uiUseSignedUrlCache } from "@abeta.dev/ui/hooks";

describe("useSignedUrlCache (@abeta.dev/core/hooks)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is re-exported transparently from @abeta.dev/ui/hooks", () => {
    expect(uiUseSignedUrlCache).toBe(useSignedUrlCache);
  });

  it("chunks large ID lists by batchSize, deduplicates IDs, and ignores empty strings", async () => {
    const nowMs = 1_000_000;
    const resolveBatch = vi.fn(async (ids: string[]) => {
      const out: Record<string, SignedUrlEntry> = {};
      for (const id of ids) {
        out[id] = { url: `https://cdn.example.com/${id}`, expiresAtMs: nowMs + 300_000 };
      }
      return out;
    });

    const ids = ["", "m1", "m2", "m1", "m3", "m4", "m5", ""];
    const { result } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        ids,
        batchSize: 2,
        now: () => nowMs,
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(resolveBatch).toHaveBeenCalledTimes(3);
    expect(resolveBatch.mock.calls[0]?.[0]).toEqual(["m1", "m2"]);
    expect(resolveBatch.mock.calls[1]?.[0]).toEqual(["m3", "m4"]);
    expect(resolveBatch.mock.calls[2]?.[0]).toEqual(["m5"]);
    expect(result.current.getUrl("m1")).toBe("https://cdn.example.com/m1");
    expect(result.current.getUrl("m5")).toBe("https://cdn.example.com/m5");
    expect(result.current.entries.size).toBe(5);
    expect(result.current.isLoading).toBe(false);
  });

  it("refreshes entries proactively before expiry using refreshSkewMs", async () => {
    let nowMs = 10_000;
    let version = 1;
    const resolveBatch = vi.fn(async (ids: string[]) => {
      const v = version;
      version += 1;
      const out: Record<string, SignedUrlEntry> = {};
      for (const id of ids) {
        out[id] = {
          url: `https://cdn.example.com/${id}?v=${v}`,
          expiresAtMs: nowMs + 120_000,
        };
      }
      return out;
    });

    const { result } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        ids: ["img-1"],
        refreshSkewMs: 60_000,
        now: () => nowMs,
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(resolveBatch).toHaveBeenCalledTimes(1);
    expect(result.current.getUrl("img-1")).toBe("https://cdn.example.com/img-1?v=1");

    // Advance 59s -> still before refreshSkewMs window
    nowMs += 59_000;
    await act(async () => {
      vi.advanceTimersByTime(59_000);
      await Promise.resolve();
    });
    expect(resolveBatch).toHaveBeenCalledTimes(1);

    // Advance 1s -> hits refreshAtMs (120_000 - 60_000 = 60_000ms)
    nowMs += 1_000;
    await act(async () => {
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
    });
    expect(resolveBatch).toHaveBeenCalledTimes(2);
    expect(result.current.getUrl("img-1")).toBe("https://cdn.example.com/img-1?v=2");
  });

  it("handles short TTLs (<= refreshSkewMs) without tight-looping and hides fully expired URLs", async () => {
    let nowMs = 5_000;
    let calls = 0;
    const resolveBatch = vi.fn(async (ids: string[]) => {
      calls += 1;
      const out: Record<string, SignedUrlEntry> = {};
      for (const id of ids) {
        out[id] = {
          url: `https://cdn.example.com/${id}?c=${calls}`,
          expiresAtMs: nowMs + 20_000,
        };
      }
      return out;
    });

    const { result } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        ids: ["short-1"],
        refreshSkewMs: 60_000,
        now: () => nowMs,
      })
    );

    await act(async () => {
      await Promise.resolve();
    });
    // Must not double-fetch immediately at t=0
    expect(resolveBatch).toHaveBeenCalledTimes(1);

    // Refreshes halfway through the 20s short TTL (10s)
    nowMs += 10_000;
    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(resolveBatch).toHaveBeenCalledTimes(2);
    expect(result.current.getUrl("short-1")).toBe("https://cdn.example.com/short-1?c=2");

    // After full expiry without refresh, getUrl/getEntry return undefined
    nowMs += 30_000;
    expect(result.current.getUrl("short-1")).toBeUndefined();
    expect(result.current.getEntry("short-1")).toBeUndefined();
  });

  it("evicts least-recently-written entries when exceeding maxEntries and when maxEntries shrinks", async () => {
    const nowMs = 1_000;
    const resolveBatch = vi.fn(async (ids: string[]) => {
      const out: Record<string, SignedUrlEntry> = {};
      for (const id of ids) {
        out[id] = { url: `https://cdn.example.com/${id}`, expiresAtMs: nowMs + 600_000 };
      }
      return out;
    });

    const { result, rerender } = renderHook(
      ({ maxEntries }) =>
        useSignedUrlCache({
          resolveBatch,
          maxEntries,
          now: () => nowMs,
        }),
      { initialProps: { maxEntries: 3 } }
    );

    await act(async () => {
      await result.current.ensure(["a", "b", "c"]);
    });
    expect(Array.from(result.current.entries.keys())).toEqual(["a", "b", "c"]);

    await act(async () => {
      await result.current.ensure(["d"]);
    });
    expect(Array.from(result.current.entries.keys())).toEqual(["b", "c", "d"]);
    expect(result.current.getUrl("a")).toBeUndefined();

    // Shrinking maxEntries trims oldest entries
    rerender({ maxEntries: 1 });
    expect(Array.from(result.current.entries.keys())).toEqual(["d"]);
  });

  it("coalesces concurrent ensure calls for overlapping IDs into a single resolveBatch call", async () => {
    const nowMs = 1_000;
    let resolveFirst!: (val: Record<string, SignedUrlEntry>) => void;
    const resolveBatch = vi.fn(
      (ids: string[]) =>
        new Promise<Record<string, SignedUrlEntry>>((resolve) => {
          resolveFirst = resolve;
          expect(ids).toEqual(["a", "b"]);
        })
    );

    const { result } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        now: () => nowMs,
      })
    );

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.ensure(["a", "b"]);
      p2 = result.current.ensure(["b", "a"]);
    });

    expect(resolveBatch).toHaveBeenCalledTimes(1);
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      resolveFirst({
        a: { url: "https://cdn.example.com/a", expiresAtMs: nowMs + 300_000 },
        b: { url: "https://cdn.example.com/b", expiresAtMs: nowMs + 300_000 },
      });
      await Promise.all([p1, p2]);
    });

    expect(result.current.getUrl("a")).toBe("https://cdn.example.com/a");
    expect(result.current.getUrl("b")).toBe("https://cdn.example.com/b");
    expect(result.current.isLoading).toBe(false);
  });

  it("supports invalidate(id) on 403/media error, discards stale in-flight responses, and honors refetch: false", async () => {
    const nowMs = 1_000;
    const resolvers: Array<(val: Record<string, SignedUrlEntry>) => void> = [];
    const resolveBatch = vi.fn(
      () =>
        new Promise<Record<string, SignedUrlEntry>>((resolve) => {
          resolvers.push(resolve);
        })
    );

    const { result } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        now: () => nowMs,
      })
    );

    // Start initial in-flight request #1 for "asset-1"
    act(() => {
      void result.current.ensure(["asset-1"]);
    });
    expect(resolveBatch).toHaveBeenCalledTimes(1);

    // Invalidate while request #1 is still in flight -> immediately launches request #2
    act(() => {
      result.current.invalidate("asset-1");
    });
    expect(resolveBatch).toHaveBeenCalledTimes(2);

    // Request #2 resolves first with fresh URL
    await act(async () => {
      resolvers[1]?.({
        "asset-1": { url: "https://cdn.example.com/fresh", expiresAtMs: nowMs + 300_000 },
      });
      await Promise.resolve();
    });
    expect(result.current.getUrl("asset-1")).toBe("https://cdn.example.com/fresh");

    // Stale request #1 resolves late -> MUST NOT overwrite fresh URL
    await act(async () => {
      resolvers[0]?.({
        "asset-1": { url: "https://cdn.example.com/stale-403", expiresAtMs: nowMs + 300_000 },
      });
      await Promise.resolve();
    });
    expect(result.current.getUrl("asset-1")).toBe("https://cdn.example.com/fresh");

    // Invalidate with refetch: false evicts without firing another network call
    act(() => {
      result.current.invalidate("asset-1", { refetch: false });
    });
    expect(result.current.getUrl("asset-1")).toBeUndefined();
    expect(resolveBatch).toHaveBeenCalledTimes(2);
  });

  it("aborts in-flight requests on unmount and clear(), and reports non-abort errors via onError", async () => {
    const nowMs = 1_000;
    const capturedSignals: AbortSignal[] = [];
    const onError = vi.fn();

    const resolveBatch = vi.fn((ids: string[], signal: AbortSignal) => {
      capturedSignals.push(signal);
      if (ids[0] === "fail") {
        return Promise.reject(new Error("signing failed"));
      }
      return new Promise<Record<string, SignedUrlEntry>>(() => {
        // intentionally pending until aborted
      });
    });

    const { result, unmount } = renderHook(() =>
      useSignedUrlCache({
        resolveBatch,
        onError,
        now: () => nowMs,
      })
    );

    await act(async () => {
      await result.current.ensure(["fail"]);
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0].message).toBe("signing failed");
    expect(onError.mock.calls[0]?.[1]).toEqual(["fail"]);

    // Pending request aborted on clear()
    act(() => {
      void result.current.ensure(["pending-1"]);
    });
    expect(capturedSignals[1]?.aborted).toBe(false);
    act(() => {
      result.current.clear();
    });
    expect(capturedSignals[1]?.aborted).toBe(true);
    expect(result.current.isLoading).toBe(false);

    // Pending request aborted on unmount
    act(() => {
      void result.current.ensure(["pending-2"]);
    });
    expect(capturedSignals[2]?.aborted).toBe(false);
    unmount();
    expect(capturedSignals[2]?.aborted).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("ignores invalid entries in batch responses, respects enabled: false, and renders safely under SSR", async () => {
    const resolveBatch = vi.fn(async () => ({
      badEmpty: { url: "   ", expiresAtMs: 999_999 },
      badJs: { url: "javascript:alert(1)", expiresAtMs: 999_999 },
      badData: { url: "data:text/html,<script>alert(1)</script>", expiresAtMs: 999_999 },
      badExpiry: { url: "https://cdn.example.com/x", expiresAtMs: Number.NaN },
      missing: null,
      good: { url: "https://cdn.example.com/good", expiresAtMs: 999_999 },
    }));

    const { result, rerender } = renderHook(
      ({ enabled }) =>
        useSignedUrlCache({
          resolveBatch,
          ids: ["badEmpty", "badJs", "badData", "badExpiry", "missing", "good"],
          enabled,
          now: () => 1_000,
        }),
      { initialProps: { enabled: false } }
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(resolveBatch).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.entries.size).toBe(1);
    expect(result.current.getUrl("good")).toBe("https://cdn.example.com/good");
    expect(result.current.getUrl("badEmpty")).toBeUndefined();
    expect(result.current.getUrl("badJs")).toBeUndefined();
    expect(result.current.getUrl("badData")).toBeUndefined();
    expect(result.current.getUrl("badExpiry")).toBeUndefined();

    function SsrHarness() {
      const cache = useSignedUrlCache({
        resolveBatch: async () => ({}),
        ids: ["a"],
      });
      return <div data-loading={String(cache.isLoading)}>{cache.entries.size}</div>;
    }
    const html = renderToString(<SsrHarness />);
    expect(html).toContain('data-loading="false"');
  });

  it("handles React StrictMode double-mount and schedules remaining pre-expiry timers even when an earlier ID fails refresh", async () => {
    let nowMs = 10_000;
    let call = 0;
    let failDueNow = false;
    const resolveBatch = vi.fn(async (ids: string[]) => {
      call += 1;
      if (failDueNow && ids.includes("due-now")) {
        throw new Error("transient refresh error");
      }
      const out: Record<string, SignedUrlEntry> = {};
      for (const id of ids) {
        out[id] = {
          url: `https://cdn.example.com/${id}?c=${call}`,
          expiresAtMs: id === "due-now" ? nowMs + 70_000 : nowMs + 100_000,
        };
      }
      return out;
    });

    const onError = vi.fn();
    const { result } = renderHook(
      () =>
        useSignedUrlCache({
          resolveBatch,
          ids: ["due-now", "later"],
          refreshSkewMs: 60_000,
          now: () => nowMs,
          onError,
        }),
      { wrapper: React.StrictMode }
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.getUrl("later")).toContain("later");

    // Advance 10s: due-now hits refresh and fails, later must STILL refresh at +40s
    failDueNow = true;
    nowMs += 10_000;
    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(onError).toHaveBeenCalled();

    const callsBeforeLater = resolveBatch.mock.calls.length;
    nowMs += 30_000;
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
    });
    expect(resolveBatch.mock.calls.length).toBeGreaterThan(callsBeforeLater);
  });
});
