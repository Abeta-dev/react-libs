"use client";

import * as React from "react";
import {
  createChunkRecoveryHandler,
  importWithRetry,
  type ChunkRecoveryHandler,
  type ChunkRecoveryOptions,
} from "../lib/chunk-recovery";

export interface LazyWithRetryOptions {
  /** Number of retry attempts after initial dynamic import failure (default: `2`, clamped `0..5`). */
  retries?: number | undefined;
  /** Initial exponential backoff delay in ms (default: `250`). */
  baseDelayMs?: number | undefined;
  /** Upper bound for exponential backoff delay in ms (default: `4_000`). */
  maxDelayMs?: number | undefined;
  /** Custom recovery handler invoked if retries fail due to a stale chunk error. */
  recoveryHandler?: ChunkRecoveryHandler | undefined;
  /** Options used to create a default recovery handler when `autoRecover` is `true` and no `recoveryHandler` is supplied. */
  recoveryOptions?: ChunkRecoveryOptions | undefined;
  /** Automatically trigger throttled hard-reload recovery on exhausted chunk errors (default: `true`). */
  autoRecover?: boolean | undefined;
  /**
   * Forwarded to `importWithRetry`: when `true` (default), keeps the Suspense
   * fallback mounted while a triggered hard-reload navigates the browser instead
   * of flashing an error boundary. Set to `false` to rethrow immediately.
   */
  hangOnReload?: boolean | undefined;
  /** Injectable async delay function for deterministic tests. */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

/**
 * React `lazy()` wrapper with bounded exponential-backoff retries and throttled
 * stale-chunk hard-reload recovery for SPA route/code-splitting chunks.
 */
export function lazyWithRetry<TProps extends object = Record<string, never>>(
  importer: () => Promise<{ default: React.ComponentType<TProps> }>,
  options?: LazyWithRetryOptions
): React.LazyExoticComponent<React.ComponentType<TProps>> {
  const autoRecover = options?.autoRecover ?? true;
  const handler =
    options?.recoveryHandler ??
    (autoRecover ? createChunkRecoveryHandler(options?.recoveryOptions) : undefined);

  return React.lazy(() =>
    importWithRetry(importer, {
      retries: options?.retries,
      baseDelayMs: options?.baseDelayMs,
      maxDelayMs: options?.maxDelayMs,
      recoveryHandler: handler,
      hangOnReload: options?.hangOnReload,
      sleep: options?.sleep,
    })
  );
}
