import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useThrottledRoutePing,
  type UseThrottledRoutePingOptions,
} from "../react";
import * as analyticsCore from "../index";

function setDocumentVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: state === "hidden",
  });
}

describe("useThrottledRoutePing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setDocumentVisibility("visible");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setDocumentVisibility("visible");
  });

  it("is exported from @abeta.dev/analytics/react and not leaked into server core @abeta.dev/analytics", () => {
    expect(typeof useThrottledRoutePing).toBe("function");
    expect("useThrottledRoutePing" in analyticsCore).toBe(false);
  });

  it("fires on mount and enforces the default 60s global throttle across route changes", () => {
    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/dashboard",
          onPing,
          now: () => now,
        },
      }
    );

    expect(onPing).toHaveBeenCalledTimes(1);
    expect(onPing).toHaveBeenLastCalledWith("/dashboard");

    // Route change within 60s window is throttled
    now += 30_000;
    rerender({ pathname: "/reports", onPing, now: () => now });
    expect(onPing).toHaveBeenCalledTimes(1);

    // Just before 60s boundary -> still throttled
    now += 29_999;
    rerender({ pathname: "/settings", onPing, now: () => now });
    expect(onPing).toHaveBeenCalledTimes(1);

    // At 60s boundary -> fires again with new pathname
    now += 1;
    rerender({ pathname: "/billing", onPing, now: () => now });
    expect(onPing).toHaveBeenCalledTimes(2);
    expect(onPing).toHaveBeenLastCalledWith("/billing");
  });

  it("supports per-route throttling and custom debounceMs with cancellation on rapid transitions", () => {
    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/orders",
          onPing,
          throttleMs: 10_000,
          debounceMs: 500,
          throttleScope: "per-route",
          now: () => now,
        },
      }
    );

    // Rapid route change cancels /orders debounce timer before 500ms
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onPing).not.toHaveBeenCalled();

    rerender({
      pathname: "/invoices",
      onPing,
      throttleMs: 10_000,
      debounceMs: 500,
      throttleScope: "per-route",
      now: () => now,
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onPing).toHaveBeenCalledTimes(1);
    expect(onPing).toHaveBeenLastCalledWith("/invoices");

    // Distinct route fires immediately under per-route scope within 10s
    now += 2_000;
    rerender({
      pathname: "/orders",
      onPing,
      throttleMs: 10_000,
      debounceMs: 0,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(2);
    expect(onPing).toHaveBeenLastCalledWith("/orders");

    // Returning to /invoices within 10s is throttled
    now += 2_000;
    rerender({
      pathname: "/invoices",
      onPing,
      throttleMs: 10_000,
      debounceMs: 0,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(2);

    // Once 10s elapses for /invoices, it fires again
    now += 6_000;
    rerender({
      pathname: "/invoices",
      onPing,
      throttleMs: 10_000,
      debounceMs: 10,
      throttleScope: "per-route",
      now: () => now,
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(onPing).toHaveBeenCalledTimes(3);
  });

  it("gates pings while hidden and optionally fires on visibilitychange (visible) and focus", () => {
    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    // Start in hidden background tab: initial ping is skipped and does not consume throttle budget
    setDocumentVisibility("hidden");
    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/workspace",
          onPing,
          throttleMs: 5_000,
          pingOnVisible: true,
          pingOnFocus: true,
          now: () => now,
        },
      }
    );
    expect(onPing).not.toHaveBeenCalled();

    // Focus while still hidden is ignored
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onPing).not.toHaveBeenCalled();

    // Tab becomes visible -> fires immediately
    setDocumentVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(onPing).toHaveBeenCalledTimes(1);
    expect(onPing).toHaveBeenLastCalledWith("/workspace");

    // Focus inside throttle window is throttled
    now += 2_000;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onPing).toHaveBeenCalledTimes(1);

    // Update callback & pathname; after throttle window elapses, focus uses latest callback and pathname
    const nextPing = vi.fn();
    now += 1_000;
    rerender({
      pathname: "/workspace/team",
      onPing: nextPing,
      throttleMs: 5_000,
      pingOnVisible: true,
      pingOnFocus: true,
      now: () => now,
    });
    expect(nextPing).not.toHaveBeenCalled();

    now += 2_000;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(nextPing).toHaveBeenCalledTimes(1);
    expect(nextPing).toHaveBeenLastCalledWith("/workspace/team");
  });

  it("respects enabled=false and cleans up timers and listeners on disable and unmount", () => {
    const docAddSpy = vi.spyOn(document, "addEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const winAddSpy = vi.spyOn(window, "addEventListener");
    const winRemoveSpy = vi.spyOn(window, "removeEventListener");

    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    const { rerender, unmount } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/home",
          onPing,
          enabled: false,
          debounceMs: 500,
          pingOnVisible: true,
          pingOnFocus: true,
          now: () => now,
        },
      }
    );

    expect(onPing).not.toHaveBeenCalled();
    expect(docAddSpy).not.toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(winAddSpy).not.toHaveBeenCalledWith("focus", expect.any(Function));

    // Enabling schedules debounce timer and attaches listeners
    rerender({
      pathname: "/home",
      onPing,
      enabled: true,
      debounceMs: 500,
      pingOnVisible: true,
      pingOnFocus: true,
      now: () => now,
    });
    expect(docAddSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(winAddSpy).toHaveBeenCalledWith("focus", expect.any(Function));

    // Unmounting before debounce fires cancels timer and removes all listeners
    unmount();
    act(() => {
      vi.advanceTimersByTime(1_000);
      now += 100_000;
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });

    expect(onPing).not.toHaveBeenCalled();
    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith("focus", expect.any(Function));
  });

  it("isolates sync throws and async Promise rejections, skips empty pathnames, and is StrictMode & SSR safe", async () => {
    const errors: unknown[] = [];
    let shouldReject = false;
    let now = 1_700_000_000_000;

    const onPing = vi.fn((path: string) => {
      if (path === "/sync-boom") {
        throw new Error("sync boom");
      }
      if (shouldReject) {
        return Promise.reject(new Error("async boom"));
      }
      return Promise.resolve();
    });

    const onError = vi.fn((err: unknown) => {
      errors.push(err);
    });

    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <React.StrictMode>{children}</React.StrictMode>
        ),
        initialProps: {
          pathname: "   ",
          onPing,
          onError,
          throttleMs: 1_000,
          now: () => now,
        },
      }
    );

    // Blank pathname ignored
    expect(onPing).not.toHaveBeenCalled();

    // Sync error caught and reported once even under StrictMode
    rerender({ pathname: "/sync-boom", onPing, onError, throttleMs: 1_000, now: () => now });
    expect(onPing).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);

    // Async rejection caught and reported once throttle window expires
    shouldReject = true;
    now += 1_000;
    rerender({ pathname: "/async-boom", onPing, onError, throttleMs: 1_000, now: () => now });
    await act(async () => {
      await Promise.resolve();
    });
    expect(errors).toHaveLength(2);

    // Backward clock skew does not permanently wedge pings
    shouldReject = false;
    now -= 5_000;
    rerender({ pathname: "/recovered", onPing, onError, throttleMs: 1_000, now: () => now });
    expect(onPing).toHaveBeenCalledWith("/recovered");

    // SSR renderToString safety (zero DOM access or callback execution during SSR)
    const ssrPing = vi.fn();
    function SsrProbe() {
      useThrottledRoutePing({
        pathname: "/ssr",
        onPing: ssrPing,
        pingOnVisible: true,
        pingOnFocus: true,
      });
      return <span>ssr-ok</span>;
    }
    const html = renderToString(<SsrProbe />);
    expect(html).toContain("ssr-ok");
    expect(ssrPing).not.toHaveBeenCalled();
  });

  it("caps per-route throttle tracking under high route cardinality and isolates throwing clocks or error handlers", () => {
    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/r/0",
          onPing,
          throttleMs: 60_000,
          throttleScope: "per-route",
          now: () => now,
        },
      }
    );

    // Exercise pruning (> 200 distinct routes) both within window (LRU eviction) and after expiry
    for (let i = 1; i <= 205; i += 1) {
      rerender({
        pathname: `/r/${i}`,
        onPing,
        throttleMs: 60_000,
        throttleScope: "per-route",
        now: () => now,
      });
    }
    expect(onPing).toHaveBeenCalledTimes(206);

    // Evicted earliest route /r/0 is eligible to fire again
    rerender({
      pathname: "/r/0",
      onPing,
      throttleMs: 60_000,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(207);

    // After window elapses, expired routes are pruned cleanly
    now += 65_000;
    rerender({
      pathname: "/r/206",
      onPing,
      throttleMs: 60_000,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(208);

    // Throwing clock, negative throttleMs, omitted onError, and throwing onError never crash
    expect(() => {
      renderHook(() =>
        useThrottledRoutePing({
          pathname: "/faulty-no-handler",
          onPing: () => {
            throw new Error("swallowed");
          },
          throttleMs: -5,
          now: () => {
            throw new Error("broken clock");
          },
        })
      );
      renderHook(() =>
        useThrottledRoutePing({
          pathname: "/faulty-with-throwing-handler",
          onPing: () => {
            throw new Error("ping fail");
          },
          onError: () => {
            throw new Error("reporter fail");
          },
          now: () => Number.NaN,
        })
      );
    }).not.toThrow();
  });

  it("strips query strings, hash fragments, full origins, and control chars to prevent PII/token leakage and enforces true per-route LRU", () => {
    let now = 1_700_000_000_000;
    const onPing = vi.fn();

    const { rerender } = renderHook(
      (props: UseThrottledRoutePingOptions) => useThrottledRoutePing(props),
      {
        initialProps: {
          pathname: "/auth/callback?token=super-secret&email=user@example.com#access_token=jwt123",
          onPing,
          throttleMs: 10_000,
          throttleScope: "per-route",
          now: () => now,
        },
      }
    );

    expect(onPing).toHaveBeenCalledTimes(1);
    expect(onPing).toHaveBeenLastCalledWith("/auth/callback");

    // Different query string on the same route stays throttled (same sanitized path)
    now += 1_000;
    rerender({
      pathname: "/auth/callback?token=other-secret#frag2",
      onPing,
      throttleMs: 10_000,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(1);

    // Full URL with origin/userinfo/query/hash emits pathname only
    rerender({
      pathname: "https://user:pass@app.example.com/reset\r\n?code=999#state=abc",
      onPing,
      throttleMs: 10_000,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(2);
    expect(onPing).toHaveBeenLastCalledWith("/reset");

    // Pure query/hash string with no path is ignored
    rerender({
      pathname: "?secret=1#frag",
      onPing,
      throttleMs: 10_000,
      throttleScope: "per-route",
      now: () => now,
    });
    expect(onPing).toHaveBeenCalledTimes(2);
  });
});
