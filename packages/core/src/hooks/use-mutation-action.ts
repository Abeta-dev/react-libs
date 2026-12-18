"use client";

import * as React from "react";
import { extractErrorMessage } from "../lib/http";

export interface UseMutationActionOptions<TArgs extends unknown[], TResult> {
  /** Optional extractor returning a row/item identifier for per-row busy states. */
  getBusyId?: ((...args: TArgs) => string | null | undefined) | undefined;
  /** Invoked on success only if the component is still mounted. */
  onSuccess?: ((result: TResult, ...args: TArgs) => void) | undefined;
  /** Invoked on failure only if the component is still mounted. */
  onError?: ((error: Error, ...args: TArgs) => void) | undefined;
  /** Invoked on completion (success or failure) only if the component is still mounted. */
  onSettled?: ((...args: TArgs) => void) | undefined;
  /** Re-throw errors from `execute` / `executeForId` instead of resolving to `undefined` (default: `false`). */
  rethrow?: boolean | undefined;
}

export interface MutationActionState<TArgs extends unknown[], TResult> {
  /** Executes the mutation with a synchronous `inFlightRef` double-submit lock. */
  execute: (...args: TArgs) => Promise<TResult | undefined>;
  /** Executes the mutation while explicitly marking `id` as the active `busyId`. */
  executeForId: (id: string, ...args: TArgs) => Promise<TResult | undefined>;
  /** True while an execution is currently in flight. */
  isPending: boolean;
  /** Alias for `isPending`. */
  isLoading: boolean;
  /** Active row/item ID while busy, or `null`. */
  busyId: string | null;
  /** Returns `true` when `isPending` and `busyId === id`. */
  isBusyId: (id: string) => boolean;
  /** Most recent execution error, or `null`. */
  error: Error | null;
  /** Most recent successful result. */
  data: TResult | undefined;
  /** Clears `error` and `data`. */
  reset: () => void;
}

/**
 * Wraps an async mutation with a synchronous `inFlightRef` double-submit lock,
 * optional per-row `busyId` tracking, and a StrictMode-safe `mountedRef` unmount guard.
 */
export function useMutationAction<TArgs extends unknown[] = [], TResult = void>(
  action: (...args: TArgs) => Promise<TResult>,
  options: UseMutationActionOptions<TArgs, TResult> = {}
): MutationActionState<TArgs, TResult> {
  const [isPending, setIsPending] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [data, setData] = React.useState<TResult | undefined>(undefined);

  const inFlightRef = React.useRef(false);
  const mountedRef = React.useRef(true);

  const actionRef = React.useRef(action);
  const optionsRef = React.useRef(options);

  React.useEffect(() => {
    actionRef.current = action;
    optionsRef.current = options;
  }, [action, options]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runWithId = React.useCallback(
    async (explicitId: string | null, args: TArgs): Promise<TResult | undefined> => {
      if (inFlightRef.current) {
        return undefined;
      }

      inFlightRef.current = true;
      try {
        const derivedId = explicitId ?? optionsRef.current.getBusyId?.(...args) ?? null;

        if (mountedRef.current) {
          setIsPending(true);
          setBusyId(derivedId);
          setError(null);
        }

        const result = await actionRef.current(...args);
        if (mountedRef.current) {
          setData(result);
          optionsRef.current.onSuccess?.(result, ...args);
        }
        return result;
      } catch (err: unknown) {
        const normalized =
          err instanceof Error ? err : new Error(extractErrorMessage(err));
        if (mountedRef.current) {
          setError(normalized);
          optionsRef.current.onError?.(normalized, ...args);
        }
        if (optionsRef.current.rethrow) {
          throw normalized;
        }
        return undefined;
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) {
          setIsPending(false);
          setBusyId(null);
          optionsRef.current.onSettled?.(...args);
        }
      }
    },
    []
  );

  const execute = React.useCallback(
    (...args: TArgs) => runWithId(null, args),
    [runWithId]
  );

  const executeForId = React.useCallback(
    (id: string, ...args: TArgs) => runWithId(id, args),
    [runWithId]
  );

  const isBusyId = React.useCallback(
    (id: string) => isPending && busyId === id,
    [isPending, busyId]
  );

  const reset = React.useCallback(() => {
    setError(null);
    setData(undefined);
  }, []);

  return {
    execute,
    executeForId,
    isPending,
    isLoading: isPending,
    busyId,
    isBusyId,
    error,
    data,
    reset,
  };
}
