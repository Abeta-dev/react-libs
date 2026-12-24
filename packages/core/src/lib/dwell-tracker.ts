/**
 * @file dwell-tracker.ts — Pure visibility- and focus-gated dwell tracker.
 *
 * Fires `onDwell(id)` at most once per ID after it remains continuously visible at or above
 * `minRatio` (default `0.5`) for at least `minDwellMs` (default `400ms`) while the document
 * is visible AND the window is focused. Pure RSC/Node-safe with injectable timers.
 */

/** Default minimum intersection ratio (`0.5` = 50% visible) required to arm dwell timers. */
export const DEFAULT_DWELL_MIN_RATIO = 0.5;

/** Default minimum continuous dwell time in milliseconds (`400ms`). */
export const DEFAULT_DWELL_MIN_MS = 400;

const MAX_TIMEOUT_MS = 2_147_483_647;

export interface DwellTimerScheduler {
  setTimeout: (callback: () => void, delayMs: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface DwellTrackerOptions {
  /** Called at most once per unique `id` after satisfying ratio, dwell duration, visibility, and focus gates. */
  onDwell?: ((id: string) => void) | undefined;
  /** Minimum visibility ratio in `[0, 1]` required to arm the dwell timer. Default: `0.5`. */
  minRatio?: number | undefined;
  /** Minimum continuous dwell duration in milliseconds. Default: `400`. */
  minDwellMs?: number | undefined;
  /**
   * Custom document visibility probe (default reads `document.visibilityState !== "hidden"`
   * when `document` exists, otherwise `true`).
   */
  isDocumentVisible?: (() => boolean) | undefined;
  /**
   * Custom window focus probe (default reads `document.hasFocus()` when available,
   * otherwise `true`).
   */
  isWindowFocused?: (() => boolean) | undefined;
  /** Injectable timer scheduler for deterministic headless/Node testing. */
  scheduler?: DwellTimerScheduler | undefined;
  /** Optional IDs pre-marked as already dwelled (will not trigger `onDwell` until `reset`). */
  initialDwelledIds?: Iterable<string> | undefined;
}

export interface DwellTracker {
  /** Updates the latest visibility ratio (`0..1`) for `id`, arming or cancelling its dwell timer. */
  observe: (id: string, ratio: number) => void;
  /** Stops observing `id` and cancels any pending dwell timer for it. */
  unobserve: (id: string) => void;
  /** Explicitly updates document visibility state and cancels or re-arms timers accordingly. */
  setDocumentVisible: (visible: boolean) => void;
  /** Explicitly updates window focus state and cancels or re-arms timers accordingly. */
  setWindowFocused: (focused: boolean) => void;
  /** Re-reads visibility/focus probes and cancels timers when inactive or re-arms visible IDs. */
  syncEnvironment: () => void;
  /**
   * Attaches browser `visibilitychange`, `focus`, and `blur` listeners (no-op in SSR/Node)
   * and returns an unsubscribe cleanup function.
   */
  attachWindowListeners: (
    targetWindow?: Window | null,
    targetDocument?: Document | null
  ) => () => void;
  /** Returns `true` if `id` has already completed dwell (or was pre-seeded). */
  hasDwelled: (id: string) => boolean;
  /** Returns `true` if `id` currently has a pending in-flight dwell timer. */
  isPending: (id: string) => boolean;
  /** Cancels all pending timers, clears observations, and resets dwelled IDs. */
  reset: (nextDwelledIds?: Iterable<string>) => void;
  /** Cancels all pending timers, detaches any attached listeners, and prevents further callbacks. */
  dispose: () => void;
}

interface DwellState {
  readonly minRatio: number;
  readonly minDwellMs: number;
  readonly scheduler: DwellTimerScheduler;
  readonly visibleProbe: () => boolean;
  readonly focusedProbe: () => boolean;
  readonly hasCustomVisibleProbe: boolean;
  readonly hasCustomFocusedProbe: boolean;
  readonly onDwell: ((id: string) => void) | undefined;
  readonly visibleIds: Set<string>;
  readonly dwelledIds: Set<string>;
  readonly timers: Map<string, unknown>;
  readonly detachFns: Set<() => void>;
  visibleOverride: boolean | null;
  focusedOverride: boolean | null;
  disposed: boolean;
}

function normalizeMinRatio(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_DWELL_MIN_RATIO;
  return Math.min(1, Math.max(0, raw));
}

function normalizeMinDwellMs(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return DEFAULT_DWELL_MIN_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.floor(raw));
}

function defaultIsDocumentVisible(): boolean {
  if (typeof globalThis.document === "undefined") return true;
  return globalThis.document.visibilityState !== "hidden";
}

function readDocumentFocus(doc: Document | null | undefined): boolean {
  if (!doc) return true;
  if (typeof doc.hasFocus !== "function") return true;
  try {
    return doc.hasFocus();
  } catch {
    return false;
  }
}

function defaultIsWindowFocused(): boolean {
  if (typeof globalThis.document === "undefined") return true;
  return readDocumentFocus(globalThis.document);
}

function resolveDefaultWindow(targetWindow: Window | null | undefined): Window | null {
  if (targetWindow !== undefined) return targetWindow;
  return typeof globalThis.window === "undefined" ? null : globalThis.window;
}

function resolveDefaultDocument(targetDocument: Document | null | undefined): Document | null {
  if (targetDocument !== undefined) return targetDocument;
  return typeof globalThis.document === "undefined" ? null : globalThis.document;
}

const DEFAULT_SCHEDULER: DwellTimerScheduler = {
  setTimeout: (cb, ms) => globalThis.setTimeout(cb, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function canDwellNow(state: DwellState): boolean {
  if (state.disposed) return false;
  const isVis = state.visibleOverride ?? Boolean(state.visibleProbe());
  const isFoc = state.focusedOverride ?? Boolean(state.focusedProbe());
  return isVis && isFoc;
}

function meetsRatioThreshold(minRatio: number, ratio: number): boolean {
  if (!Number.isFinite(ratio)) return false;
  return minRatio === 0 ? ratio > 0 : ratio >= minRatio;
}

function cancelSingleTimer(state: DwellState, id: string): void {
  const handle = state.timers.get(id);
  if (handle !== undefined) {
    state.scheduler.clearTimeout(handle);
    state.timers.delete(id);
  }
}

function cancelAllPendingTimers(state: DwellState): void {
  for (const handle of state.timers.values()) {
    state.scheduler.clearTimeout(handle);
  }
  state.timers.clear();
}

function armTimer(state: DwellState, id: string): void {
  if (state.disposed || state.dwelledIds.has(id) || state.timers.has(id) || !canDwellNow(state)) {
    return;
  }
  let fired = false;
  const handle = state.scheduler.setTimeout(() => {
    fired = true;
    state.timers.delete(id);
    if (
      state.disposed ||
      !state.visibleIds.has(id) ||
      !canDwellNow(state) ||
      state.dwelledIds.has(id)
    ) {
      return;
    }
    state.dwelledIds.add(id);
    state.visibleIds.delete(id);
    state.onDwell?.(id);
  }, state.minDwellMs);
  if (!fired && !state.disposed && !state.dwelledIds.has(id)) {
    state.timers.set(id, handle);
  }
}

function reconcileDwellEnvironment(state: DwellState): void {
  if (!canDwellNow(state)) {
    cancelAllPendingTimers(state);
    return;
  }
  for (const id of state.visibleIds) {
    armTimer(state, id);
  }
}

function attachEnvironmentListeners(
  state: DwellState,
  targetWindow?: Window | null,
  targetDocument?: Document | null
): () => void {
  const win = resolveDefaultWindow(targetWindow);
  const doc = resolveDefaultDocument(targetDocument);
  if (state.disposed || (!win && !doc)) return () => {};

  const onVisibilityChange = () => {
    if (state.hasCustomVisibleProbe) {
      state.visibleOverride = null;
    } else {
      state.visibleOverride = doc ? doc.visibilityState !== "hidden" : null;
    }
    if (state.hasCustomFocusedProbe) {
      state.focusedOverride = null;
    } else {
      state.focusedOverride = doc ? readDocumentFocus(doc) : null;
    }
    reconcileDwellEnvironment(state);
  };
  const onFocus = () => {
    state.focusedOverride = state.hasCustomFocusedProbe ? null : true;
    reconcileDwellEnvironment(state);
  };
  const onBlur = () => {
    state.focusedOverride = state.hasCustomFocusedProbe ? null : false;
    reconcileDwellEnvironment(state);
  };

  doc?.addEventListener("visibilitychange", onVisibilityChange);
  win?.addEventListener("focus", onFocus);
  win?.addEventListener("blur", onBlur);
  win?.addEventListener("pagehide", onBlur);
  win?.addEventListener("pageshow", onVisibilityChange);

  let detached = false;
  const detach = () => {
    if (detached) return;
    detached = true;
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
    win?.removeEventListener("focus", onFocus);
    win?.removeEventListener("blur", onBlur);
    win?.removeEventListener("pagehide", onBlur);
    win?.removeEventListener("pageshow", onVisibilityChange);
    state.detachFns.delete(detach);
  };
  state.detachFns.add(detach);
  return detach;
}

/**
 * Creates a pure visibility- and focus-gated dwell tracker.
 *
 * Timers arm only when an observed ID meets `minRatio` while both document visibility
 * and window focus are active. Leaving the viewport, hiding the tab, blurring the window,
 * resetting, or disposing cancels pending timers cleanly without firing `onDwell`.
 */
export function createDwellTracker(options?: DwellTrackerOptions): DwellTracker {
  const state: DwellState = {
    minRatio: normalizeMinRatio(options?.minRatio),
    minDwellMs: normalizeMinDwellMs(options?.minDwellMs),
    scheduler: options?.scheduler ?? DEFAULT_SCHEDULER,
    visibleProbe: options?.isDocumentVisible ?? defaultIsDocumentVisible,
    focusedProbe: options?.isWindowFocused ?? defaultIsWindowFocused,
    hasCustomVisibleProbe: Boolean(options?.isDocumentVisible),
    hasCustomFocusedProbe: Boolean(options?.isWindowFocused),
    onDwell: options?.onDwell,
    visibleIds: new Set<string>(),
    dwelledIds: new Set<string>(options?.initialDwelledIds ?? []),
    timers: new Map<string, unknown>(),
    detachFns: new Set<() => void>(),
    visibleOverride: null,
    focusedOverride: null,
    disposed: false,
  };

  return {
    observe(id: string, ratio: number) {
      if (state.disposed || !id) return;
      if (meetsRatioThreshold(state.minRatio, ratio)) {
        state.visibleIds.add(id);
        armTimer(state, id);
      } else {
        state.visibleIds.delete(id);
        cancelSingleTimer(state, id);
      }
    },
    unobserve(id: string) {
      state.visibleIds.delete(id);
      cancelSingleTimer(state, id);
    },
    setDocumentVisible(visible: boolean) {
      if (state.disposed) return;
      state.visibleOverride = Boolean(visible);
      reconcileDwellEnvironment(state);
    },
    setWindowFocused(focused: boolean) {
      if (state.disposed) return;
      state.focusedOverride = Boolean(focused);
      reconcileDwellEnvironment(state);
    },
    syncEnvironment() {
      if (state.disposed) return;
      state.visibleOverride = null;
      state.focusedOverride = null;
      reconcileDwellEnvironment(state);
    },
    attachWindowListeners: (win, doc) => attachEnvironmentListeners(state, win, doc),
    hasDwelled: (id: string) => state.dwelledIds.has(id),
    isPending: (id: string) => state.timers.has(id),
    reset(nextDwelledIds?: Iterable<string>) {
      if (state.disposed) return;
      cancelAllPendingTimers(state);
      state.visibleIds.clear();
      state.dwelledIds.clear();
      if (nextDwelledIds) {
        for (const id of nextDwelledIds) state.dwelledIds.add(id);
      }
    },
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      cancelAllPendingTimers(state);
      state.visibleIds.clear();
      for (const detach of Array.from(state.detachFns)) detach();
      state.detachFns.clear();
    },
  };
}
