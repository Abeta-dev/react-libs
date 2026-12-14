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
  if (signal.aborted) {
    return true;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  return false;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(extractErrorMessage(error));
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
  const {
    initialData,
    enabled = true,
    keepPreviousData = false,
    onError,
  } = options;

  const normalizedKey = resourceKey ?? null;
  const hasInitialData = initialData !== undefined && normalizedKey !== null;

  const [state, setState] = React.useState<InternalResourceState<T>>(() =>
    hasInitialData
      ? {
          requestKey: normalizedKey,
          dataKey: normalizedKey,
          data: initialData,
          error: null,
          status: "success",
        }
      : {
          requestKey: null,
          dataKey: null,
          data: undefined,
          error: null,
          status: "idle",
        }
  );
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const requestSeqRef = React.useRef(0);
  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;

  const onErrorRef = React.useRef(onError);
  onErrorRef.current = onError;

  const keepPreviousDataRef = React.useRef(keepPreviousData);
  keepPreviousDataRef.current = keepPreviousData;

  const initialKeyRef = React.useRef<string | null>(hasInitialData ? normalizedKey : null);
  const skipInitialFetchRef = React.useRef<boolean>(hasInitialData);

  const refetch = React.useCallback(() => {
    skipInitialFetchRef.current = false;
    setReloadNonce((n) => n + 1);
  }, []);

  const setData: React.Dispatch<React.SetStateAction<T | undefined>> = React.useCallback(
    (updater) => {
      setState((prev) => {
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
      });
    },
    [normalizedKey]
  );

  React.useEffect(() => {
    if (!enabled || normalizedKey === null) {
      requestSeqRef.current += 1;
      setState((prev) =>
        prev.status === "loading" ? { ...prev, status: "idle" } : prev
      );
      return;
    }

    // StrictMode-safe initialData guard: do not auto-fetch on initial mount for the initial key
    // while `reloadNonce === 0`, even across React StrictMode double-invocations.
    if (
      skipInitialFetchRef.current &&
      reloadNonce === 0 &&
      normalizedKey === initialKeyRef.current
    ) {
      return;
    }

    if (normalizedKey !== initialKeyRef.current) {
      skipInitialFetchRef.current = false;
    }

    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const controller = new AbortController();

    setState((prev) => {
      const sameDataKey = prev.dataKey === normalizedKey;
      const preserveData = sameDataKey || keepPreviousDataRef.current;
      return {
        requestKey: normalizedKey,
        dataKey: preserveData ? prev.dataKey : null,
        data: preserveData ? prev.data : undefined,
        error: null,
        status: "loading",
      };
    });

    let requestPromise: Promise<T>;
    try {
      requestPromise = Promise.resolve(fetcherRef.current(controller.signal));
    } catch (syncErr: unknown) {
      requestPromise = Promise.reject(syncErr);
    }

    requestPromise.then(
      (result) => {
        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }
        setState({
          requestKey: normalizedKey,
          dataKey: normalizedKey,
          data: result,
          error: null,
          status: "success",
        });
      },
      (err: unknown) => {
        if (seq !== requestSeqRef.current || isAbortLikeError(err, controller.signal)) {
          return;
        }
        const normalized = toError(err);
        setState((prev) => {
          const sameDataKey = prev.dataKey === normalizedKey;
          const preserveData = sameDataKey || keepPreviousDataRef.current;
          return {
            requestKey: normalizedKey,
            dataKey: preserveData ? prev.dataKey : null,
            data: preserveData ? prev.data : undefined,
            error: normalized,
            status: "error",
          };
        });
        onErrorRef.current?.(normalized);
      }
    );

    return () => {
      requestSeqRef.current += 1;
      controller.abort();
    };
  }, [normalizedKey, enabled, reloadNonce]);

  const isRequestKeyMatched = normalizedKey !== null && state.requestKey === normalizedKey;
  const isDataKeyMatched = normalizedKey !== null && state.dataKey === normalizedKey;
  const shouldHideMismatch = !isDataKeyMatched && !keepPreviousData;

  let exposedData: T | undefined;
  if (normalizedKey === null) {
    exposedData = undefined;
  } else if (shouldHideMismatch) {
    exposedData = undefined;
  } else {
    exposedData = state.data;
  }

  const exposedError = isRequestKeyMatched ? state.error : null;

  const isPendingFetch =
    enabled &&
    normalizedKey !== null &&
    ((isRequestKeyMatched && state.status === "loading") ||
      (!isRequestKeyMatched &&
        !(skipInitialFetchRef.current && reloadNonce === 0 && normalizedKey === initialKeyRef.current)));

  const hasVisibleData = exposedData !== undefined;
  const isLoading = isPendingFetch && !hasVisibleData;
  const isRefreshing = isPendingFetch && hasVisibleData;

  return {
    data: exposedData,
    error: exposedError,
    isLoading,
    isRefreshing,
    resolvedKey: hasVisibleData ? state.dataKey : null,
    refetch,
    setData,
  };
}
