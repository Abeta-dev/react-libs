"use client";

import * as React from "react";

export interface UseDwellReadObserverOptions {
  /** Invoked once per `id` after its element remains visible >= `threshold` for `dwellMs` while the tab is visible and focused. */
  onRead: (id: string) => void;
  /** Minimum intersection ratio required to start and maintain the dwell timer (default: `0.5`). */
  threshold?: number | undefined;
  /** Continuous visible and focused duration in milliseconds before firing `onRead` (default: `400`). */
  dwellMs?: number | undefined;
  /** Enable or pause observation and dwell timers (default: `true`). */
  enabled?: boolean | undefined;
  /** Optional scroll root element passed to IntersectionObserver (`null` uses the viewport). */
  root?: Element | Document | null | undefined;
  /** Optional `rootMargin` passed to IntersectionObserver. */
  rootMargin?: string | undefined;
  /** Optional scope identifier; changing it clears already-read IDs and cancels pending dwell timers. */
  scopeKey?: string | undefined;
}

export interface UseDwellReadObserverResult {
  /** Registers an element for `id`, or unregisters it when `element` is `null`. */
  observe: (id: string, element: Element | null) => void;
  /** Returns a stable React ref callback for `id` (`ref={getRef(id)}`). */
  getRef: (id: string) => (element: Element | null) => void;
  /** Clears already-reported IDs and cancels all pending dwell timers. */
  reset: () => void;
}

interface DwellGate {
  observeEntry: (id: string, isIntersecting: boolean, ratio: number) => void;
  unobserveId: (id: string) => void;
  setWindowFocused: (focused: boolean) => void;
  syncEnvironment: () => void;
  reset: () => void;
  dispose: () => void;
}

interface ObserverRegistry {
  observer: IntersectionObserver | null;
  gate: DwellGate | null;
  idToElement: Map<string, Element>;
  elementToId: Map<Element, string>;
  readIds: Set<string>;
  refCallbacks: Map<string, (element: Element | null) => void>;
}

const DEFAULT_THRESHOLD = 0.5;
const DEFAULT_DWELL_MS = 400;
const MAX_TIMEOUT_MS = 2_147_483_647;
const MAX_CACHED_REF_CALLBACKS = 1000;
const MAX_READ_IDS = 10_000;

function clampThreshold(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(1, value)
    : DEFAULT_THRESHOLD;
}

function clampDwellMs(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(MAX_TIMEOUT_MS, Math.floor(value))
    : DEFAULT_DWELL_MS;
}

function markIdRead(readIds: Set<string>, id: string): void {
  if (readIds.size >= MAX_READ_IDS) {
    const oldest = readIds.values().next().value;
    if (oldest !== undefined) readIds.delete(oldest);
  }
  readIds.add(id);
}

function readInitialFocusState(): boolean {
  if (typeof document === "undefined") return false;
  if (typeof document.hasFocus !== "function") return true;
  try {
    return document.hasFocus();
  } catch {
    return false;
  }
}

function isEnvironmentReadable(windowFocused: boolean): boolean {
  if (!windowFocused || typeof document === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  return readInitialFocusState();
}

type DwellTimerMap = Map<string, ReturnType<typeof globalThis.setTimeout>>;

function cancelDwellTimer(timers: DwellTimerMap, id: string): void {
  const handle = timers.get(id);
  if (handle === undefined) return;
  globalThis.clearTimeout(handle);
  timers.delete(id);
}

function clearAllDwellTimers(timers: DwellTimerMap): void {
  for (const handle of timers.values()) globalThis.clearTimeout(handle);
  timers.clear();
}

function createDwellGate(
  threshold: number,
  dwellMs: number,
  readIds: Set<string>,
  onReadRef: React.RefObject<(id: string) => void>,
  onReadComplete: (id: string) => void
): DwellGate {
  const visibleIds = new Set<string>();
  const timers: DwellTimerMap = new Map();
  let windowFocused = readInitialFocusState();

  const arm = (id: string) => {
    if (readIds.has(id) || timers.has(id) || !isEnvironmentReadable(windowFocused)) return;
    const handle = globalThis.setTimeout(() => {
      timers.delete(id);
      if (!visibleIds.has(id) || readIds.has(id) || !isEnvironmentReadable(windowFocused)) return;
      markIdRead(readIds, id);
      visibleIds.delete(id);
      onReadComplete(id);
      onReadRef.current(id);
    }, dwellMs);
    timers.set(id, handle);
  };

  const syncEnvironment = () => {
    if (!isEnvironmentReadable(windowFocused)) {
      clearAllDwellTimers(timers);
      return;
    }
    for (const id of visibleIds) arm(id);
  };

  return {
    observeEntry(id, isIntersecting, ratio) {
      if (isIntersecting && ratio >= threshold) {
        if (!readIds.has(id)) {
          visibleIds.add(id);
          arm(id);
        }
        return;
      }
      visibleIds.delete(id);
      cancelDwellTimer(timers, id);
    },
    unobserveId(id) {
      visibleIds.delete(id);
      cancelDwellTimer(timers, id);
    },
    setWindowFocused(focused) {
      windowFocused = focused;
      syncEnvironment();
    },
    syncEnvironment,
    reset() {
      clearAllDwellTimers(timers);
      visibleIds.clear();
      readIds.clear();
    },
    dispose() {
      clearAllDwellTimers(timers);
      visibleIds.clear();
    },
  };
}

function detachObservedId(registry: ObserverRegistry, id: string): void {
  const previous = registry.idToElement.get(id);
  if (previous) {
    registry.observer?.unobserve(previous);
    registry.elementToId.delete(previous);
    registry.idToElement.delete(id);
  }
  registry.gate?.unobserveId(id);
}

function reobserveAllUnread(registry: ObserverRegistry): void {
  const obs = registry.observer;
  if (!obs) return;
  for (const [id, el] of registry.idToElement.entries()) {
    if (!registry.readIds.has(id)) {
      obs.unobserve(el);
      obs.observe(el);
    }
  }
}

function createIntersectionObserverInstance(
  registry: ObserverRegistry,
  gate: DwellGate,
  threshold: number,
  root: Element | Document | null,
  rootMargin: string | undefined
): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  const thresholds = threshold === 1 ? [0, 1] : [0, threshold, 1];
  const init: IntersectionObserverInit =
    rootMargin !== undefined
      ? { root, rootMargin, threshold: thresholds }
      : { root, threshold: thresholds };

  return new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const id = registry.elementToId.get(entry.target);
      if (id !== undefined) {
        gate.observeEntry(id, entry.isIntersecting, entry.intersectionRatio);
      }
    }
  }, init);
}

function useDwellObserverLifecycle(
  enabled: boolean,
  threshold: number,
  dwellMs: number,
  root: Element | Document | null,
  rootMargin: string | undefined,
  registryRef: React.RefObject<ObserverRegistry>,
  onReadRef: React.RefObject<(id: string) => void>
): void {
  React.useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof document === "undefined") return;
    const registry = registryRef.current;

    const gate = createDwellGate(threshold, dwellMs, registry.readIds, onReadRef, (id) => {
      const el = registry.idToElement.get(id);
      if (el) registry.observer?.unobserve(el);
    });
    registry.gate = gate;

    const observer = createIntersectionObserverInstance(registry, gate, threshold, root, rootMargin);
    registry.observer = observer;
    reobserveAllUnread(registry);

    const onVisibility = () => {
      gate.setWindowFocused(readInitialFocusState());
    };
    const onFocus = () => gate.setWindowFocused(true);
    const onBlur = () => gate.setWindowFocused(false);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onBlur);
    window.addEventListener("pageshow", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onBlur);
      window.removeEventListener("pageshow", onVisibility);
      observer?.disconnect();
      if (registry.observer === observer) registry.observer = null;
      gate.dispose();
      if (registry.gate === gate) registry.gate = null;
    };
  }, [enabled, threshold, dwellMs, root, rootMargin, registryRef, onReadRef]);
}

function attachObservedElement(registry: ObserverRegistry, id: string, element: Element | null): void {
  if (!id || registry.idToElement.get(id) === element) return;
  detachObservedId(registry, id);
  if (!element) return;

  const previousIdForElement = registry.elementToId.get(element);
  if (previousIdForElement !== undefined && previousIdForElement !== id) {
    detachObservedId(registry, previousIdForElement);
  }
  registry.idToElement.set(id, element);
  registry.elementToId.set(element, id);
  if (!registry.readIds.has(id)) registry.observer?.observe(element);
}

function getOrCreateRefCallback(
  registry: ObserverRegistry,
  id: string,
  observe: (targetId: string, element: Element | null) => void
): (element: Element | null) => void {
  let cb = registry.refCallbacks.get(id);
  if (cb) return cb;
  if (registry.refCallbacks.size >= MAX_CACHED_REF_CALLBACKS) {
    const oldest = registry.refCallbacks.keys().next().value;
    if (oldest !== undefined) registry.refCallbacks.delete(oldest);
  }
  cb = (element: Element | null) => observe(id, element);
  registry.refCallbacks.set(id, cb);
  return cb;
}

/**
 * Observes DOM elements via IntersectionObserver with document `visibilitychange`
 * and window `focus`/`blur` gating, firing `onRead(id)` at most once per ID after the
 * element stays >= `threshold` visible for `dwellMs` while the tab is visible and focused.
 */
export function useDwellReadObserver(
  options: UseDwellReadObserverOptions
): UseDwellReadObserverResult {
  const { onRead, threshold, dwellMs, enabled = true, root = null, rootMargin, scopeKey } = options;

  const safeThreshold = clampThreshold(threshold);
  const safeDwellMs = clampDwellMs(dwellMs);
  const onReadRef = React.useRef(onRead);

  const registryRef = React.useRef<ObserverRegistry>({
    observer: null,
    gate: null,
    idToElement: new Map(),
    elementToId: new Map(),
    readIds: new Set(),
    refCallbacks: new Map(),
  });

  React.useEffect(() => {
    onReadRef.current = onRead;
  }, [onRead]);

  useDwellObserverLifecycle(enabled, safeThreshold, safeDwellMs, root, rootMargin, registryRef, onReadRef);

  const reset = React.useCallback((): void => {
    const registry = registryRef.current;
    registry.readIds.clear();
    registry.gate?.reset();
    reobserveAllUnread(registry);
  }, []);

  const prevScopeKeyRef = React.useRef<string | undefined>(scopeKey);
  React.useEffect(() => {
    if (scopeKey !== prevScopeKeyRef.current) {
      prevScopeKeyRef.current = scopeKey;
      reset();
    }
  }, [scopeKey, reset]);

  React.useEffect(() => {
    const registry = registryRef.current;
    return () => {
      registry.idToElement.clear();
      registry.elementToId.clear();
      registry.refCallbacks.clear();
    };
  }, []);

  const observe = React.useCallback(
    (id: string, element: Element | null): void => attachObservedElement(registryRef.current, id, element),
    []
  );

  const getRef = React.useCallback(
    (id: string): ((element: Element | null) => void) =>
      getOrCreateRefCallback(registryRef.current, id, observe),
    [observe]
  );

  return { observe, getRef, reset };
}
