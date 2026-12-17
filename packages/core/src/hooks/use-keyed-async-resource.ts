"use client";

import * as React from "react";
import { extractErrorMessage } from "../lib/http";

export interface UseKeyedAsyncResourceOptions<T> {
  /** Initial data associated with the initial `resourceKey` (React StrictMode safe). */
  initialData?: T | undefined;
  /** Set `false` to pause fetching (default: `true`). */
  enabled?: boolean | undefined;
  /**
   * When `false` (default), changing `resourceKey` synchronously hides the previous key's data
   * on the very first render before effects fire, preventing stale cross-entity flashes.
   */
  keepPreviousData?: boolean | undefined;
  /** Optional callback invoked when a non-aborted request fails. */
  onError?: ((error: Error) => void) | undefined;
}

export interface KeyedAsyncResourceState<T> {
  data: T | undefined;
  error: Error | null;
  isLoading: boolean;
  isRefreshing: boolean;
  /** The `resourceKey` that produced the currently exposed `data`, or `null`. */
  resolvedKey: string | null;
  /** Imperatively re-runs `fetcher` for the current `resourceKey`. */
  refetch: () => void;
  /** Imperatively or optimistically updates data for the current `resourceKey`. */
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
}

interface InternalResourceState<T> {
  requestKey: string | null;
  dataKey: string | null;
  data: T | undefined;
  error: Error | null;
  status: "idle" | "loading" | "success" | "error";
}

function isAbortLikeError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  return false;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(extractErrorMessage(error));
}

function createInitialResourceState<T>(
  normalizedKey: string | null,
  initialData: T | undefined
): InternalResourceState<T> {
  if (initialData !== undefined && normalizedKey !== null) {
    return {
      requestKey: normalizedKey,
      dataKey: normalizedKey,
      data: initialData,
      error: null,
      status: "success",
    };
  }
  return {
    requestKey: null,
    dataKey: null,
    data: undefined,
    error: null,
    status: "idle",
  };
}

function transitionResourceState<T>(
  prev: InternalResourceState<T>,
  normalizedKey: string,
  keepPreviousData: boolean,
  status: "loading" | "error",
  error: Error | null
): InternalResourceState<T> {
  const preserveData = prev.dataKey === normalizedKey || keepPreviousData;
  return {
    requestKey: normalizedKey,
    dataKey: preserveData ? prev.dataKey : null,
    data: preserveData ? prev.data : undefined,
    error,
    status,
  };
}

function deriveExposedResource<T>(
  state: InternalResourceState<T>,
  normalizedKey: string | null,
  enabled: boolean,
  keepPreviousData: boolean,
  skipInitialFetch: boolean
): Omit<KeyedAsyncResourceState<T>, "refetch" | "setData"> {
  const isRequestKeyMatched = normalizedKey !== null && state.requestKey === normalizedKey;
  const isDataKeyMatched = normalizedKey !== null && state.dataKey === normalizedKey;
  const exposedData =
    normalizedKey === null || (!isDataKeyMatched && !keepPreviousData) ? undefined : state.data;
  const isPendingFetch =
    enabled &&
    normalizedKey !== null &&
    ((isRequestKeyMatched && state.status === "loading") ||
      (!isRequestKeyMatched && !skipInitialFetch));
  const hasVisibleData = exposedData !== undefined;

  return {
    data: exposedData,
    error: isRequestKeyMatched ? state.error : null,
    isLoading: isPendingFetch && !hasVisibleData,
    isRefreshing: isPendingFetch && hasVisibleData,
    resolvedKey: hasVisibleData ? state.dataKey : null,
  };
}

interface FetchEffectRefs<T> {
  requestSeqRef: { current: number };
  fetcherRef: { readonly current: (signal: AbortSignal) => Promise<T> };
  onErrorRef: { readonly current: ((error: Error) => void) | undefined };
  keepPreviousDataRef: { readonly current: boolean };
  initialKeyRef: { readonly current: string | null };
  skipInitialFetchRef: { current: boolean };
}

function startKeyedFetch<T>(
  normalizedKey: string,
  refs: FetchEffectRefs<T>,
  setState: React.Dispatch<React.SetStateAction<InternalResourceState<T>>>
): () => void {
  const seq = refs.requestSeqRef.current + 1;
  refs.requestSeqRef.current = seq;
  const controller = new AbortController();

  setState((prev) =>
    transitionResourceState(prev, normalizedKey, refs.keepPreviousDataRef.current, "loading", null)
  );

  let requestPromise: Promise<T>;
  try {
    requestPromise = Promise.resolve(refs.fetcherRef.current(controller.signal));
  } catch (syncErr: unknown) {
    requestPromise = Promise.reject(syncErr);
  }

  requestPromise.then(
    (result) => {
      if (seq !== refs.requestSeqRef.current || controller.signal.aborted) return;
      setState({
        requestKey: normalizedKey,
        dataKey: normalizedKey,
        data: result,
        error: null,
        status: "success",
      });
    },
    (err: unknown) => {
      if (seq !== refs.requestSeqRef.current || isAbortLikeError(err, controller.signal)) return;
      const normalized = toError(err);
      setState((prev) =>
        transitionResourceState(prev, normalizedKey, refs.keepPreviousDataRef.current, "error", normalized)
      );
      refs.onErrorRef.current?.(normalized);
    }
  );

  return () => {
    refs.requestSeqRef.current += 1;
    controller.abort();
  };
}

function applyOptimisticDataUpdate<T>(
  prev: InternalResourceState<T>,
  normalizedKey: string | null,
  updater: React.SetStateAction<T | undefined>
): InternalResourceState<T> {
  const currentValue = prev.dataKey === normalizedKey ? prev.data : undefined;
  const nextValue =
    typeof updater === "function"
      ? (updater as (prevState: T | undefined) => T | undefined)(currentValue)
      : updater;
  return {
    requestKey: normalizedKey,
    dataKey: nextValue === undefined ? null : normalizedKey,
    data: nextValue,
    error: null,
    status: nextValue === undefined ? "idle" : "success",
  };
}

/**
 * Race-safe keyed async data loader with `AbortController` cancellation,
 * monotonic request sequencing (`requestSeqRef`), synchronous key-mismatch hiding,
 * `AbortError` suppression, and React 18/19 StrictMode-safe `initialData`.
 */
export function useKeyedAsyncResource<T>(
  resourceKey: string | null | undefined,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: UseKeyedAsyncResourceOptions<T> = {}
): KeyedAsyncResourceState<T> {
  const { initialData, enabled = true, keepPreviousData = false, onError } = options;
  const normalizedKey = resourceKey ?? null;
  const hasInitialData = initialData !== undefined && normalizedKey !== null;

  const [state, setState] = React.useState<InternalResourceState<T>>(() =>
    createInitialResourceState(normalizedKey, initialData)
  );
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const requestSeqRef = React.useRef(0);
  const fetcherRef = React.useRef(fetcher);
  const onErrorRef = React.useRef(onError);
  const keepPreviousDataRef = React.useRef(keepPreviousData);
  const initialKeyRef = React.useRef<string | null>(hasInitialData ? normalizedKey : null);
  const skipInitialFetchRef = React.useRef<boolean>(hasInitialData);

  // Sync callback/option refs before the fetch effect runs (effects run in declaration order).
  React.useEffect(() => {
    fetcherRef.current = fetcher;
    onErrorRef.current = onError;
    keepPreviousDataRef.current = keepPreviousData;
  }, [fetcher, onError, keepPreviousData]);

  const refetch = React.useCallback(() => {
    skipInitialFetchRef.current = false;
    setReloadNonce((n) => n + 1);
  }, []);

  const setData: React.Dispatch<React.SetStateAction<T | undefined>> = React.useCallback(
    (updater) => setState((prev) => applyOptimisticDataUpdate(prev, normalizedKey, updater)),
    [normalizedKey]
  );

  React.useEffect(() => {
    if (!enabled || normalizedKey === null) {
      requestSeqRef.current += 1;
      setState((prev) => (prev.status === "loading" ? { ...prev, status: "idle" } : prev));
      return;
    }
    if (skipInitialFetchRef.current && reloadNonce === 0 && normalizedKey === initialKeyRef.current) {
      return;
    }
    if (normalizedKey !== initialKeyRef.current) {
      skipInitialFetchRef.current = false;
    }
    return startKeyedFetch(
      normalizedKey,
      { requestSeqRef, fetcherRef, onErrorRef, keepPreviousDataRef, initialKeyRef, skipInitialFetchRef },
      setState
    );
  }, [normalizedKey, enabled, reloadNonce]);

  const skipInitial =
    skipInitialFetchRef.current && reloadNonce === 0 && normalizedKey === initialKeyRef.current;
  const exposed = deriveExposedResource(state, normalizedKey, enabled, keepPreviousData, skipInitial);

  return { ...exposed, refetch, setData };
}
