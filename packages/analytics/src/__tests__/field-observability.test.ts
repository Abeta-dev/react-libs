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
  AnalyticsEngine,
  GoogleAnalyticsAdapter,
  FirebaseAnalyticsAdapter,
  type AnalyticsAdapter,
  type AnalyticsEvent,
  type TaxonomyEventName,
  type WebVitalMetric,
} from "../index";

function restoreProperty(target: object, key: string, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor);
  } else {
    Reflect.deleteProperty(target, key);
  }
}

describe("Field Observability Primitives (@abeta.dev/analytics)", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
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

      const reloaded = createConsentController({ storageKey });
      expect(reloaded.hasConsent()).toBe(true);
      expect(reloaded.getState()).toBe("granted");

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

    it("honors navigator.doNotTrack and navigator.globalPrivacyControl when respectDoNotTrack is enabled", () => {
      const originalDnt = Object.getOwnPropertyDescriptor(navigator, "doNotTrack");
      const originalGpc = Object.getOwnPropertyDescriptor(navigator, "globalPrivacyControl");
      Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "1" });
      try {
        const dntController = createConsentController({
          initialConsent: true,
          respectDoNotTrack: true,
        });
        expect(dntController.hasConsent()).toBe(false);
        expect(dntController.getState()).toBe("denied");

        dntController.setConsent(true);
        expect(dntController.hasConsent()).toBe(true);

        Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
        Object.defineProperty(navigator, "globalPrivacyControl", {
          configurable: true,
          value: true,
        });
        const gpcController = createConsentController({
          initialConsent: true,
          respectDoNotTrack: true,
        });
        expect(gpcController.hasConsent()).toBe(false);
        expect(gpcController.getState()).toBe("denied");
      } finally {
        restoreProperty(navigator, "doNotTrack", originalDnt);
        restoreProperty(navigator, "globalPrivacyControl", originalGpc);
      }
    });

    it("performs ZERO storage writes, DOM mutations, adapter.onInit, or queue flushes before consent is granted", async () => {
      vi.useFakeTimers();
      const events: AnalyticsEvent[] = [];
      const mockAdapter: AnalyticsAdapter = {
        name: "strict_preconsent",
        onInit: vi.fn(),
        track: vi.fn((e) => events.push(e)),
        trackBatch: vi.fn((batch) => events.push(...batch)),
        identify: vi.fn(),
        reset: vi.fn(),
      };

      // Seed pre-existing offline queue before engine boots
      window.localStorage.setItem(
        "preconsent_offline_queue",
        JSON.stringify([{ eventId: "old-1", eventName: "stale_event" }])
      );

      const localSetSpy = vi.spyOn(window.localStorage, "setItem");
      const sessionSetSpy = vi.spyOn(window.sessionStorage, "setItem");

      const button = document.createElement("button");
      button.textContent = "Purchase";
      document.body.appendChild(button);

      const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");

      try {
        const engine = new AnalyticsEngine({
          storagePrefix: "preconsent",
          adapters: [mockAdapter],
          consentRequired: true,
          flushIntervalMs: 1000,
          batchSize: 10,
          autoTrackDom: true,
          autoTrackPages: true,
        });

        // Click DOM element while unconsented -> DomTracker must NOT be active or mutate attributes
        button.click();
        expect(button.hasAttribute("data-component-id")).toBe(false);
        expect(mockAdapter.onInit).not.toHaveBeenCalled();

        // Trigger timer, online, visibilitychange, pagehide, explicit flush, and logout
        await vi.advanceTimersByTimeAsync(2500);
        window.dispatchEvent(new Event("online"));
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pagehide"));
        await engine.flush();
        engine.logout();

        expect(localSetSpy).not.toHaveBeenCalled();
        expect(sessionSetSpy).not.toHaveBeenCalled();
        expect(events).toHaveLength(0);
        expect(mockAdapter.reset).not.toHaveBeenCalled();
        expect(mockAdapter.identify).not.toHaveBeenCalled();

        // Grant consent -> onInit fires ONCE, DomTracker starts, and storage initializes lazily
        engine.setConsent(true);
        expect(mockAdapter.onInit).toHaveBeenCalledTimes(1);

        button.click();
        expect(button.hasAttribute("data-component-id")).toBe(true);
        await engine.flush();
        expect(events.some((e) => e.eventName === "component_click")).toBe(true);

        // Revoking and re-granting must NOT fire adapter.onInit a second time
        engine.setConsent(false);
        engine.setConsent(true);
        expect(mockAdapter.onInit).toHaveBeenCalledTimes(1);

        engine.destroy();
      } finally {
        restoreProperty(document, "visibilityState", visDesc);
        button.remove();
      }
    });

    it("clears buffered memory and offline storage queues immediately when consent is revoked (batchSize=10)", async () => {
      vi.useFakeTimers();
      const events: AnalyticsEvent[] = [];
      const mockAdapter: AnalyticsAdapter = {
        name: "revoke_mock",
        onInit: vi.fn(),
        track: vi.fn((e) => events.push(e)),
        trackBatch: vi.fn((batch) => events.push(...batch)),
      };

      const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");

      try {
        const engine = initAnalytics({
          storagePrefix: "revoke_case",
          adapters: [mockAdapter],
          consentRequired: true,
          batchSize: 10,
          flushIntervalMs: 1000,
          autoTrackDom: false,
          autoTrackPages: false,
        });

        engine.setConsent(true);
        engine.track("buffered_1");
        engine.track("buffered_2");
        engine.track("buffered_3");
        expect(engine.getQueue().getPendingCount()).toBe(3);

        const localSetSpy = vi.spyOn(window.localStorage, "setItem");

        // Revoke consent before batchSize or flushInterval fires
        engine.setConsent(false);
        expect(engine.getQueue().getPendingCount()).toBe(0);

        // Trigger timer, visibilitychange, pagehide, and explicit flush
        await vi.advanceTimersByTimeAsync(3000);
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pagehide"));
        await engine.flush();

        expect(events).toHaveLength(0);
        expect(localSetSpy).not.toHaveBeenCalledWith(
          "revoke_case_offline_queue",
          expect.anything()
        );

        // Re-granting consent sends only new events (the 3 revoked events remain purged)
        engine.setConsent(true);
        engine.track("post_reconsent");
        await engine.flush();
        expect(events.map((e) => e.eventName)).toEqual(["post_reconsent"]);
      } finally {
        restoreProperty(document, "visibilityState", visDesc);
      }
    });

    it("propagates AnalyticsEngine.setConsent(granted) to adapter.setConsent (GA4, Firebase, and isolated throwing/async adapters)", async () => {
      const gtagSpy = vi.fn();
      (window as unknown as { gtag?: unknown }).gtag = gtagSpy;
      const setAnalyticsCollectionEnabled = vi.fn();
      const onError = vi.fn();

      const gaAdapter = new GoogleAnalyticsAdapter({ measurementId: "G-SYNC123" });
      const fbAdapter = new FirebaseAnalyticsAdapter({
        analytics: { id: "fb-1" },
        analyticsSdk: {
          logEvent: vi.fn(),
          setAnalyticsCollectionEnabled,
        },
      });
      const throwingAdapter: AnalyticsAdapter = {
        name: "throwing_consent",
        track: vi.fn(),
        setConsent: vi.fn(() => {
          throw new Error("sync consent boom");
        }),
      };
      const asyncRejectAdapter: AnalyticsAdapter = {
        name: "async_consent",
        track: vi.fn(),
        setConsent: vi.fn().mockRejectedValue(new Error("async consent boom")),
      };

      try {
        const engine = initAnalytics({
          adapters: [gaAdapter, fbAdapter, throwingAdapter, asyncRejectAdapter],
          consentRequired: true,
          autoTrackDom: false,
          autoTrackPages: false,
          onError,
        });

        // Pre-consent: zero adapter consent calls before explicit setConsent
        expect(gtagSpy).not.toHaveBeenCalled();
        expect(setAnalyticsCollectionEnabled).not.toHaveBeenCalled();

        engine.setConsent(true);
        expect(gtagSpy).toHaveBeenCalledWith("consent", "update", {
          analytics_storage: "granted",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
        });
        expect(setAnalyticsCollectionEnabled).toHaveBeenCalledWith({ id: "fb-1" }, true);
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "sync consent boom" }));

        await vi.waitFor(() => {
          expect(onError).toHaveBeenCalledWith(
            expect.objectContaining({ message: "async consent boom" })
          );
        });

        engine.setConsent(false);
        expect(gtagSpy).toHaveBeenLastCalledWith("consent", "update", {
          analytics_storage: "denied",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
        });
        expect(setAnalyticsCollectionEnabled).toHaveBeenLastCalledWith({ id: "fb-1" }, false);

        // Dynamically added adapter after explicit consent syncs immediately (async firebase/analytics import pattern)
        const lateSetCollection = vi.fn();
        const lateFbAdapter = new FirebaseAnalyticsAdapter({
          analytics: { id: "fb-late" },
          analyticsSdk: { logEvent: vi.fn(), setAnalyticsCollectionEnabled: lateSetCollection },
        });
        engine.addAdapter(lateFbAdapter);
        expect(lateSetCollection).toHaveBeenCalledWith({ id: "fb-late" }, false);

        engine.setConsent(true);
        const grantedLateSetCollection = vi.fn();
        engine.addAdapter(
          new FirebaseAnalyticsAdapter({
            analytics: { id: "fb-late-granted" },
            analyticsSdk: {
              logEvent: vi.fn(),
              setAnalyticsCollectionEnabled: grantedLateSetCollection,
            },
          })
        );
        expect(grantedLateSetCollection).toHaveBeenCalledWith({ id: "fb-late-granted" }, true);

        // Destroyed engine must not initialize or notify adapters on subsequent setConsent calls
        engine.destroy();
        grantedLateSetCollection.mockClear();
        engine.setConsent(false);
        expect(grantedLateSetCollection).not.toHaveBeenCalled();
      } finally {
        delete (window as unknown as { gtag?: unknown }).gtag;
      }
    });
  });

  describe("defineAnalyticsTaxonomy & createTypedTracker", () => {
    it("freezes valid taxonomies and rejects malformed names, arrays, prototype keys, and duplicate values", () => {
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
      expect(() => defineAnalyticsTaxonomy({ TOO_LONG: "a".repeat(41) })).toThrow(TypeError);
      expect(() =>
        defineAnalyticsTaxonomy(["checkout_started"] as unknown as Record<string, string>)
      ).toThrow(TypeError);
      expect(() =>
        defineAnalyticsTaxonomy(null as unknown as Record<string, string>)
      ).toThrow(TypeError);
      expect(() =>
        defineAnalyticsTaxonomy({ FIRST: "dup_event", SECOND: "dup_event" })
      ).toThrow(TypeError);

      const polluted = JSON.parse('{"__proto__":"valid_event"}') as Record<string, string>;
      expect(() => defineAnalyticsTaxonomy(polluted)).toThrow(TypeError);
      expect(() =>
        defineAnalyticsTaxonomy({ constructor: "valid_event" } as Record<string, string>)
      ).toThrow(TypeError);
    });

    it("supports optional union payloads and isolates sync throws plus cross-realm thenable rejections", async () => {
      const sink = { track: vi.fn() };
      const tracker = createTypedTracker<{
        checkout_started: { amountInr: number };
        banner_dismissed: undefined;
        optional_meta: { tag: string } | undefined;
      }>(sink);

      tracker.track("checkout_started", { amountInr: 125000 });
      tracker.track("banner_dismissed");
      tracker.track("optional_meta");
      tracker.track("optional_meta", { tag: "promo" });

      expect(sink.track).toHaveBeenNthCalledWith(1, "checkout_started", { amountInr: 125000 });
      expect(sink.track).toHaveBeenNthCalledWith(2, "banner_dismissed", undefined);
      expect(sink.track).toHaveBeenNthCalledWith(3, "optional_meta", undefined);
      expect(sink.track).toHaveBeenNthCalledWith(4, "optional_meta", { tag: "promo" });

      const onError = vi.fn();
      const thenableTracker = createTypedTracker<{ async_fail: { ok: boolean } }>(
        {
          track: () => ({
            then: (_resolve: unknown, reject: (err: unknown) => void) => {
              reject(new Error("cross-realm thenable fail"));
            },
          }),
        },
        { onError }
      );
      thenableTracker.track("async_fail", { ok: false });
      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(
          expect.objectContaining({ message: "cross-realm thenable fail" })
        );
      });
    });
  });

  describe("Web Vitals (rateWebVital, observeWebVitals, createWebVitalsAnalyticsReporter)", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    function installMockPerformanceObserver() {
      const originalObserver = globalThis.PerformanceObserver;
      const registered: Array<{
        type: string;
        callback: PerformanceObserverCallback;
        disconnect: ReturnType<typeof vi.fn>;
        pendingRecords: PerformanceEntry[];
        instance: PerformanceObserver;
      }> = [];

      class MockPerformanceObserver {
        callback: PerformanceObserverCallback;
        disconnect = vi.fn();
        pendingRecords: PerformanceEntry[] = [];
        constructor(cb: PerformanceObserverCallback) {
          this.callback = cb;
        }
        observe(options: PerformanceObserverInit) {
          const rec = {
            type: options.type ?? "",
            callback: this.callback,
            disconnect: this.disconnect,
            pendingRecords: this.pendingRecords,
            instance: this as unknown as PerformanceObserver,
          };
          registered.push(rec);
        }
        takeRecords() {
          const copy = [...this.pendingRecords];
          this.pendingRecords.length = 0;
          return copy;
        }
      }

      Object.defineProperty(globalThis, "PerformanceObserver", {
        configurable: true,
        writable: true,
        value: MockPerformanceObserver,
      });

      const trigger = (type: string, entries: Array<Record<string, unknown>>) => {
        const rec = registered.find((r) => r.type === type);
        expect(rec).toBeDefined();
        rec?.callback(
          { getEntries: () => entries as unknown as PerformanceEntry[] } as PerformanceObserverEntryList,
          rec.instance
        );
      };

      const restore = () => {
        Object.defineProperty(globalThis, "PerformanceObserver", {
          configurable: true,
          writable: true,
          value: originalObserver,
        });
      };

      return { registered, trigger, restore };
    }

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

    it("applies prerender activationStart, drains takeRecords(), emits CLS=0, and retains early INP stalls over >200 interactions", () => {
      const mock = installMockPerformanceObserver();
      try {
        const metrics: WebVitalMetric[] = [];
        const disconnect = observeWebVitals((m) => metrics.push(m));

        // Prerender navigation with activationStart = 1000
        mock.trigger("navigation", [
          { responseStart: 1450, activationStart: 1000, type: "navigate" },
        ]);
        mock.trigger("paint", [{ name: "first-contentful-paint", startTime: 1600 }]);

        // Queue LCP via takeRecords() (not delivered to callback yet)
        const lcpObs = mock.registered.find((r) => r.type === "largest-contentful-paint");
        lcpObs?.pendingRecords.push({ startTime: 2500 } as unknown as PerformanceEntry);

        // Fire 210 interactions where first 5 interactions stalled at 2500ms and next 205 were 30ms
        const eventEntries: Array<Record<string, unknown>> = [];
        for (let i = 1; i <= 5; i += 1) {
          eventEntries.push({ interactionId: i, duration: 2500 });
        }
        for (let i = 6; i <= 210; i += 1) {
          eventEntries.push({ interactionId: i, duration: 30 });
        }
        mock.trigger("event", eventEntries);

        // Zero layout shifts -> CLS=0 ("good") must still emit on pagehide
        window.dispatchEvent(new Event("pagehide"));

        const byName = new Map(metrics.map((m) => [m.name, m]));
        expect(byName.get("TTFB")?.value).toBe(450);
        expect(byName.get("FCP")?.value).toBe(600);
        expect(byName.get("LCP")?.value).toBe(1500);
        expect(byName.get("CLS")?.value).toBe(0);
        expect(byName.get("CLS")?.rating).toBe("good");
        // p98 across 210 interactions = index floor(210/50)=4 -> 5th largest = 2500ms (never evicted!)
        expect(byName.get("INP")?.value).toBe(2500);
        expect(byName.get("INP")?.rating).toBe("poor");

        disconnect();
      } finally {
        mock.restore();
      }
    });

    it("ignores FCP/LCP on background-opened tabs, skips responseStart <= 0, and captures <40ms first-input", () => {
      const mock = installMockPerformanceObserver();
      const visDesc = Object.getOwnPropertyDescriptor(document, "visibilityState");
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      try {
        const metrics: WebVitalMetric[] = [];
        const disconnect = observeWebVitals((m) => metrics.push(m));

        // responseStart <= 0 must NOT emit TTFB
        mock.trigger("navigation", [{ responseStart: 0, type: "navigate" }]);
        // Background-loaded FCP and LCP must be ignored because startTime >= firstHiddenTime (0)
        mock.trigger("paint", [{ name: "first-contentful-paint", startTime: 800 }]);
        mock.trigger("largest-contentful-paint", [{ startTime: 1900 }]);
        // Sub-40ms first-input captured cleanly
        mock.trigger("first-input", [{ duration: 16 }]);

        window.dispatchEvent(new Event("pagehide"));

        const byName = new Map(metrics.map((m) => [m.name, m]));
        expect(byName.has("TTFB")).toBe(false);
        expect(byName.has("FCP")).toBe(false);
        expect(byName.has("LCP")).toBe(false);
        expect(byName.get("INP")?.value).toBe(16);
        expect(byName.get("INP")?.rating).toBe("good");
        disconnect();
      } finally {
        restoreProperty(document, "visibilityState", visDesc);
        mock.restore();
      }
    });

    it("validates metric name/value, normalizes -0, scales CLS x1000, and catches thenable rejections", async () => {
      const sink = { track: vi.fn() };
      const reporter = createWebVitalsAnalyticsReporter(sink, {
        eventName: "rum_web_vital",
        extraMetadata: { route: "/checkout" },
      });

      // Rejected invalid inputs
      reporter({ name: "   ", value: 100 });
      reporter({ name: "LCP", value: -10 });
      reporter({ name: "LCP", value: Number.NaN });
      expect(sink.track).not.toHaveBeenCalled();

      // Normalizes -0 to +0
      reporter({ name: "CLS", value: -0, id: "cls-zero" });
      const firstPayload = sink.track.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(Object.is(firstPayload.value, 0)).toBe(true);
      expect(Object.is(firstPayload.rawValue, 0)).toBe(true);

      reporter({ name: "CLS", value: 0.084, id: "cls-1" });
      expect(sink.track).toHaveBeenLastCalledWith("rum_web_vital", {
        route: "/checkout",
        name: "CLS",
        value: 84,
        rawValue: 0.084,
        rating: "good",
        id: "cls-1",
      });

      const onError = vi.fn();
      const asyncReporter = createWebVitalsAnalyticsReporter(
        {
          track: () => ({
            then: (_res: unknown, rej: (e: unknown) => void) => rej(new Error("vital async fail")),
          }),
        },
        { onError }
      );
      asyncReporter({ name: "TTFB", value: 512 });
      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(
          expect.objectContaining({ message: "vital async fail" })
        );
      });
    });
  });

  describe("createErrorBoundaryReporter", () => {
    it("scrubs secrets/PII from message, errorName, area, and metadata; omits duplicate message/stack on captureError; catches thenables", async () => {
      const trackSink = { track: vi.fn() };
      const reportTrack = createErrorBoundaryReporter(trackSink, {
        area: "checkout_alice@example.com",
        metadata: { token: "tok_secret_value", email: "user@example.com", flow: "upi" },
      });

      const err = new TypeError(
        "Failed request for alice@example.com with Bearer eyJhbGciOiJIUzI1NiJ9.payload123.sig456"
      );
      err.name = "AuthError: Bearer secret_abc12345";
      reportTrack(err, {
        componentStack: "\n    at VendorCheckout (settlement.tsx:42)\n    at MainLayout (layout.tsx:10)",
      });

      expect(trackSink.track).toHaveBeenCalledTimes(1);
      const [eventName, payload] = trackSink.track.mock.calls[0] as [string, Record<string, unknown>];
      expect(eventName).toBe("client_error");
      expect(String(payload.area)).not.toContain("alice@example.com");
      expect(String(payload.errorName)).not.toContain("secret_abc12345");
      expect(payload.flow).toBe("upi");
      expect(payload.token).toBe("[REDACTED]");
      expect(payload.email).toBe("[REDACTED_EMAIL]");
      expect(payload.component).toBe("at VendorCheckout (settlement.tsx:42)");
      expect(String(payload.message)).not.toContain("alice@example.com");

      // Precedence: captureError takes precedence over track and does NOT duplicate message/stack in metadata
      const onError = vi.fn();
      const dualSink = {
        track: vi.fn(),
        captureError: vi.fn(() => ({
          then: (_res: unknown, rej: (e: unknown) => void) => rej(new Error("capture async fail")),
        })),
      };
      const reportDual = createErrorBoundaryReporter(dualSink, {
        area: "billing",
        onError,
      });
      reportDual("non-error token=raw_secret_xyz", { componentStack: "  in BillingPanel" });

      expect(dualSink.captureError).toHaveBeenCalledTimes(1);
      expect(dualSink.track).not.toHaveBeenCalled();
      const [capturedErr, capturedMeta] = dualSink.captureError.mock.calls[0] as [
        Error,
        Record<string, unknown>,
      ];
      expect(capturedErr.message).not.toContain("raw_secret_xyz");
      expect(capturedMeta.component).toBe("in BillingPanel");
      expect("message" in capturedMeta).toBe(false);
      expect("stack" in capturedMeta).toBe(false);

      await vi.waitFor(() => {
        expect(onError).toHaveBeenCalledWith(
          expect.objectContaining({ message: "capture async fail" })
        );
      });
    });
  });

  describe("W3C traceparent helpers (createTraceparent, parseTraceparent, createObservabilityHeaders)", () => {
    it("generates v00 and parses v00 + forward-compatible v01-fe traceparent headers", () => {
      const generated = createTraceparent();
      const parsed = parseTraceparent(generated);
      expect(parsed).not.toBeNull();
      expect(parsed?.version).toBe("00");
      expect(parsed?.sampled).toBe(true);

      // W3C Trace Context §3.3 forward-compatible versions 01..fe with extra non-empty fields
      const future = parseTraceparent(
        "01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra-segment"
      );
      expect(future).toEqual({
        version: "01",
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        parentId: "00f067aa0ba902b7",
        traceFlags: "01",
        sampled: true,
      });

      // Reject empty trailing segment on future versions, extra segments on v00, and version ff
      expect(
        parseTraceparent("01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-")
      ).toBeNull();
      expect(
        parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra")
      ).toBeNull();
      expect(
        parseTraceparent("ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
      ).toBeNull();
      expect(
        parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01")
      ).toBeNull();
      expect(
        parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01")
      ).toBeNull();
    });

    it("sanitizes x-request-id to printable non-whitespace US-ASCII tokens <= 128 chars with safe fallback", () => {
      const rupeeHeaders = createObservabilityHeaders({ requestId: "req_₹42" });
      expect(rupeeHeaders["x-request-id"]).toBe("req_42");

      const crlfHeaders = createObservabilityHeaders({
        traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
        requestId: "req_123\r\nInjected: bad",
      });
      expect(crlfHeaders.traceparent).toBe(
        "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
      );
      expect(crlfHeaders["x-request-id"]).toBe("req_123Injected:bad");

      const longHeaders = createObservabilityHeaders({ requestId: "a".repeat(500) });
      expect(longHeaders["x-request-id"]).toHaveLength(128);

      const fallbackHeaders = createObservabilityHeaders({
        traceparent: "invalid-header",
        sampled: false,
        requestId: "₹₹₹ \r\n\t",
      });
      expect(parseTraceparent(fallbackHeaders.traceparent)?.sampled).toBe(false);
      expect(fallbackHeaders["x-request-id"]).toMatch(/^[0-9a-f]{32}$/);
    });
  });
});
