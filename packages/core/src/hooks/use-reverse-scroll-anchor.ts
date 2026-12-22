"use client";

import * as React from "react";

export type ReverseScrollPrependKey = string | number | null | undefined;

export interface UseReverseScrollAnchorOptions<T extends HTMLElement = HTMLElement> {
  /** Optional external ref to the scrollable container; otherwise attach the returned `containerRef` or `scrollRef`. */
  containerRef?: React.RefObject<T | null> | undefined;
  /**
   * Optional key (such as the oldest item ID or item count) that changes when older pages
   * are prepended. When provided, pending prepend snapshots are restored synchronously inside
   * `useLayoutEffect` once this key changes.
   */
  prependKey?: ReverseScrollPrependKey;
  /** Distance in pixels from the bottom edge treated as "near bottom" (default: `80`). */
  nearBottomThreshold?: number | undefined;
  /** Deterministic initial `isNearBottom` value for SSR and first paint (default: `true`). */
  initialNearBottom?: boolean | undefined;
  /** Optional callback invoked whenever `isNearBottom` transitions. */
  onNearBottomChange?: ((isNearBottom: boolean) => void) | undefined;
}

export interface ScrollPrependSnapshot {
  /** Container `scrollHeight` recorded prior to prepending. */
  scrollHeight: number;
  /** Container `scrollTop` recorded prior to prepending. */
  scrollTop: number;
}

export interface UseReverseScrollAnchorResult<T extends HTMLElement = HTMLElement> {
  /** Ref object to attach directly to the scrollable element (`<div ref={containerRef}>`). */
  containerRef: React.RefObject<T | null>;
  /** Callback ref for conditionally mounted containers (`<div ref={scrollRef}>`). */
  scrollRef: (node: T | null) => void;
  /** `true` when the container scroll position is within `nearBottomThreshold` pixels of the bottom. */
  isNearBottom: boolean;
  /** Records current `scrollHeight` and `scrollTop` right before prepending older items. */
  captureBeforePrepend: () => ScrollPrependSnapshot | null;
  /**
   * Adjusts `scrollTop` by the `scrollHeight` delta since `captureBeforePrepend()` and clears
   * the pending snapshot. Returns the applied pixel delta.
   */
  restoreAfterPrepend: () => number;
  /** Discards any pending prepend snapshot without modifying `scrollTop`. */
  clearPrependSnapshot: () => void;
  /** Scrolls the container to the bottom (`behavior` defaults to `"auto"`). */
  scrollToBottom: (behavior?: ScrollBehavior) => void;
}

interface PendingPrependSnapshot extends ScrollPrependSnapshot {
  hasPrependKey: boolean;
  capturedPrependKey: ReverseScrollPrependKey;
}

interface AnchorRuntimeConfig {
  nearBottomThreshold: number;
  prependKey: ReverseScrollPrependKey;
  onNearBottomChange: ((isNearBottom: boolean) => void) | undefined;
}

const DEFAULT_NEAR_BOTTOM_THRESHOLD = 80;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

function normalizeThresholdPx(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_NEAR_BOTTOM_THRESHOLD;
}

function computeIsNearBottom(el: HTMLElement, thresholdPx: number): boolean {
  const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
  return Number.isFinite(distance) ? distance <= thresholdPx : true;
}

function applyScrollRestore(el: HTMLElement, snapshot: ScrollPrependSnapshot): number {
  const delta = el.scrollHeight - snapshot.scrollHeight;
  if (!Number.isFinite(delta) || delta === 0) return 0;
  const nextTop = snapshot.scrollTop + delta;
  if (Number.isFinite(nextTop)) {
    el.scrollTop = Math.max(0, nextTop);
  }
  return delta;
}

function usePrependActions<T extends HTMLElement>(
  getActiveElement: () => T | null,
  pendingSnapshotRef: React.RefObject<PendingPrependSnapshot | null>,
  configRef: React.RefObject<AnchorRuntimeConfig>,
  syncNearBottom: (el: HTMLElement | null) => void
) {
  const captureBeforePrepend = React.useCallback((): ScrollPrependSnapshot | null => {
    const el = getActiveElement();
    if (!el) return null;
    const snapshot: ScrollPrependSnapshot = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
    pendingSnapshotRef.current = {
      ...snapshot,
      hasPrependKey: configRef.current.prependKey !== undefined,
      capturedPrependKey: configRef.current.prependKey,
    };
    return snapshot;
  }, [getActiveElement, pendingSnapshotRef, configRef]);

  const restoreAfterPrepend = React.useCallback((): number => {
    const snapshot = pendingSnapshotRef.current;
    pendingSnapshotRef.current = null;
    if (!snapshot) return 0;
    const el = getActiveElement();
    if (!el) return 0;
    const delta = applyScrollRestore(el, snapshot);
    syncNearBottom(el);
    return delta;
  }, [getActiveElement, pendingSnapshotRef, syncNearBottom]);

  const clearPrependSnapshot = React.useCallback((): void => {
    pendingSnapshotRef.current = null;
  }, [pendingSnapshotRef]);

  const scrollToBottom = React.useCallback(
    (behavior: ScrollBehavior = "auto"): void => {
      const el = getActiveElement();
      if (!el) return;
      const rawTarget = el.scrollHeight - el.clientHeight;
      const targetTop = Number.isFinite(rawTarget) ? Math.max(0, rawTarget) : 0;
      if (behavior === "smooth" && typeof el.scrollTo === "function") {
        el.scrollTo({ top: targetTop, behavior: "smooth" });
        return;
      }
      el.scrollTop = targetTop;
      syncNearBottom(el);
    },
    [getActiveElement, syncNearBottom]
  );

  return { captureBeforePrepend, restoreAfterPrepend, clearPrependSnapshot, scrollToBottom };
}

function useAnchorEffects<T extends HTMLElement>(
  attachedNode: T | null,
  containerRef: React.RefObject<T | null>,
  safeThreshold: number,
  prependKey: ReverseScrollPrependKey,
  getActiveElement: () => T | null,
  pendingSnapshotRef: React.RefObject<PendingPrependSnapshot | null>,
  syncNearBottom: (el: HTMLElement | null) => void
): void {
  useIsomorphicLayoutEffect(() => {
    const snapshot = pendingSnapshotRef.current;
    if (!snapshot) return;
    const el = getActiveElement();
    if (!el) return;
    const ready = snapshot.hasPrependKey
      ? prependKey !== snapshot.capturedPrependKey
      : el.scrollHeight !== snapshot.scrollHeight;
    if (!ready) return;
    pendingSnapshotRef.current = null;
    applyScrollRestore(el, snapshot);
    syncNearBottom(el);
  });

  React.useEffect(() => {
    const el = attachedNode ?? containerRef.current;
    if (!el) return;
    syncNearBottom(el);
    const onScroll = () => syncNearBottom(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [attachedNode, containerRef, safeThreshold, syncNearBottom]);
}

/**
 * Preserves scroll anchor position in reverse-chronological timelines and chat feeds when
 * older pages are prepended, while tracking `isNearBottom` and exposing `scrollToBottom`.
 */
export function useReverseScrollAnchor<T extends HTMLElement = HTMLElement>(
  options: UseReverseScrollAnchorOptions<T> = {}
): UseReverseScrollAnchorResult<T> {
  const { containerRef: externalContainerRef, prependKey, nearBottomThreshold, initialNearBottom = true, onNearBottomChange } = options;

  const safeThreshold = normalizeThresholdPx(nearBottomThreshold);
  const internalRef = React.useRef<T | null>(null);
  const containerRef = externalContainerRef ?? internalRef;

  const [attachedNode, setAttachedNode] = React.useState<T | null>(null);
  const [isNearBottom, setIsNearBottom] = React.useState<boolean>(initialNearBottom);

  const attachedNodeRef = React.useRef<T | null>(null);
  const nearBottomRef = React.useRef<boolean>(initialNearBottom);
  const pendingSnapshotRef = React.useRef<PendingPrependSnapshot | null>(null);
  const configRef = React.useRef<AnchorRuntimeConfig>({
    nearBottomThreshold: safeThreshold,
    prependKey,
    onNearBottomChange,
  });

  useIsomorphicLayoutEffect(() => {
    configRef.current = { nearBottomThreshold: safeThreshold, prependKey, onNearBottomChange };
  }, [safeThreshold, prependKey, onNearBottomChange]);

  const getActiveElement = React.useCallback(
    (): T | null => attachedNodeRef.current ?? containerRef.current,
    [containerRef]
  );

  const syncNearBottom = React.useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const next = computeIsNearBottom(el, configRef.current.nearBottomThreshold);
    if (nearBottomRef.current === next) return;
    nearBottomRef.current = next;
    setIsNearBottom(next);
    configRef.current.onNearBottomChange?.(next);
  }, []);

  const scrollRef = React.useCallback(
    (node: T | null) => {
      attachedNodeRef.current = node;
      if (!externalContainerRef) internalRef.current = node;
      setAttachedNode((prev) => (prev === node ? prev : node));
    },
    [externalContainerRef]
  );

  const actions = usePrependActions(getActiveElement, pendingSnapshotRef, configRef, syncNearBottom);
  useAnchorEffects(attachedNode, containerRef, safeThreshold, prependKey, getActiveElement, pendingSnapshotRef, syncNearBottom);

  return { containerRef, scrollRef, isNearBottom, ...actions };
}
