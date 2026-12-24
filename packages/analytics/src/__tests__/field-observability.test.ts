import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createConsentController,
  defineAnalyticsTaxonomy,
  createTypedTracker,
  WEB_VITAL_THRESHOLDS,
  rateWebVital,
  observeWebVitals,
  createWebVitalsAnalyticsReporter,
  createErrorBoundaryReporter,
  createTraceparent,
  parseTraceparent,
  createObservabilityHeaders,
  initAnalytics,
  getAnalyticsEngine,
  type AnalyticsAdapter,
  type AnalyticsEvent,
  type TaxonomyEventName,
  type WebVitalMetric,
} from "../index";

describe("Field Observability Primitives (@abeta.dev/analytics)", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  describe("createConsentController & AnalyticsEngine consent gate", () => {
    it("defaults to unset/false, persists to localStorage, and isolates throwing listeners", () => {
      const storageKey = "abeta_test_consent";
      const controller = createConsentController({ storageKey });
      expect(controller.getState()).toBe("unset");
      expect(controller.hasConsent()).toBe(false);

      const received: Array<{ granted: boolean; state: string }> = [];
      const badListener = vi.fn(() => {
        throw new Error("subscriber failed");
      });
      const goodListener = vi.fn((granted: boolean, state: string) => {
        received.push({ granted, state });
      });

      const unsubBad = controller.subscribe(badListener);
      controller.subscribe(goodListener);

      expect(() => controller.setConsent(true)).not.toThrow();
      expect(controller.hasConsent()).toBe(true);
      expect(controller.getState()).toBe("granted");
      expect(window.localStorage.getItem(storageKey)).toBe("granted");
      expect(received).toEqual([{ granted: true, state: "granted" }]);

      // Rehydrates from storageKey on new controller instance
      const reloaded = createConsentController({ storageKey });
      expect(reloaded.hasConsent()).toBe(true);
      expect(reloaded.getState()).toBe("granted");

      // Unsubscribe stops further notifications; reset clears storage
      unsubBad();
      controller.setConsent(false);
      expect(badListener).toHaveBeenCalledTimes(1);
      expect(received).toEqual([
        { granted: true, state: "granted" },
        { granted: false, state: "denied" },
      ]);

      controller.reset();
      expect(controller.getState()).toBe("unset");
      expect(window.localStorage.getItem(storageKey)).toBeNull();
    });

    it("honors navigator.doNotTrack when respectDoNotTrack is enabled", () => {
      const originalDnt = Object.getOwnPropertyDescriptor(navigator, "doNotTrack");
      Object.defineProperty(navigator, "doNotTrack", {
        configurable: true,
        value: "1",
      });
      try {
        const controller = createConsentController({
          initialConsent: true,
          respectDoNotTrack: true,
        });
        expect(controller.hasConsent()).toBe(false);
        expect(controller.getState()).toBe("denied");

        // Explicit opt-in still overrides DNT at runtime
        controller.setConsent(true);
        expect(controller.hasConsent()).toBe(true);
      } finally {
        if (originalDnt) {
          Object.defineProperty(navigator, "doNotTrack", originalDnt);
        } else {
          Object.defineProperty(navigator, "doNotTrack", {
            configurable: true,
            value: null,
          });
        }
      }
    });

    it("gates AnalyticsEngine track, trackPageView, identify, and DOM tracking until consent is granted", async () => {
      const events: AnalyticsEvent[] = [];
      const adapter: AnalyticsAdapter = {
        name: "consent_mock",
        track: vi.fn((ev) => {
          events.push(ev);
        }),
        trackBatch: vi.fn((batch) => {
          events.push(...batch);
        }),
        identify: vi.fn(),
        reset: vi.fn(),
      };

      const engine = initAnalytics({
        adapters: [adapter],
        batchSize: 1,
        consentRequired: true,
        autoTrackDom: false,
        autoTrackPages: true,
      });

      expect(engine.hasConsent()).toBe(false);

      // Initial auto page view + manual calls before opt-in must NOT enqueue or dispatch
      engine.track("blocked_event", { step: 1 });
      engine.trackPageView({ path: "/blocked" });
      engine.identify("usr_blocked", { role: "buyer" });
      await engine.flush();

      expect(events).toHaveLength(0);
      expect(adapter.identify).not.toHaveBeenCalled();
      expect(engine.getSessionManager().getUserId()).toBeUndefined();

      // Grant consent -> events and identify now flow normally
      engine.setConsent(true);
      expect(engine.hasConsent()).toBe(true);

      engine.identify("usr_consented", { role: "vendor" });
      engine.track("allowed_event", { step: 2 });
      engine.trackPageView({ path: "/allowed" });
      await engine.flush();

      expect(adapter.identify).toHaveBeenCalledWith("usr_consented", { role: "vendor" });
      expect(events.map((e) => e.eventName)).toContain("allowed_event");
      expect(events.map((e) => e.eventName)).toContain("page_view");

      // Revoking consent suppresses subsequent events
      const countAfterGrant = events.length;
      engine.setConsent(false);
      engine.track("revoked_event");
      await engine.flush();
      expect(events).toHaveLength(countAfterGrant);
    });
  });

  describe("defineAnalyticsTaxonomy & createTypedTracker", () => {
    it("freezes valid snake_case taxonomies and rejects malformed or overly long event names", () => {
      const EVENTS = defineAnalyticsTaxonomy({
        CHECKOUT_STARTED: "checkout_started",
        PAYOUT_SUBMITTED: "payout_submitted_v1",
      });
      const sampleName: TaxonomyEventName<typeof EVENTS> = EVENTS.CHECKOUT_STARTED;
      expect(sampleName).toBe("checkout_started");
      expect(Object.isFrozen(EVENTS)).toBe(true);

      expect(() => defineAnalyticsTaxonomy({ BAD: "Checkout-Started" })).toThrow(TypeError);
      expect(() => defineAnalyticsTaxonomy({ EMPTY: "" })).toThrow(TypeError);
      expect(() => defineAnalyticsTaxonomy({ DIGIT: "1_leading_digit" })).toThrow(TypeError);
      expect(() =>
        defineAnalyticsTaxonomy({ TOO_LONG: "a".repeat(41) })
      ).toThrow(TypeError);
    });

    it("tracks strongly typed payloads and isolates sink errors", () => {
      const sink = { track: vi.fn() };
      const tracker = createTypedTracker<{
        checkout_started: { amountInr: number };
        banner_dismissed: undefined;
      }>(sink);

      tracker.track("checkout_started", { amountInr: 125000 });
      tracker.track("banner_dismissed");

      expect(sink.track).toHaveBeenNthCalledWith(1, "checkout_started", { amountInr: 125000 });
      expect(sink.track).toHaveBeenNthCalledWith(2, "banner_dismissed", undefined);

      const onError = vi.fn();
      const throwingTracker = createTypedTracker<{ failed_event: { ok: boolean } }>(
        {
          track: () => {
            throw new Error("sink down");
          },
        },
        { onError }
      );
      expect(() => throwingTracker.track("failed_event", { ok: false })).not.toThrow();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "sink down" }));
    });
  });

  describe("Web Vitals (rateWebVital, observeWebVitals, createWebVitalsAnalyticsReporter)", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("rates all five Core Web Vitals against canonical thresholds", () => {
      expect(WEB_VITAL_THRESHOLDS.LCP).toEqual([2500, 4000]);
      expect(WEB_VITAL_THRESHOLDS.INP).toEqual([200, 500]);
      expect(WEB_VITAL_THRESHOLDS.CLS).toEqual([0.1, 0.25]);
      expect(WEB_VITAL_THRESHOLDS.FCP).toEqual([1800, 3000]);
      expect(WEB_VITAL_THRESHOLDS.TTFB).toEqual([800, 1800]);

      expect(rateWebVital("LCP", 2500)).toBe("good");
      expect(rateWebVital("LCP", 3200)).toBe("needs-improvement");
      expect(rateWebVital("LCP", 4500)).toBe("poor");
      expect(rateWebVital("CLS", 0.05)).toBe("good");
      expect(rateWebVital("CLS", 0.2)).toBe("needs-improvement");
      expect(rateWebVital("CLS", 0.3)).toBe("poor");
      expect(rateWebVital("INP", 180)).toBe("good");
      expect(rateWebVital("FCP", 1900)).toBe("needs-improvement");
      expect(rateWebVital("TTFB", 2100)).toBe("poor");
      expect(rateWebVital("TTFB", Number.NaN)).toBe("poor");
    });

    it("observes PerformanceObserver entries, flushes LCP/CLS/INP on pagehide, and disconnects cleanly", () => {
      const originalObserver = globalThis.PerformanceObserver;
      const registered: Array<{
        type: string;
        callback: PerformanceObserverCallback;
        disconnect: ReturnType<typeof vi.fn>;
        instance: PerformanceObserver;
      }> = [];

      class MockPerformanceObserver {
        callback: PerformanceObserverCallback;
        disconnect = vi.fn();
        constructor(cb: PerformanceObserverCallback) {
          this.callback = cb;
        }
        observe(options: PerformanceObserverInit) {
          registered.push({
            type: options.type ?? "",
            callback: this.callback,
            disconnect: this.disconnect,
            instance: this as unknown as PerformanceObserver,
          });
        }
        takeRecords() {
          return [];
        }
      }

      Object.defineProperty(globalThis, "PerformanceObserver", {
        configurable: true,
        writable: true,
        value: MockPerformanceObserver,
      });

      try {
        const metrics: WebVitalMetric[] = [];
        const disconnect = observeWebVitals((m) => metrics.push(m));

        const trigger = (type: string, entries: Array<Record<string, unknown>>) => {
          const rec = registered.find((r) => r.type === type);
          expect(rec).toBeDefined();
          rec?.callback(
            { getEntries: () => entries as unknown as PerformanceEntry[] } as PerformanceObserverEntryList,
            rec.instance
          );
        };

        trigger("navigation", [{ responseStart: 420, activationStart: 20, type: "navigate" }]);
        trigger("paint", [{ name: "first-contentful-paint", startTime: 1100 }]);
        trigger("largest-contentful-paint", [{ startTime: 1850 }, { startTime: 2200 }]);
        trigger("layout-shift", [
          { value: 0.04, hadRecentInput: false, startTime: 100 },
          { value: 0.03, hadRecentInput: false, startTime: 300 },
          { value: 0.5, hadRecentInput: true, startTime: 400 },
        ]);
        trigger("event", [
          { interactionId: 1, duration: 96 },
          { interactionId: 2, duration: 168 },
        ]);

        // TTFB and FCP emit immediately; LCP/CLS/INP flush on pagehide
        expect(metrics.map((m) => m.name)).toEqual(["TTFB", "FCP"]);
        expect(metrics[0]?.value).toBe(400);
        expect(metrics[0]?.navigationType).toBe("navigate");

        window.dispatchEvent(new Event("pagehide"));
        // Duplicate pagehide does not double-emit
        window.dispatchEvent(new Event("pagehide"));

        const byName = new Map(metrics.map((m) => [m.name, m]));
        expect(byName.get("LCP")?.value).toBe(2200);
        expect(byName.get("LCP")?.rating).toBe("good");
        expect(byName.get("CLS")?.value).toBeCloseTo(0.07, 6);
        expect(byName.get("CLS")?.rating).toBe("good");
        expect(byName.get("INP")?.value).toBe(168);
        expect(byName.get("INP")?.rating).toBe("good");

        disconnect();
        for (const obs of registered) {
          expect(obs.disconnect).toHaveBeenCalled();
        }
      } finally {
        Object.defineProperty(globalThis, "PerformanceObserver", {
          configurable: true,
          writable: true,
          value: originalObserver,
        });
      }
    });

    it("scales CLS x1000, supports Next.js useReportWebVitals shape, and never throws", () => {
      const sink = { track: vi.fn() };
      const reporter = createWebVitalsAnalyticsReporter(sink, {
        eventName: "rum_web_vital",
        extraMetadata: { route: "/checkout" },
      });

      reporter({ name: "CLS", value: 0.084, id: "cls-1" });
      reporter({ name: "LCP", value: 2345.6, id: "lcp-1", rating: "good" });

      expect(sink.track).toHaveBeenNthCalledWith(1, "rum_web_vital", {
        route: "/checkout",
        name: "CLS",
        value: 84,
        rawValue: 0.084,
        rating: "good",
        id: "cls-1",
      });
      expect(sink.track).toHaveBeenNthCalledWith(2, "rum_web_vital", {
        route: "/checkout",
        name: "LCP",
        value: 2346,
        rawValue: 2345.6,
        rating: "good",
        id: "lcp-1",
      });

      const onError = vi.fn();
      const safeReporter = createWebVitalsAnalyticsReporter(
        {
          track: () => {
            throw new Error("analytics offline");
          },
        },
        { onError }
      );
      expect(() => safeReporter({ name: "TTFB", value: 512 })).not.toThrow();
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  describe("createErrorBoundaryReporter", () => {
    it("scrubs secrets/PII, extracts top component frame, and supports both track and captureError sinks", () => {
      const trackSink = { track: vi.fn() };
      const reportTrack = createErrorBoundaryReporter(trackSink, {
        area: "vendor_checkout",
        metadata: { token: "tok_secret_value", email: "user@example.com", flow: "upi" },
      });

      const err = new TypeError(
        "Failed request for alice@example.com with Bearer eyJhbGciOiJIUzI1NiJ9.payload123.sig456"
      );
      reportTrack(err, {
        componentStack: "\n    at VendorCheckout (settlement.tsx:42)\n    at MainLayout (layout.tsx:10)",
      });

      expect(trackSink.track).toHaveBeenCalledTimes(1);
      const [eventName, payload] = trackSink.track.mock.calls[0] as [string, Record<string, unknown>];
      expect(eventName).toBe("client_error");
      expect(payload.area).toBe("vendor_checkout");
      expect(payload.flow).toBe("upi");
      expect(payload.token).toBe("[REDACTED]");
      expect(payload.email).toBe("[REDACTED_EMAIL]");
      expect(payload.component).toBe("at VendorCheckout (settlement.tsx:42)");
      expect(String(payload.message)).not.toContain("alice@example.com");
      expect(String(payload.message)).not.toContain("eyJhbGciOiJIUzI1NiJ9");

      const captureSink = { captureError: vi.fn() };
      const reportWatchdog = createErrorBoundaryReporter(captureSink, {
        area: "billing",
      });
      reportWatchdog(new Error("Authorization: Bearer secret_token_12345"), {
        componentStack: "  in BillingPanel",
      });

      expect(captureSink.captureError).toHaveBeenCalledTimes(1);
      const [capturedErr, capturedMeta] = captureSink.captureError.mock.calls[0] as [
        Error,
        Record<string, unknown>,
      ];
      expect(capturedErr.message).not.toContain("secret_token_12345");
      expect(capturedMeta.component).toBe("in BillingPanel");

      // Never throws even when sink fails
      const throwingReport = createErrorBoundaryReporter({
        track: () => {
          throw new Error("boom");
        },
      });
      expect(() => throwingReport(new Error("render crash"))).not.toThrow();
    });
  });

  describe("W3C traceparent helpers (createTraceparent, parseTraceparent, createObservabilityHeaders)", () => {
    it("generates and strictly parses W3C Trace Context v00 headers", () => {
      const generated = createTraceparent();
      const parsed = parseTraceparent(generated);
      expect(parsed).not.toBeNull();
      expect(parsed?.version).toBe("00");
      expect(parsed?.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(parsed?.parentId).toMatch(/^[0-9a-f]{16}$/);
      expect(parsed?.traceFlags).toBe("01");
      expect(parsed?.sampled).toBe(true);

      const unsampled = createTraceparent({ sampled: false });
      expect(parseTraceparent(unsampled)?.sampled).toBe(false);
      expect(parseTraceparent(unsampled)?.traceFlags).toBe("00");

      const custom = createTraceparent({
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        parentId: "00f067aa0ba902b7",
        sampled: true,
      });
      expect(custom).toBe("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
    });

    it("rejects malformed, all-zero, and version ff traceparent strings", () => {
      expect(parseTraceparent(null)).toBeNull();
      expect(parseTraceparent(undefined)).toBeNull();
      expect(parseTraceparent("")).toBeNull();
      // Version ff
      expect(
        parseTraceparent("ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
      ).toBeNull();
      // All-zero traceId
      expect(
        parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01")
      ).toBeNull();
      // All-zero parentId
      expect(
        parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01")
      ).toBeNull();
      // Uppercase / invalid hex / wrong length
      expect(
        parseTraceparent("00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01")
      ).toBeNull();
      expect(parseTraceparent("00-1234-5678-01")).toBeNull();
      expect(
        parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra")
      ).toBeNull();

      expect(() =>
        createTraceparent({ traceId: "00000000000000000000000000000000" })
      ).toThrow(TypeError);
      expect(() =>
        createTraceparent({ parentId: "0000000000000000" })
      ).toThrow(TypeError);
    });

    it("builds valid observability headers and strips CRLF from requestId", () => {
      const headers = createObservabilityHeaders({
        traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
        requestId: "req_123\r\nInjected: bad",
      });

      expect(headers.traceparent).toBe(
        "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
      );
      expect(headers["x-request-id"]).toBe("req_123Injected: bad");

      const fresh = createObservabilityHeaders({ traceparent: "invalid-header", sampled: false });
      expect(parseTraceparent(fresh.traceparent)?.sampled).toBe(false);
      expect(fresh["x-request-id"]).toMatch(/^[0-9a-f]{32}$/);
    });
  });
});
