import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRuntimeErrorWatchdog } from "../error-watchdog";

describe("createRuntimeErrorWatchdog", () => {
  const originalSendBeacon = navigator.sendBeacon;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      writable: true,
      value: originalSendBeacon,
    });
    globalThis.fetch = originalFetch;
  });

  it("captures window error and unhandledrejection events and flushes via fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      headers: { "X-Service": "web" },
      batchSize: 10,
      flushIntervalMs: 5000,
    });

    watchdog.start();
    expect(watchdog.isRunning()).toBe(true);

    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "ReferenceError: missingVar is not defined",
        filename: "app.js",
        lineno: 42,
        colno: 9,
      })
    );

    const rejectionEvent = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejectionEvent, "reason", {
      value: new Error("Async failure"),
    });
    window.dispatchEvent(rejectionEvent);

    expect(watchdog.getPendingCount()).toBe(2);

    const flushed = await watchdog.flush();
    expect(flushed).toBe(true);
    expect(watchdog.getPendingCount()).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://telemetry.example.test/errors");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Service"]).toBe("web");

    const parsed = JSON.parse(init.body as string) as {
      events: Array<{ kind: string; message: string; source?: string; line?: number }>;
    };
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0]).toMatchObject({
      kind: "runtime",
      message: "ReferenceError: missingVar is not defined",
      source: "app.js",
      line: 42,
    });
    expect(parsed.events[1]).toMatchObject({
      kind: "unhandled_rejection",
      message: "Async failure",
    });

    watchdog.stop();
    expect(watchdog.isRunning()).toBe(false);
  });

  it("burst-throttles and deduplicates repeated error floods within throttleWindowMs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      throttleWindowMs: 5000,
      batchSize: 50,
    });

    watchdog.start();

    for (let i = 0; i < 25; i++) {
      watchdog.captureError(new Error("Maximum update depth exceeded"));
    }

    expect(watchdog.getPendingCount()).toBe(1);

    await watchdog.flush();
    const firstPayload = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { events: Array<{ count: number; message: string }> };

    expect(firstPayload.events).toHaveLength(1);
    expect(firstPayload.events[0]?.message).toBe("Maximum update depth exceeded");
    expect(firstPayload.events[0]?.count).toBe(25);

    // Advance past throttle window and verify a new occurrence is recorded
    vi.advanceTimersByTime(5100);
    watchdog.captureError(new Error("Maximum update depth exceeded"));
    expect(watchdog.getPendingCount()).toBe(1);

    watchdog.stop();
  });

  it("records API failures via recordApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      metadata: { env: "test" },
    });

    watchdog.recordApiError({
      url: "/api/v1/items",
      method: "post",
      status: 503,
      message: "Service Unavailable",
      metadata: { requestId: "req-42" },
    });

    expect(watchdog.getPendingCount()).toBe(1);
    await watchdog.flush();

    const parsed = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as {
      events: Array<{
        kind: string;
        status: number;
        method: string;
        url: string;
        metadata: Record<string, unknown>;
      }>;
    };

    expect(parsed.events[0]).toMatchObject({
      kind: "api_error",
      status: 503,
      method: "POST",
      url: "/api/v1/items",
      metadata: { env: "test", requestId: "req-42" },
    });
  });

  it("detects main-thread freezes when heartbeat drift exceeds freezeThresholdMs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      detectFreeze: true,
      heartbeatIntervalMs: 500,
      freezeThresholdMs: 1500,
      flushIntervalMs: 0,
    });

    watchdog.start();

    // Simulate a 2200ms main-thread stall before the next heartbeat fires
    vi.setSystemTime(Date.now() + 2200);
    vi.advanceTimersByTime(500);

    expect(watchdog.getPendingCount()).toBe(1);
    await watchdog.flush();

    const parsed = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { events: Array<{ kind: string; freezeDurationMs: number }> };

    expect(parsed.events[0]?.kind).toBe("main_thread_freeze");
    expect(parsed.events[0]?.freezeDurationMs).toBeGreaterThan(1500);

    watchdog.stop();
  });

  it("uses navigator.sendBeacon on pagehide or when beacon transport is requested", async () => {
    const beaconMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      writable: true,
      value: beaconMock,
    });

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
    });

    watchdog.start();
    watchdog.captureError(new Error("Unload error"));

    window.dispatchEvent(new Event("pagehide"));
    await Promise.resolve();

    expect(beaconMock).toHaveBeenCalledTimes(1);
    expect(beaconMock.mock.calls[0]?.[0]).toBe("https://telemetry.example.test/errors");
    expect(watchdog.getPendingCount()).toBe(0);

    watchdog.stop();
  });

  it("re-queues failed batches when fetch fails and invokes onError", async () => {
    const onError = vi.fn();
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      onError,
    });

    watchdog.captureError(new Error("Temporary outage"));
    const ok = await watchdog.flush();

    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(watchdog.getPendingCount()).toBe(1);
  });

  it("ignores OS sleep/wake jumps exceeding maxFreezeDriftMs and skips freezes while document.hidden", () => {
    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      detectFreeze: true,
      heartbeatIntervalMs: 500,
      freezeThresholdMs: 1500,
      maxFreezeDriftMs: 10_000,
      flushIntervalMs: 0,
    });

    watchdog.start();

    // Sleep/wake gap of 60s exceeds maxFreezeDriftMs (10s) -> ignored
    vi.setSystemTime(Date.now() + 60_000);
    vi.advanceTimersByTime(500);
    expect(watchdog.getPendingCount()).toBe(0);

    // Background tab (document.hidden = true) -> freeze suppressed
    const hiddenGetter = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    vi.setSystemTime(Date.now() + 3000);
    vi.advanceTimersByTime(500);
    expect(watchdog.getPendingCount()).toBe(0);

    // Returning to foreground via visibilitychange resets heartbeat clock
    hiddenGetter.mockReturnValue(false);
    vi.setSystemTime(Date.now() + 4000);
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(500);
    expect(watchdog.getPendingCount()).toBe(0);

    watchdog.stop();
  });

  it("honors isEnabled consent gate, sanitizeText scrubbing, beforeSend mutation/drop, and ignoredStatuses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let consent = false;
    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      isEnabled: () => consent,
      ignoredStatuses: [401, 404],
      sanitizeText: (text) => text.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]"),
      beforeSend: (event) => {
        if (event.message.includes("DROP_ME")) return null;
        return { ...event, metadata: { ...(event.metadata ?? {}), reviewed: true } };
      },
    });

    // Disabled by consent -> nothing captured
    watchdog.captureError(new Error("Should not capture"));
    expect(watchdog.getPendingCount()).toBe(0);
    expect(await watchdog.flush()).toBe(false);

    consent = true;
    // Ignored statuses dropped
    watchdog.recordApiError({ url: "/api/session", status: 401 });
    watchdog.recordApiError({ url: "/api/missing", status: 404 });
    expect(watchdog.getPendingCount()).toBe(0);

    // Dropped by beforeSend
    watchdog.captureError(new Error("DROP_ME internal noise"));
    expect(watchdog.getPendingCount()).toBe(0);

    // Sanitized and enriched
    watchdog.captureError(new Error("Auth failed with Bearer secret-token-123"));
    expect(watchdog.getPendingCount()).toBe(1);

    await watchdog.flush();
    const parsed = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as { events: Array<{ message: string; metadata?: Record<string, unknown> }> };
    expect(parsed.events[0]?.message).toBe("Auth failed with Bearer [REDACTED]");
    expect(parsed.events[0]?.metadata).toEqual({ reviewed: true });
  });

  it("detects runaway API request loops in a sliding window", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      flushIntervalMs: 0,
      apiLoopDetection: {
        enabled: true,
        windowMs: 5000,
        threshold: 4,
      },
    });

    expect(watchdog.recordApiRequest({ url: "/api/items?page=1", method: "GET" })).toBe(false);
    expect(watchdog.recordApiRequest({ url: "/api/items?page=2", method: "GET" })).toBe(false);
    expect(watchdog.recordApiRequest({ url: "/api/items?page=3", method: "GET" })).toBe(false);
    expect(watchdog.recordApiRequest({ url: "/api/items?page=4", method: "GET" })).toBe(true);

    expect(watchdog.getPendingCount()).toBe(1);
    await watchdog.flush();

    const parsed = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as {
      events: Array<{
        kind: string;
        message: string;
        metadata?: { requestCountInWindow?: number; windowMs?: number };
      }>;
    };
    expect(parsed.events[0]?.kind).toBe("api_loop");
    expect(parsed.events[0]?.message).toContain("GET /api/items");
    expect(parsed.events[0]?.metadata?.requestCountInWindow).toBe(4);
    expect(parsed.events[0]?.metadata?.windowMs).toBe(5000);
  });

  it("scrubs secrets by default, fails closed when sanitizeText throws, prevents re-entrancy/self-loops, and serializes circular metadata", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      flushIntervalMs: 0,
      apiLoopDetection: { enabled: true, threshold: 2, windowMs: 5000 },
    });

    // Self-endpoint failures & requests are ignored to prevent infinite telemetry storms
    watchdog.recordApiError({ url: "https://telemetry.example.test/errors?retry=1", status: 500 });
    expect(watchdog.recordApiRequest({ url: "https://telemetry.example.test/errors", method: "POST" })).toBe(false);
    expect(watchdog.recordApiRequest({ url: "https://telemetry.example.test/errors", method: "POST" })).toBe(false);
    expect(watchdog.getPendingCount()).toBe(0);

    // Built-in default secret scrubbing across message, URL, and metadata + circular metadata handling
    const circular: Record<string, unknown> = {
      token: "raw-secret-token",
      note: "Called https://admin:superpass@api.example.test/v1?access_token=abc123456&ok=1",
    };
    circular.self = circular;

    watchdog.captureError(
      new Error("Failed Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sigvalue123"),
      circular
    );
    expect(watchdog.getPendingCount()).toBe(1);

    const flushed = await watchdog.flush();
    expect(flushed).toBe(true);

    const parsed = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string
    ) as {
      events: Array<{
        message: string;
        metadata?: { token?: string; note?: string; self?: string };
      }>;
    };
    expect(parsed.events[0]?.message).toBe("Failed Bearer [REDACTED]");
    expect(parsed.events[0]?.metadata?.token).toBe("[REDACTED]");
    expect(parsed.events[0]?.metadata?.note).toContain("[REDACTED]:[REDACTED]@");
    expect(parsed.events[0]?.metadata?.note).toContain("access_token=[REDACTED]");
    expect(parsed.events[0]?.metadata?.self).toBe("[Circular]");

    // Fail-closed sanitizeText + re-entrant/throwing onError cannot recurse or leak secrets
    const recursiveWatchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      flushIntervalMs: 0,
      sanitizeText: () => {
        throw new Error("scrubber crashed");
      },
      onError: () => {
        recursiveWatchdog.captureError(new Error("recursive capture"));
        throw new Error("onError crashed too");
      },
    });

    expect(() => recursiveWatchdog.captureError(new Error("SUPER_SECRET_RAW_PII"))).not.toThrow();
    expect(recursiveWatchdog.getPendingCount()).toBe(1);
    await recursiveWatchdog.flush();
    const failClosedPayload = JSON.parse(
      (fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string
    ) as { events: Array<{ message: string }> };
    expect(failClosedPayload.events[0]?.message).toBe("[REDACTED]");
    expect(failClosedPayload.events[0]?.message).not.toContain("SUPER_SECRET_RAW_PII");
  });

  it("caps dedup and API-loop tracking maps under high-cardinality floods without OOM", () => {
    const watchdog = createRuntimeErrorWatchdog({
      endpoint: "https://telemetry.example.test/errors",
      flushIntervalMs: 0,
      maxQueueSize: 10,
      batchSize: 1000,
      apiLoopDetection: { enabled: true, threshold: 5, windowMs: 60_000 },
    });

    for (let i = 0; i < 650; i += 1) {
      watchdog.captureError(new Error(`Unique error #${i}`));
      watchdog.recordApiRequest({ url: `/api/resource/${i}`, method: "GET" });
    }

    expect(watchdog.getPendingCount()).toBe(10);
  });
});
