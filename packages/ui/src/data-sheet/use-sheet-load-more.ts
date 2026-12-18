"use client";

import * as React from "react";
import type { ResolvedDataSheetLabels } from "./types";

export interface UseSheetLoadMoreOptions {
  loadMore?: (() => void | Promise<unknown>) | undefined;
  hasMore?: boolean | undefined;
  isLoadingMore?: boolean | undefined;
  /** Number of source rows currently loaded (used to announce how many were appended). */
  loadedCount: number;
  labels: Pick<ResolvedDataSheetLabels, "loadingMore" | "rowsLoaded">;
}

export interface UseSheetLoadMoreResult {
  /** `true` while an append is in flight (controlled or derived from the returned promise). */
  busy: boolean;
  /** `true` when a trigger can currently fire. */
  canLoadMore: boolean;
  /** Fires `loadMore` once; ignored while busy or when `hasMore` is falsy. */
  trigger: () => void;
  /** Polite live-region text (empty when idle). */
  announcement: string;
  /** `true` after at least one append completed (enables the "all rows loaded" status). */
  hasAppended: boolean;
}

/**
 * Append-on-demand controller: guards re-entrancy, derives busy state from the
 * `loadMore` promise, and produces polite live-region announcements.
 */
export function useSheetLoadMore({
  loadMore,
  hasMore = false,
  isLoadingMore,
  loadedCount,
  labels,
}: UseSheetLoadMoreOptions): UseSheetLoadMoreResult {
  const [pending, setPending] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  const [hasAppended, setHasAppended] = React.useState(false);
  const inFlightRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const loadedBeforeRef = React.useRef(loadedCount);
  const wasBusyRef = React.useRef(false);

  const busy = isLoadingMore ?? pending;

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (busy) {
      wasBusyRef.current = true;
      setAnnouncement(labels.loadingMore);
      return;
    }
    if (!wasBusyRef.current) {
      loadedBeforeRef.current = loadedCount;
      return;
    }
    wasBusyRef.current = false;
    const delta = loadedCount - loadedBeforeRef.current;
    loadedBeforeRef.current = loadedCount;
    if (delta > 0) setHasAppended(true);
    setAnnouncement(delta > 0 ? labels.rowsLoaded(delta) : "");
  }, [busy, loadedCount, labels]);

  const loadMoreRef = React.useRef(loadMore);
  React.useEffect(() => {
    loadMoreRef.current = loadMore;
  }, [loadMore]);

  const canLoadMore = Boolean(loadMore) && hasMore && !busy;

  const trigger = React.useCallback(() => {
    const fn = loadMoreRef.current;
    if (!fn || !hasMore || inFlightRef.current || isLoadingMore === true) return;
    inFlightRef.current = true;
    const release = () => {
      inFlightRef.current = false;
      if (mountedRef.current) setPending(false);
    };
    try {
      const result = fn();
      if (result && typeof (result as PromiseLike<unknown>).then === "function") {
        setPending(true);
        (result as PromiseLike<unknown>).then(release, release);
      } else {
        inFlightRef.current = false;
      }
    } catch (error) {
      inFlightRef.current = false;
      throw error;
    }
  }, [hasMore, isLoadingMore]);

  return { busy, canLoadMore, trigger, announcement, hasAppended };
}
