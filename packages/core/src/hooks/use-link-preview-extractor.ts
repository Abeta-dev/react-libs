"use client";

import * as React from "react";
import { extractErrorMessage } from "../lib/http";
import { extractFirstSafeUrl } from "../lib/url";

export { extractFirstSafeUrl };

export interface UseLinkPreviewExtractorOptions<TPreview> {
  /** Current composer or input text to scan for the first safe HTTP(S) URL. */
  text: string;
  /** Async fetcher called after debounce for uncached, non-dismissed URLs. */
  fetchPreview: (url: string, signal: AbortSignal) => Promise<TPreview | null>;
  /** Enable or pause extraction and preview fetching (default: `true`). */
  enabled?: boolean | undefined;
  /** Debounce duration in milliseconds before calling `fetchPreview` (default: `350`). */
  debounceMs?: number | undefined;
  /** Maximum number of preview entries kept in the bounded in-memory LRU cache (default: `32`). */
  maxCacheEntries?: number | undefined;
  /** Whether non-abort fetch rejections should be cached as `null` (default: `false`). */
  cacheErrors?: boolean | undefined;
  /** Optional scope identifier (e.g. draft or thread ID); changing it resets dismissed and active preview state. */
  scopeKey?: string | undefined;
  /** Optional callback invoked when `fetchPreview` rejects with a non-abort error. */
  onError?: ((error: Error, url: string) => void) | undefined;
}

export interface UseLinkPreviewExtractorResult<TPreview> {
  /** First safe HTTP(S) URL found in `text`, or `null` when disabled or absent. */
  url: string | null;
  /** Resolved preview payload for `url`, or `null` when absent, dismissed, or loading. */
  preview: TPreview | null;
  /** `true` while debouncing or fetching the preview for `url`. */
  isLoading: boolean;
  /** Last non-abort error for the active `url`, or `null`. */
  error: Error | null;
  /** `true` if the user dismissed the preview for the active `url`. */
  isDismissed: boolean;
  /** Dismisses the preview for the active URL; remains dismissed until the extracted URL changes. */
  dismiss: () => void;
  /** Resets dismissed state, active preview, and error. */
  reset: () => void;
  /** Clears the bounded in-memory preview cache. */
  clearCache: () => void;
}

interface PreviewState<TPreview> {
  resolvedUrl: string | null;
  preview: TPreview | null;
  isLoading: boolean;
  error: Error | null;
}

interface FetchRuntimeRefs<TPreview> {
  fetchPreviewRef: React.RefObject<(url: string, signal: AbortSignal) => Promise<TPreview | null>>;
  onErrorRef: React.RefObject<((error: Error, url: string) => void) | undefined>;
  cacheRef: React.RefObject<Map<string, TPreview | null>>;
  maxCacheEntriesRef: React.RefObject<number>;
  cacheErrorsRef: React.RefObject<boolean>;
}

const DEFAULT_DEBOUNCE_MS = 350;
const DEFAULT_MAX_CACHE_ENTRIES = 32;
const MAX_TIMEOUT_MS = 2_147_483_647;
const EMPTY_PREVIEW_STATE = Object.freeze({
  resolvedUrl: null,
  preview: null,
  isLoading: false,
  error: null,
});

function clampDebounceMs(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(MAX_TIMEOUT_MS, Math.floor(value))
    : DEFAULT_DEBOUNCE_MS;
}

function clampCacheLimit(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_MAX_CACHE_ENTRIES;
}

function isCanceledFetchError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  return (
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    error.name === "AbortError"
  );
}

function readLruPreview<TPreview>(
  cache: Map<string, TPreview | null>,
  url: string
): { hit: true; value: TPreview | null } | { hit: false } {
  if (!cache.has(url)) return { hit: false };
  const value = cache.get(url) ?? null;
  cache.delete(url);
  cache.set(url, value);
  return { hit: true, value };
}

function writeLruPreview<TPreview>(
  cache: Map<string, TPreview | null>,
  url: string,
  value: TPreview | null,
  maxEntries: number
): void {
  if (cache.has(url)) cache.delete(url);
  cache.set(url, value);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function schedulePreviewFetch<TPreview>(
  targetUrl: string,
  debounceMs: number,
  refs: FetchRuntimeRefs<TPreview>,
  setState: React.Dispatch<React.SetStateAction<PreviewState<TPreview>>>
): () => void {
  const controller = new AbortController();
  setState({ resolvedUrl: targetUrl, preview: null, isLoading: true, error: null });

  const runFetch = () => {
    let request: Promise<TPreview | null>;
    try {
      request = Promise.resolve(refs.fetchPreviewRef.current(targetUrl, controller.signal));
    } catch (syncErr: unknown) {
      request = Promise.reject(syncErr);
    }

    request.then(
      (result) => {
        if (controller.signal.aborted) return;
        const normalized = result ?? null;
        writeLruPreview(refs.cacheRef.current, targetUrl, normalized, refs.maxCacheEntriesRef.current);
        setState({ resolvedUrl: targetUrl, preview: normalized, isLoading: false, error: null });
      },
      (err: unknown) => {
        if (isCanceledFetchError(err, controller.signal)) return;
        const normalizedErr = err instanceof Error ? err : new Error(extractErrorMessage(err));
        if (refs.cacheErrorsRef.current) {
          writeLruPreview(refs.cacheRef.current, targetUrl, null, refs.maxCacheEntriesRef.current);
        }
        setState({ resolvedUrl: targetUrl, preview: null, isLoading: false, error: normalizedErr });
        refs.onErrorRef.current?.(normalizedErr, targetUrl);
      }
    );
  };

  if (debounceMs === 0) {
    runFetch();
    return () => controller.abort();
  }

  const timer = globalThis.setTimeout(runFetch, debounceMs);
  return () => {
    globalThis.clearTimeout(timer);
    controller.abort();
  };
}

function usePreviewFetchEffect<TPreview>(
  enabled: boolean,
  detectedUrl: string | null,
  isDismissed: boolean,
  safeDebounceMs: number,
  scopeKey: string | undefined,
  resetEpoch: number,
  refs: FetchRuntimeRefs<TPreview>,
  setState: React.Dispatch<React.SetStateAction<PreviewState<TPreview>>>
): void {
  const { fetchPreviewRef, onErrorRef, cacheRef, maxCacheEntriesRef, cacheErrorsRef } = refs;

  React.useEffect(() => {
    if (!enabled || !detectedUrl) {
      setState(EMPTY_PREVIEW_STATE);
      return;
    }
    if (isDismissed) {
      setState({ resolvedUrl: detectedUrl, preview: null, isLoading: false, error: null });
      return;
    }
    const cached = readLruPreview(cacheRef.current, detectedUrl);
    if (cached.hit) {
      setState({ resolvedUrl: detectedUrl, preview: cached.value, isLoading: false, error: null });
      return;
    }
    return schedulePreviewFetch(
      detectedUrl,
      safeDebounceMs,
      { fetchPreviewRef, onErrorRef, cacheRef, maxCacheEntriesRef, cacheErrorsRef },
      setState
    );
  }, [
    detectedUrl,
    isDismissed,
    enabled,
    safeDebounceMs,
    scopeKey,
    resetEpoch,
    fetchPreviewRef,
    onErrorRef,
    cacheRef,
    maxCacheEntriesRef,
    cacheErrorsRef,
    setState,
  ]);
}

function usePreviewRuntimeRefs<TPreview>(
  fetchPreview: (url: string, signal: AbortSignal) => Promise<TPreview | null>,
  onError: ((error: Error, url: string) => void) | undefined,
  safeMaxCache: number,
  cacheErrors: boolean,
  detectedUrl: string | null
) {
  const cacheRef = React.useRef<Map<string, TPreview | null>>(new Map());
  const fetchPreviewRef = React.useRef(fetchPreview);
  const onErrorRef = React.useRef(onError);
  const maxCacheEntriesRef = React.useRef(safeMaxCache);
  const cacheErrorsRef = React.useRef(cacheErrors);
  const detectedUrlRef = React.useRef<string | null>(detectedUrl);

  React.useEffect(() => {
    fetchPreviewRef.current = fetchPreview;
    onErrorRef.current = onError;
    maxCacheEntriesRef.current = safeMaxCache;
    cacheErrorsRef.current = cacheErrors;
    detectedUrlRef.current = detectedUrl;
  }, [fetchPreview, onError, safeMaxCache, cacheErrors, detectedUrl]);

  React.useEffect(() => {
    const cache = cacheRef.current;
    while (cache.size > safeMaxCache) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }, [safeMaxCache]);

  return { fetchPreviewRef, onErrorRef, cacheRef, maxCacheEntriesRef, cacheErrorsRef, detectedUrlRef };
}

/**
 * Extracts the first safe HTTP(S) URL from composer text, debounces preview fetches,
 * caches resolved previews in a bounded in-memory LRU cache, supports per-URL dismissal,
 * and aborts stale requests cleanly on text change or unmount.
 */
export function useLinkPreviewExtractor<TPreview>(
  options: UseLinkPreviewExtractorOptions<TPreview>
): UseLinkPreviewExtractorResult<TPreview> {
  const { text, fetchPreview, enabled = true, debounceMs, maxCacheEntries, cacheErrors = false, scopeKey, onError } = options;

  const safeDebounceMs = clampDebounceMs(debounceMs);
  const safeMaxCache = clampCacheLimit(maxCacheEntries);
  const detectedUrl = React.useMemo(() => (enabled ? extractFirstSafeUrl(text) : null), [text, enabled]);

  const [state, setState] = React.useState<PreviewState<TPreview>>(EMPTY_PREVIEW_STATE);
  const [dismissedUrl, setDismissedUrl] = React.useState<string | null>(null);
  const [resetEpoch, setResetEpoch] = React.useState(0);
  const refs = usePreviewRuntimeRefs(fetchPreview, onError, safeMaxCache, cacheErrors, detectedUrl);

  React.useEffect(() => {
    if (scopeKey !== undefined) {
      setDismissedUrl(null);
      setState(EMPTY_PREVIEW_STATE);
    }
  }, [scopeKey]);

  React.useEffect(() => {
    if (dismissedUrl !== null && dismissedUrl !== detectedUrl) {
      setDismissedUrl(null);
    }
  }, [detectedUrl, dismissedUrl]);

  const isDismissed = detectedUrl !== null && dismissedUrl === detectedUrl;
  usePreviewFetchEffect(enabled, detectedUrl, isDismissed, safeDebounceMs, scopeKey, resetEpoch, refs, setState);

  const dismiss = React.useCallback(() => {
    const current = refs.detectedUrlRef.current;
    if (current) setDismissedUrl(current);
    setState({ resolvedUrl: current, preview: null, isLoading: false, error: null });
  }, [refs.detectedUrlRef]);

  const reset = React.useCallback(() => {
    setDismissedUrl(null);
    setState(EMPTY_PREVIEW_STATE);
    setResetEpoch((n) => n + 1);
  }, []);

  const clearCache = React.useCallback(() => {
    refs.cacheRef.current.clear();
  }, [refs.cacheRef]);

  const isMatched = detectedUrl !== null && !isDismissed && state.resolvedUrl === detectedUrl;
  return {
    url: detectedUrl,
    preview: isMatched ? state.preview : null,
    isLoading: isMatched ? state.isLoading : false,
    error: isMatched ? state.error : null,
    isDismissed,
    dismiss,
    reset,
    clearCache,
  };
}
