'use client';

import * as React from 'react';
import {
  isFeatureEnabled,
  normalizeFeatureFlagMap,
  type FeatureFlagDecision,
  type FeatureFlagMap,
} from '../core/feature-flags';

export interface FeatureFlagContextValue {
  /** Normalized boolean map of resolved feature flags. */
  flags: Readonly<Record<string, boolean>>;
  /** True while an async `fetcher` request is in flight. */
  loading: boolean;
  /** Most recent error thrown by `fetcher`, or `null` when healthy. */
  error: Error | null;
  /** Checks whether `flagKey` is enabled, falling back to `fallback` (or provider default). */
  isEnabled: (flagKey: string, fallback?: boolean) => boolean;
  /** Re-executes `fetcher` (aborting any previous in-flight request). */
  refresh: () => Promise<void>;
}

export interface FeatureFlagProviderProps {
  /** Initial or static feature flag map or decision list. */
  flags?: FeatureFlagMap | readonly FeatureFlagDecision[] | undefined;
  /** Optional abort-aware async fetcher returning a flag map or decision list. */
  fetcher?:
    | ((signal: AbortSignal) => Promise<FeatureFlagMap | readonly FeatureFlagDecision[]>)
    | undefined;
  /** Provider-wide fallback when a queried flag key is absent. Default: `false` (fail-closed). */
  fallback?: boolean | undefined;
  children: React.ReactNode;
}

export const FeatureFlagContext = React.createContext<FeatureFlagContextValue | null>(null);

/**
 * Provides normalized, memoized feature flags with abort-safe async loading
 * and explicit `refresh()` support.
 */
export function FeatureFlagProvider({
  flags: propFlags,
  fetcher,
  fallback = false,
  children,
}: FeatureFlagProviderProps): React.JSX.Element {
  const normalizedPropFlags = React.useMemo(
    () => normalizeFeatureFlagMap(propFlags),
    [propFlags]
  );

  const [fetchedFlags, setFetchedFlags] = React.useState<Record<string, boolean> | null>(null);
  const [loading, setLoading] = React.useState<boolean>(Boolean(fetcher));
  const [error, setError] = React.useState<Error | null>(null);

  const controllerRef = React.useRef<AbortController | null>(null);
  const requestIdRef = React.useRef<number>(0);
  const fetcherRef = React.useRef(fetcher);
  const hasFetcher = Boolean(fetcher);

  const executeFetch = React.useCallback(async () => {
    const activeFetcher = fetcherRef.current;
    if (!activeFetcher) {
      setLoading(false);
      setError(null);
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    setLoading(true);
    setError(null);

    try {
      const result = await activeFetcher(controller.signal);
      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }
      setFetchedFlags(normalizeFeatureFlagMap(result));
      setLoading(false);
    } catch (err) {
      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }
      setError(err instanceof Error ? err : new Error(String(err)));
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  React.useEffect(() => {
    if (!hasFetcher) {
      setFetchedFlags(null);
      setLoading(false);
      setError(null);
      return undefined;
    }

    void executeFetch();

    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [hasFetcher, executeFetch]);

  const mergedFlags = React.useMemo<Readonly<Record<string, boolean>>>(() => {
    if (!fetchedFlags) {
      return normalizedPropFlags;
    }
    return { ...normalizedPropFlags, ...fetchedFlags };
  }, [normalizedPropFlags, fetchedFlags]);

  const isEnabled = React.useCallback(
    (flagKey: string, overrideFallback?: boolean): boolean => {
      return isFeatureEnabled(mergedFlags, flagKey, overrideFallback ?? fallback);
    },
    [mergedFlags, fallback]
  );

  const value = React.useMemo<FeatureFlagContextValue>(
    () => ({
      flags: mergedFlags,
      loading,
      error,
      isEnabled,
      refresh: executeFetch,
    }),
    [mergedFlags, loading, error, isEnabled, executeFetch]
  );

  return (
    <FeatureFlagContext.Provider value={value}>
      {children}
    </FeatureFlagContext.Provider>
  );
}

/**
 * Returns the active feature flag context (`flags`, `loading`, `error`, `isEnabled`, `refresh`).
 * Throws if called outside a `<FeatureFlagProvider>`.
 */
export function useFeatureFlags(): FeatureFlagContextValue {
  const context = React.useContext(FeatureFlagContext);
  if (!context) {
    throw new Error('useFeatureFlags must be used within a <FeatureFlagProvider>.');
  }
  return context;
}

/**
 * Evaluates a single feature flag from the nearest `<FeatureFlagProvider>`.
 * When `fallback` is omitted, uses the provider's configured `fallback`
 * (default `false`), and fails closed to `fallback ?? false` outside a provider.
 */
export function useFeatureFlag(flagKey: string, fallback?: boolean): boolean {
  const context = React.useContext(FeatureFlagContext);
  if (!context) {
    return fallback ?? false;
  }
  return context.isEnabled(flagKey, fallback);
}
