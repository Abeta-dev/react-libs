"use client";

import * as React from "react";
import { DEFAULT_DATA_SHEET_LABELS, type ResolvedDataSheetLabels } from "./types";

/** Explicit lifecycle state for append-on-demand pagination. */
export type SheetLoadMoreStatus = "idle" | "loading" | "error" | "done";

export interface UseSheetLoadMoreOptions {
  loadMore?: (() => void | Promise<unknown>) | undefined;
  hasMore?: boolean | undefined;
  isLoadingMore?: boolean | undefined;
  /** Number of source rows currently loaded (used to announce how many were appended). */
  loadedCount: number;
  labels: Pick<ResolvedDataSheetLabels, "loadingMore" | "rowsLoaded"> & {
    loadMoreError?: string | undefined;
  };
  /** Optional callback invoked when `loadMore` throws synchronously or rejects asynchronously. */
  onLoadMoreError?: ((error: unknown) => void) | undefined;
}

export interface UseSheetLoadMoreResult {
  /** Explicit lifecycle state (`idle | loading | error | done`). */
  status: SheetLoadMoreStatus;
  /** `true` while an append is in flight (controlled or derived from the returned promise). */
  busy: boolean;
  /** `true` when a trigger can currently fire. */
  canLoadMore: boolean;
  /** Fires `loadMore` once; ignored while busy or when `hasMore` is falsy. */
  trigger: () => void;
  /** Polite live-region text (empty when idle). */
  announcement: string;
  /** `true` after at least one append completed (resets if the dataset shrinks/replaces). */
  hasAppended: boolean;
  /** Error message from the most recent failed append attempt, or `null`. */
  errorMessage: string | null;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

function scheduleVoidRelease(release: () => void): void {
  if (typeof queueMicrotask === "function") {
    queueMicrotask(release);
  } else {
    void Promise.resolve().then(release);
  }
}

function deriveLoadMoreStatus(
  busy: boolean,
  errorMessage: string | null,
  hasMore: boolean,
  hasAppended: boolean
): SheetLoadMoreStatus {
  if (busy) return "loading";
  if (errorMessage !== null) return "error";
  if (!hasMore && hasAppended) return "done";
  return "idle";
}

interface LoadMoreRefs {
  inFlight: React.MutableRefObject<boolean>;
  mounted: React.MutableRefObject<boolean>;
  loadedBefore: React.MutableRefObject<number>;
  loadedCount: React.MutableRefObject<number>;
  awaitingAppend: React.MutableRefObject<boolean>;
  wasBusy: React.MutableRefObject<boolean>;
  loadMore: React.MutableRefObject<UseSheetLoadMoreOptions["loadMore"]>;
  labels: React.MutableRefObject<UseSheetLoadMoreOptions["labels"]>;
  onError: React.MutableRefObject<UseSheetLoadMoreOptions["onLoadMoreError"]>;
}

function useLoadMoreRefs(
  loadedCount: number,
  loadMore: UseSheetLoadMoreOptions["loadMore"],
  labels: UseSheetLoadMoreOptions["labels"],
  onLoadMoreError: UseSheetLoadMoreOptions["onLoadMoreError"]
): LoadMoreRefs {
  const inFlight = React.useRef(false);
  const mounted = React.useRef(true);
  const loadedBefore = React.useRef(loadedCount);
  const loadedCountRef = React.useRef(loadedCount);
  const awaitingAppend = React.useRef(false);
  const wasBusy = React.useRef(false);
  const loadMoreRef = React.useRef(loadMore);
  const labelsRef = React.useRef(labels);
  const onErrorRef = React.useRef(onLoadMoreError);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  React.useEffect(() => {
    loadMoreRef.current = loadMore;
    labelsRef.current = labels;
    onErrorRef.current = onLoadMoreError;
    loadedCountRef.current = loadedCount;
  }, [loadMore, labels, onLoadMoreError, loadedCount]);

  return {
    inFlight,
    mounted,
    loadedBefore,
    loadedCount: loadedCountRef,
    awaitingAppend,
    wasBusy,
    loadMore: loadMoreRef,
    labels: labelsRef,
    onError: onErrorRef,
  };
}

function useLoadMoreStateSync(
  busy: boolean,
  loadedCount: number,
  hasMore: boolean,
  refs: LoadMoreRefs,
  setHasAppended: React.Dispatch<React.SetStateAction<boolean>>,
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>,
  setAnnouncement: React.Dispatch<React.SetStateAction<string>>
): void {
  React.useEffect(() => {
    if (busy) {
      if (!refs.wasBusy.current && !refs.awaitingAppend.current) {
        refs.loadedBefore.current = loadedCount;
      }
      refs.wasBusy.current = true;
      refs.awaitingAppend.current = true;
      setErrorMessage(null);
      setAnnouncement(refs.labels.current.loadingMore);
      return;
    }

    const justFinishedBusy = refs.wasBusy.current;
    refs.wasBusy.current = false;

    if (loadedCount < refs.loadedBefore.current) {
      refs.loadedBefore.current = loadedCount;
      refs.awaitingAppend.current = false;
      setHasAppended(false);
      setErrorMessage(null);
      setAnnouncement("");
      return;
    }

    if (refs.awaitingAppend.current && loadedCount > refs.loadedBefore.current) {
      const delta = loadedCount - refs.loadedBefore.current;
      refs.loadedBefore.current = loadedCount;
      refs.awaitingAppend.current = false;
      setHasAppended(true);
      setErrorMessage(null);
      setAnnouncement(refs.labels.current.rowsLoaded(delta));
      return;
    }

    if (justFinishedBusy && refs.awaitingAppend.current) {
      if (!hasMore) refs.awaitingAppend.current = false;
      setAnnouncement((prev) => (prev === refs.labels.current.loadingMore ? "" : prev));
      return;
    }

    if (!refs.awaitingAppend.current) {
      refs.loadedBefore.current = loadedCount;
    }
  }, [busy, loadedCount, hasMore, refs, setHasAppended, setErrorMessage, setAnnouncement]);
}

function invokeLoadMore(
  refs: LoadMoreRefs,
  setPending: React.Dispatch<React.SetStateAction<boolean>>,
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>,
  setAnnouncement: React.Dispatch<React.SetStateAction<string>>
): void {
  const fn = refs.loadMore.current;
  if (!fn) return;
  refs.inFlight.current = true;
  refs.loadedBefore.current = refs.loadedCount.current;
  refs.awaitingAppend.current = true;
  setErrorMessage(null);

  const handleResolve = () => {
    refs.inFlight.current = false;
    if (refs.mounted.current) setPending(false);
  };
  const handleFailure = (error: unknown) => {
    refs.inFlight.current = false;
    refs.awaitingAppend.current = false;
    if (refs.mounted.current) {
      const msg = refs.labels.current.loadMoreError ?? DEFAULT_DATA_SHEET_LABELS.loadMoreError;
      setPending(false);
      setErrorMessage(msg);
      setAnnouncement(msg);
    }
    refs.onError.current?.(error);
  };

  try {
    const result = fn();
    if (isPromiseLike(result)) {
      setPending(true);
      result.then(handleResolve, handleFailure);
    } else {
      scheduleVoidRelease(() => {
        refs.inFlight.current = false;
      });
    }
  } catch (error) {
    handleFailure(error);
  }
}

/**
 * Append-on-demand state-machine controller (`idle | loading | error | done`):
 * prevents same-frame & async re-entrancy, captures both sync throws and async rejections,
 * observes post-resolve row commits for `rowsLoaded` announcements, and resets on dataset shrink.
 */
export function useSheetLoadMore({
  loadMore,
  hasMore = false,
  isLoadingMore,
  loadedCount,
  labels,
  onLoadMoreError,
}: UseSheetLoadMoreOptions): UseSheetLoadMoreResult {
  const [pending, setPending] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  const [hasAppended, setHasAppended] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const refs = useLoadMoreRefs(loadedCount, loadMore, labels, onLoadMoreError);
  const busy = isLoadingMore ?? pending;

  useLoadMoreStateSync(
    busy,
    loadedCount,
    hasMore,
    refs,
    setHasAppended,
    setErrorMessage,
    setAnnouncement
  );

  const trigger = React.useCallback(() => {
    if (!refs.loadMore.current || !hasMore || refs.inFlight.current || isLoadingMore === true) {
      return;
    }
    invokeLoadMore(refs, setPending, setErrorMessage, setAnnouncement);
  }, [hasMore, isLoadingMore, refs]);

  const canLoadMore = Boolean(loadMore) && hasMore && !busy;
  const status = deriveLoadMoreStatus(busy, errorMessage, hasMore, hasAppended);

  return { status, busy, canLoadMore, trigger, announcement, hasAppended, errorMessage };
}
