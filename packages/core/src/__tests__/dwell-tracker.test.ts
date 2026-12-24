import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createDwellTracker,
  DEFAULT_DWELL_MIN_MS,
  DEFAULT_DWELL_MIN_RATIO,
} from "../index";
import { createDwellTracker as createFromUtils } from "../utils";

describe("createDwellTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("exports defaults and factory identically from root and ./utils", () => {
    expect(createFromUtils).toBe(createDwellTracker);
    expect(DEFAULT_DWELL_MIN_RATIO).toBe(0.5);
    expect(DEFAULT_DWELL_MIN_MS).toBe(400);
  });

  it("fires onDwell once per ID after continuous dwell >= minRatio for >= minDwellMs", () => {
    const onDwell = vi.fn();
    const tracker = createDwellTracker({
      onDwell,
      isDocumentVisible: () => true,
      isWindowFocused: () => true,
    });

    tracker.observe("item-1", 0.49);
    expect(tracker.isPending("item-1")).toBe(false);

    tracker.observe("item-1", 0.5);
    expect(tracker.isPending("item-1")).toBe(true);

    vi.advanceTimersByTime(300);
    // Repeated observations above threshold must not reset the timer
    tracker.observe("item-1", 0.9);
    vi.advanceTimersByTime(100);

    expect(onDwell).toHaveBeenCalledTimes(1);
    expect(onDwell).toHaveBeenCalledWith("item-1");
    expect(tracker.hasDwelled("item-1")).toBe(true);
    expect(tracker.isPending("item-1")).toBe(false);

    // Subsequent observations for the same ID never fire again
    tracker.observe("item-1", 0);
    tracker.observe("item-1", 1);
    vi.advanceTimersByTime(1000);
    expect(onDwell).toHaveBeenCalledTimes(1);
  });

  it("cancels pending timer cleanly when leaving viewport, hiding tab, or blurring window", () => {
    const onDwell = vi.fn();
    const tracker = createDwellTracker({
      onDwell,
      isDocumentVisible: () => true,
      isWindowFocused: () => true,
    });

    // Leave viewport before 400ms
    tracker.observe("a", 0.8);
    vi.advanceTimersByTime(250);
    tracker.observe("a", 0.2);
    expect(tracker.isPending("a")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(onDwell).not.toHaveBeenCalled();

    // Hide tab before 400ms -> timer cancelled; showing tab re-arms full 400ms
    tracker.observe("b", 0.9);
    vi.advanceTimersByTime(300);
    tracker.setDocumentVisible(false);
    expect(tracker.isPending("b")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(onDwell).not.toHaveBeenCalled();

    tracker.setDocumentVisible(true);
    expect(tracker.isPending("b")).toBe(true);
    vi.advanceTimersByTime(399);
    expect(onDwell).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDwell).toHaveBeenCalledWith("b");

    // Blur window cancels pending timer; focus re-arms
    onDwell.mockClear();
    tracker.observe("c", 0.7);
    vi.advanceTimersByTime(200);
    tracker.setWindowFocused(false);
    expect(tracker.isPending("c")).toBe(false);
    vi.advanceTimersByTime(600);
    expect(onDwell).not.toHaveBeenCalled();

    tracker.setWindowFocused(true);
    vi.advanceTimersByTime(400);
    expect(onDwell).toHaveBeenCalledWith("c");
  });

  it("requires both document visibility and window focus before arming via probes + syncEnvironment", () => {
    let visible = false;
    let focused = true;
    const onDwell = vi.fn();
    const tracker = createDwellTracker({
      onDwell,
      isDocumentVisible: () => visible,
      isWindowFocused: () => focused,
    });

    tracker.observe("x", 1);
    expect(tracker.isPending("x")).toBe(false);

    visible = true;
    focused = false;
    tracker.syncEnvironment();
    expect(tracker.isPending("x")).toBe(false);

    focused = true;
    tracker.syncEnvironment();
    expect(tracker.isPending("x")).toBe(true);
    vi.advanceTimersByTime(400);
    expect(onDwell).toHaveBeenCalledWith("x");
  });

  it("supports attachWindowListeners, unobserve, initialDwelledIds, reset, and dispose", () => {
    const onDwell = vi.fn();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const tracker = createDwellTracker({
      onDwell,
      minRatio: 0,
      minDwellMs: 100,
      initialDwelledIds: ["pre-seen"],
    });

    const detach = tracker.attachWindowListeners(window, document);

    tracker.observe("pre-seen", 0.5);
    expect(tracker.isPending("pre-seen")).toBe(false);
    expect(tracker.hasDwelled("pre-seen")).toBe(true);

    tracker.observe("live-1", 0.1);
    expect(tracker.isPending("live-1")).toBe(true);
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(tracker.isPending("live-1")).toBe(false);

    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(tracker.isPending("live-1")).toBe(true);

    window.dispatchEvent(new Event("blur"));
    expect(tracker.isPending("live-1")).toBe(false);

    window.dispatchEvent(new Event("focus"));
    expect(tracker.isPending("live-1")).toBe(true);
    tracker.unobserve("live-1");
    expect(tracker.isPending("live-1")).toBe(false);

    tracker.observe("live-2", 0.5);
    tracker.reset(["live-3"]);
    expect(tracker.isPending("live-2")).toBe(false);
    expect(tracker.hasDwelled("pre-seen")).toBe(false);
    expect(tracker.hasDwelled("live-3")).toBe(true);

    tracker.observe("live-4", 0.8);
    tracker.dispose();
    vi.advanceTimersByTime(500);
    expect(onDwell).not.toHaveBeenCalled();

    // Post-dispose calls are safe no-ops
    tracker.observe("live-5", 1);
    expect(tracker.isPending("live-5")).toBe(false);
    detach();
  });

  it("supports custom injectable timer schedulers and ignores non-finite ratios", () => {
    const callbacks = new Map<number, () => void>();
    let nextId = 1;
    const onDwell = vi.fn();
    const tracker = createDwellTracker({
      onDwell,
      minDwellMs: Number.NaN,
      minRatio: Number.NaN,
      isDocumentVisible: () => true,
      isWindowFocused: () => true,
      scheduler: {
        setTimeout: (cb) => {
          const id = nextId++;
          callbacks.set(id, cb);
          return id;
        },
        clearTimeout: (handle) => {
          callbacks.delete(handle as number);
        },
      },
    });

    tracker.observe("bad", Number.NaN);
    tracker.observe("", 1);
    expect(callbacks.size).toBe(0);

    tracker.observe("ok", 0.5);
    expect(callbacks.size).toBe(1);
    const firstCb = callbacks.values().next().value;
    firstCb?.();
    expect(onDwell).toHaveBeenCalledWith("ok");

    // Synchronous scheduler must not leave isPending stuck true
    const syncOnDwell = vi.fn();
    const syncTracker = createDwellTracker({
      onDwell: syncOnDwell,
      isDocumentVisible: () => true,
      isWindowFocused: () => true,
      scheduler: {
        setTimeout: (cb) => {
          cb();
          return 1;
        },
        clearTimeout: () => {},
      },
    });
    syncTracker.observe("sync-item", 1);
    expect(syncOnDwell).toHaveBeenCalledWith("sync-item");
    expect(syncTracker.isPending("sync-item")).toBe(false);
    expect(syncTracker.hasDwelled("sync-item")).toBe(true);
  });

  it("refreshes focus on pageshow after pagehide and fails closed when document.hasFocus throws", () => {
    const hasFocusSpy = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    const onDwell = vi.fn();
    const tracker = createDwellTracker({ onDwell, minDwellMs: 200 });
    const detach = tracker.attachWindowListeners(window, document);

    tracker.observe("bf-1", 1);
    window.dispatchEvent(new Event("pagehide"));
    expect(tracker.isPending("bf-1")).toBe(false);

    window.dispatchEvent(new Event("pageshow"));
    expect(tracker.isPending("bf-1")).toBe(true);
    vi.advanceTimersByTime(200);
    expect(onDwell).toHaveBeenCalledWith("bf-1");

    hasFocusSpy.mockImplementation(() => {
      throw new Error("blocked");
    });
    tracker.observe("bf-2", 1);
    window.dispatchEvent(new Event("pageshow"));
    expect(tracker.isPending("bf-2")).toBe(false);
    detach();
    tracker.dispose();

    // Window-only listener attachment (targetDocument = null) still recovers from pagehide -> pageshow
    hasFocusSpy.mockReturnValue(true);
    const onDwellNoDoc = vi.fn();
    const winOnlyTracker = createDwellTracker({ onDwell: onDwellNoDoc, minDwellMs: 150 });
    const detachWinOnly = winOnlyTracker.attachWindowListeners(window, null);
    winOnlyTracker.observe("win-only-1", 1);
    window.dispatchEvent(new Event("pagehide"));
    expect(winOnlyTracker.isPending("win-only-1")).toBe(false);
    window.dispatchEvent(new Event("pageshow"));
    expect(winOnlyTracker.isPending("win-only-1")).toBe(true);
    vi.advanceTimersByTime(150);
    expect(onDwellNoDoc).toHaveBeenCalledWith("win-only-1");
    detachWinOnly();
    winOnlyTracker.dispose();
  });
});
