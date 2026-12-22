"use client";

import * as React from "react";
import { useDebounce } from "@abeta.dev/core/hooks";

export interface AsyncComboboxOption<TMeta = unknown> {
  /** Unique option identifier. */
  value: string;
  /** Primary display label. */
  label: string;
  /** Optional secondary subtitle rendered below `label`. */
  description?: string | undefined;
  /** Prevents selection when `true`. */
  disabled?: boolean | undefined;
  /** Optional consumer-defined metadata forwarded in `onChange`. */
  meta?: TMeta | undefined;
}

export type AsyncSearchStatus = "idle" | "loading" | "success" | "error";

export interface AsyncSearchState<TMeta> {
  status: AsyncSearchStatus;
  results: ReadonlyArray<AsyncComboboxOption<TMeta>>;
  errorText: string | null;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

/**
 * Debounced async search hook with `AbortController` stale-request cancellation and React 19
 * concurrent-render-safe callback synchronization via `useEffect`.
 */
export function useAsyncSearch<TMeta>({
  query,
  debounceMs,
  minChars,
  active,
  retryNonce,
  onSearch,
  fallbackError,
}: {
  query: string;
  debounceMs: number;
  minChars: number;
  active: boolean;
  retryNonce: number;
  onSearch: (query: string, signal: AbortSignal) => Promise<ReadonlyArray<AsyncComboboxOption<TMeta>>>;
  fallbackError: string;
}): AsyncSearchState<TMeta> {
  const debouncedQuery = useDebounce(query, debounceMs, { immediateEmpty: true });
  const onSearchRef = React.useRef(onSearch);
  const requestIdRef = React.useRef(0);

  React.useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  const [state, setState] = React.useState<AsyncSearchState<TMeta>>({
    status: "idle",
    results: [],
    errorText: null,
  });

  const meetsMinChars = query.trim().length >= minChars;

  React.useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (!active || !meetsMinChars || trimmed.length < minChars) {
      requestIdRef.current += 1;
      setState({ status: "idle", results: [], errorText: null });
      return;
    }

    const controller = new AbortController();
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setState((prev) => ({ status: "loading", results: prev.results, errorText: null }));

    Promise.resolve()
      .then(() => onSearchRef.current(trimmed, controller.signal))
      .then((items) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) return;
        const safeItems = Array.isArray(items) ? items : [];
        setState({ status: "success", results: safeItems, errorText: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId || isAbortError(err)) {
          return;
        }
        const message = err instanceof Error && err.message.trim() ? err.message : fallbackError;
        setState({ status: "error", results: [], errorText: message });
      });

    return () => {
      controller.abort();
    };
  }, [meetsMinChars, debouncedQuery, minChars, active, retryNonce, fallbackError]);

  return state;
}
