import type { RuntimeErrorEvent } from "./error-watchdog";
import { safeJsonStringify } from "./error-watchdog-scrub";

const MAX_WATCHDOG_KEEPALIVE_BYTES = 60 * 1024;
const WATCHDOG_BASE_BACKOFF_MS = 1_000;
const WATCHDOG_MAX_BACKOFF_MS = 60_000;
const WATCHDOG_CIRCUIT_BREAKER_FAILURES = 5;

export interface WatchdogTransportOptions {
  endpoint: string;
  headers?: Record<string, string> | undefined;
  credentials?: RequestCredentials | undefined;
  transport: "auto" | "fetch" | "beacon";
  maxQueueSize: number;
  queue: RuntimeErrorEvent[];
  checkEnabled: () => boolean;
  reportInternalError: (err: unknown) => void;
}

export interface WatchdogFlusher {
  flush: (options?: { useBeacon?: boolean | undefined }) => Promise<boolean>;
  resetBackoff: () => void;
}

function getUtf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length * 2;
}

async function sendWatchdogPayload(
  options: WatchdogTransportOptions,
  hasCustomHeaders: boolean,
  events: RuntimeErrorEvent[],
  preferBeacon: boolean
): Promise<boolean> {
  let payload: string;
  try {
    payload = safeJsonStringify({ events });
  } catch (err) {
    options.reportInternalError(err);
    return false;
  }

  const payloadBytes = getUtf8ByteLength(payload);
  const canUseBeacon =
    !hasCustomHeaders &&
    options.credentials !== "omit" &&
    payloadBytes <= MAX_WATCHDOG_KEEPALIVE_BYTES &&
    typeof navigator !== "undefined" &&
    typeof navigator.sendBeacon === "function";

  if (preferBeacon && canUseBeacon) {
    try {
      const body =
        typeof Blob !== "undefined"
          ? new Blob([payload], { type: "application/json" })
          : payload;
      if (navigator.sendBeacon(options.endpoint, body)) return true;
    } catch (err) {
      options.reportInternalError(err);
    }
  }

  if (typeof fetch !== "function") {
    return false;
  }

  try {
    const useKeepalive = payloadBytes <= MAX_WATCHDOG_KEEPALIVE_BYTES;
    const response = await fetch(options.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers ?? {}),
      },
      body: payload,
      ...(options.credentials !== undefined ? { credentials: options.credentials } : {}),
      ...(useKeepalive ? { keepalive: true } : {}),
    });

    if (!response.ok) {
      void response.body?.cancel?.().catch(() => undefined);
      throw new Error(`Watchdog delivery failed: HTTP ${response.status}`);
    }
    void response.body?.cancel?.().catch(() => undefined);
    return true;
  } catch (err) {
    options.reportInternalError(err);
    return false;
  }
}

function trySendBeaconBatch(
  options: WatchdogTransportOptions,
  hasCustomHeaders: boolean
): boolean {
  if (hasCustomHeaders || options.credentials === "omit") return false;
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return false;
  const batch = options.queue.splice(0, options.queue.length);
  try {
    const payload = safeJsonStringify({ events: batch });
    if (getUtf8ByteLength(payload) > MAX_WATCHDOG_KEEPALIVE_BYTES) {
      options.queue.unshift(...batch);
      return false;
    }
    const body =
      typeof Blob !== "undefined"
        ? new Blob([payload], { type: "application/json" })
        : payload;
    if (navigator.sendBeacon(options.endpoint, body)) return true;
  } catch (err) {
    options.reportInternalError(err);
  }
  options.queue.unshift(...batch);
  return false;
}

export function createWatchdogFlusher(options: WatchdogTransportOptions): WatchdogFlusher {
  const hasCustomHeaders = Boolean(options.headers && Object.keys(options.headers).length > 0);
  let inFlightFlush: Promise<boolean> | null = null;
  let consecutiveFailures = 0;
  let nextAllowedFlushAt = 0;
  let circuitOpenUntil = 0;

  const resetBackoff = () => {
    consecutiveFailures = 0;
    nextAllowedFlushAt = 0;
    circuitOpenUntil = 0;
  };

  const isBackoffBlocked = () => {
    const now = Date.now();
    return now < circuitOpenUntil || now < nextAllowedFlushAt;
  };

  const recordFailure = (batch: RuntimeErrorEvent[]) => {
    consecutiveFailures += 1;
    const backoffMs = Math.min(
      WATCHDOG_MAX_BACKOFF_MS,
      WATCHDOG_BASE_BACKOFF_MS * 2 ** Math.min(consecutiveFailures - 1, 10)
    );
    const failureTime = Date.now();
    nextAllowedFlushAt = failureTime + backoffMs;
    if (consecutiveFailures >= WATCHDOG_CIRCUIT_BREAKER_FAILURES) {
      circuitOpenUntil = failureTime + WATCHDOG_MAX_BACKOFF_MS;
    }
    const available = Math.max(0, options.maxQueueSize - options.queue.length);
    if (available > 0) {
      options.queue.unshift(...batch.slice(-available));
    }
  };

  const executeFlush = async (flushOpts?: { useBeacon?: boolean | undefined }): Promise<boolean> => {
    if (!options.checkEnabled()) return false;
    if (options.queue.length === 0) return true;
    if (isBackoffBlocked()) return false;

    const batch = options.queue.splice(0, options.queue.length);
    const preferBeacon = flushOpts?.useBeacon === true || options.transport === "beacon";
    const ok = await sendWatchdogPayload(options, hasCustomHeaders, batch, preferBeacon);
    if (ok) {
      resetBackoff();
      return true;
    }
    recordFailure(batch);
    return false;
  };

  const flush = (flushOpts?: { useBeacon?: boolean | undefined }): Promise<boolean> => {
    if (inFlightFlush) {
      if (
        flushOpts?.useBeacon === true &&
        options.queue.length > 0 &&
        options.checkEnabled() &&
        !isBackoffBlocked() &&
        trySendBeaconBatch(options, hasCustomHeaders)
      ) {
        return Promise.resolve(true);
      }
      return inFlightFlush;
    }
    const flight = executeFlush(flushOpts).finally(() => {
      if (inFlightFlush === flight) {
        inFlightFlush = null;
      }
    });
    inFlightFlush = flight;
    return flight;
  };

  return { flush, resetBackoff };
}
