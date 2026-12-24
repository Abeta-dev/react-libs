import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { useDwellReadObserver } from "../hooks/use-dwell-read-observer";
import { useDwellReadObserver as uiUseDwellReadObserver } from "@abeta.dev/ui/hooks";

class MockIntersectionObserver implements IntersectionObserver {
  static readonly instances: MockIntersectionObserver[] = [];

  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: ReadonlyArray<number>;
  readonly observed = new Set<Element>();
  disconnected = false;
  private readonly cb: IntersectionObserverCallback;

  constructor(cb: IntersectionObserverCallback, init?: IntersectionObserverInit) {
    this.cb = cb;
    this.root = init?.root ?? null;
    this.rootMargin = init?.rootMargin ?? "0px";
    this.thresholds = Array.isArray(init?.threshold)
      ? init.threshold
      : [init?.threshold ?? 0];
    MockIntersectionObserver.instances.push(this);
  }

  observe = vi.fn((el: Element) => {
    this.observed.add(el);
  });

  unobserve = vi.fn((el: Element) => {
    this.observed.delete(el);
  });

  disconnect = vi.fn(() => {
    this.disconnected = true;
    this.observed.clear();
  });

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  emit(target: Element, isIntersecting: boolean, intersectionRatio: number): void {
    const entry = {
      target,
      isIntersecting,
      intersectionRatio,
      boundingClientRect: target.getBoundingClientRect(),
      intersectionRect: target.getBoundingClientRect(),
      rootBounds: null,
      time: Date.now(),
    } as IntersectionObserverEntry;
    this.cb([entry], this);
  }
}

describe("useDwellReadObserver (@abeta.dev/core/hooks)", () => {
  const originalIO = globalThis.IntersectionObserver;
  const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");

  function setVisibilityState(state: DocumentVisibilityState) {
    Object.defineProperty(document, "visibilityState", {
      value: state,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    MockIntersectionObserver.instances.length = 0;
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalIO) {
      vi.stubGlobal("IntersectionObserver", originalIO);
    } else {
      vi.unstubAllGlobals();
    }
    if (originalVisibility) {
      Object.defineProperty(document, "visibilityState", originalVisibility);
    }
  });

  it("is re-exported transparently from @abeta.dev/ui/hooks", () => {
    expect(uiUseDwellReadObserver).toBe(useDwellReadObserver);
  });

  it("fires onRead(id) once per ID only after >=50% visibility for 400ms", () => {
    const onRead = vi.fn();
    const { result } = renderHook(() => useDwellReadObserver({ onRead }));
    const obs = MockIntersectionObserver.instances[0]!;
    expect(obs.thresholds).toEqual([0, 0.5, 1]);

    const el = document.createElement("div");
    act(() => {
      result.current.observe("msg-1", el);
    });
    expect(obs.observe).toHaveBeenCalledWith(el);

    // Below 50% threshold -> must not fire
    act(() => {
      obs.emit(el, true, 0.49);
      vi.advanceTimersByTime(1_000);
    });
    expect(onRead).not.toHaveBeenCalled();

    // >= 50% for 399ms -> not yet
    act(() => {
      obs.emit(el, true, 0.5);
      vi.advanceTimersByTime(399);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Reaches 400ms -> fires once and unobserves element
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledWith("msg-1");
    expect(obs.unobserve).toHaveBeenCalledWith(el);

    // Re-emitting visibility must not double-fire for same ID
    act(() => {
      obs.emit(el, false, 0);
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(1_000);
    });
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it("cancels pending dwell timers when element leaves viewport, tab hides, or window blurs, and re-arms on return", () => {
    const onRead = vi.fn();
    const { result } = renderHook(() => useDwellReadObserver({ onRead, dwellMs: 400 }));
    const obs = MockIntersectionObserver.instances[0]!;
    const el = document.createElement("div");

    act(() => {
      result.current.observe("msg-2", el);
      obs.emit(el, true, 0.75);
      vi.advanceTimersByTime(250);
    });

    // Leaves viewport -> cancels dwell timer
    act(() => {
      obs.emit(el, false, 0);
      vi.advanceTimersByTime(500);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Re-enters viewport, then tab hides at 250ms -> cancels timer
    act(() => {
      obs.emit(el, true, 0.8);
      vi.advanceTimersByTime(250);
      setVisibilityState("hidden");
      vi.advanceTimersByTime(500);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Tab becomes visible again -> requires fresh 400ms dwell
    act(() => {
      setVisibilityState("visible");
      vi.advanceTimersByTime(250);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Window blurs at 250ms -> cancels timer even if document.hasFocus() is not overridden
    act(() => {
      window.dispatchEvent(new Event("blur"));
      vi.advanceTimersByTime(500);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Window regains focus -> fresh 400ms dwell completes and fires onRead
    act(() => {
      window.dispatchEvent(new Event("focus"));
      vi.advanceTimersByTime(399);
    });
    expect(onRead).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledWith("msg-2");
  });

  it("supports observe(id, null), getRef(id) stability, reset(), scopeKey changes, and cleans up on unmount", () => {
    const onRead = vi.fn();
    const { result, rerender, unmount } = renderHook(
      ({ scopeKey }) => useDwellReadObserver({ onRead, scopeKey, dwellMs: 200 }),
      { initialProps: { scopeKey: "thread-1" } }
    );
    const obs = MockIntersectionObserver.instances[0]!;
    const el = document.createElement("div");

    const refA = result.current.getRef("msg-a");
    expect(result.current.getRef("msg-a")).toBe(refA);

    act(() => {
      refA(el);
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(100);
      // Detach before dwell completes -> cancels timer
      result.current.observe("msg-a", null);
      vi.advanceTimersByTime(300);
    });
    expect(onRead).not.toHaveBeenCalled();

    // Re-attach and complete read
    act(() => {
      result.current.observe("msg-a", el);
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(200);
    });
    expect(onRead).toHaveBeenCalledTimes(1);

    // scopeKey change resets readIds and allows re-reporting
    rerender({ scopeKey: "thread-2" });
    act(() => {
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(200);
    });
    expect(onRead).toHaveBeenCalledTimes(2);

    // reset() clears readIds and cancels in-flight timers
    act(() => {
      result.current.reset();
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(100);
    });
    // Unmount disconnects observer and cancels pending timer
    unmount();
    expect(obs.disconnected).toBe(true);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onRead).toHaveBeenCalledTimes(2);
  });

  it("degrades safely when IntersectionObserver is unavailable and renders cleanly under SSR", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const onRead = vi.fn();
    const { result } = renderHook(() => useDwellReadObserver({ onRead, threshold: 1, rootMargin: "10px" }));
    const el = document.createElement("div");
    expect(() => {
      result.current.observe("item-1", el);
      result.current.observe("item-1", null);
    }).not.toThrow();

    function SsrHarness() {
      const { getRef } = useDwellReadObserver({ onRead: () => {} });
      return <div ref={getRef("ssr-1")}>SSR Item</div>;
    }
    const html = renderToString(<SsrHarness />);
    expect(html).toContain("SSR Item");
  });

  it("clamps dwellMs to 32-bit max, cancels timers on pagehide, and bounds refCallbacks in O(1)", () => {
    const onRead = vi.fn();
    const { result } = renderHook(() =>
      useDwellReadObserver({ onRead, dwellMs: 3_000_000_000, scopeKey: "initial" })
    );
    const obs = MockIntersectionObserver.instances[0]!;
    const el = document.createElement("div");

    act(() => {
      result.current.observe("long", el);
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(10_000);
    });
    // Must not overflow 32-bit setTimeout and fire in 1ms
    expect(onRead).not.toHaveBeenCalled();

    // pagehide cancels pending timers
    const onRead2 = vi.fn();
    const { result: r2 } = renderHook(() => useDwellReadObserver({ onRead: onRead2, dwellMs: 400 }));
    const obs2 = MockIntersectionObserver.instances[1]!;
    const el2 = document.createElement("div");
    act(() => {
      r2.current.observe("p1", el2);
      obs2.emit(el2, true, 1);
      vi.advanceTimersByTime(200);
      window.dispatchEvent(new Event("pagehide"));
      vi.advanceTimersByTime(500);
    });
    expect(onRead2).not.toHaveBeenCalled();

    // High-cardinality getRef stays O(1)
    const started = performance.now();
    for (let i = 0; i < 1_500; i += 1) {
      r2.current.getRef(`row-${i}`);
    }
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("recovers focus state on visibilitychange after background-tab mount and on pageshow after bfcache pagehide without requiring a separate focus event", () => {
    // Mount in background tab (hidden + unfocused)
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    const hasFocusSpy = vi.spyOn(document, "hasFocus").mockReturnValue(false);

    const onRead = vi.fn();
    const { result } = renderHook(() => useDwellReadObserver({ onRead, dwellMs: 400 }));
    const obs = MockIntersectionObserver.instances[0]!;
    const el = document.createElement("div");

    act(() => {
      result.current.observe("bg-msg", el);
      obs.emit(el, true, 1);
      vi.advanceTimersByTime(1_000);
    });
    expect(onRead).not.toHaveBeenCalled();

    // User switches to tab: visibilitychange fires while hasFocus() is now true, WITHOUT a separate window focus event
    hasFocusSpy.mockReturnValue(true);
    act(() => {
      setVisibilityState("visible");
      vi.advanceTimersByTime(400);
    });
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledWith("bg-msg");

    // Simulate bfcache lifecycle: pagehide marks unfocused, then pageshow restores visibility without window focus
    const el2 = document.createElement("div");
    act(() => {
      result.current.observe("bfcache-msg", el2);
      obs.emit(el2, true, 1);
      window.dispatchEvent(new Event("pagehide"));
      vi.advanceTimersByTime(1_000);
    });
    expect(onRead).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event("pageshow"));
      vi.advanceTimersByTime(400);
    });
    expect(onRead).toHaveBeenCalledTimes(2);
    expect(onRead).toHaveBeenLastCalledWith("bfcache-msg");

    // Fail-closed when document.hasFocus() throws in restricted frames
    hasFocusSpy.mockImplementation(() => {
      throw new Error("SecurityError: hasFocus blocked");
    });
    const el3 = document.createElement("div");
    expect(() => {
      act(() => {
        result.current.observe("restricted-msg", el3);
        obs.emit(el3, true, 1);
        setVisibilityState("visible");
        vi.advanceTimersByTime(1_000);
      });
    }).not.toThrow();
    expect(onRead).toHaveBeenCalledTimes(2);
  });
});
