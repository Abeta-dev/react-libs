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
});
