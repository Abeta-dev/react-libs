// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  createConsentController,
  defineAnalyticsTaxonomy,
  createTypedTracker,
  observeWebVitals,
  createWebVitalsAnalyticsReporter,
  createErrorBoundaryReporter,
  createTraceparent,
  parseTraceparent,
  createObservabilityHeaders,
  AnalyticsEngine,
} from "../index";

describe("Field observability universal Node / RSC safety (no window/DOM)", () => {
  it("runs all field observability primitives cleanly in pure Node without window or DOM", () => {
    expect(typeof window).toBe("undefined");

    const consent = createConsentController({
      storageKey: "ssr_consent",
      respectDoNotTrack: true,
    });
    expect(consent.hasConsent()).toBe(false);
    consent.setConsent(true);
    expect(consent.hasConsent()).toBe(true);

    const events = defineAnalyticsTaxonomy({ SERVER_ACTION: "server_action_ran" });
    const captured: Array<{ name: string; meta?: Record<string, unknown> | undefined }> = [];
    const sink = {
      track: (name: string, meta?: Record<string, unknown>) => {
        captured.push({ name, meta });
      },
    };
    const tracker = createTypedTracker<{ server_action_ran: { ok: boolean } }>(sink);
    tracker.track(events.SERVER_ACTION, { ok: true });
    expect(captured).toHaveLength(1);

    // observeWebVitals returns a clean no-op teardown when window/PerformanceObserver are absent
    const disconnect = observeWebVitals(() => {
      throw new Error("should not fire on server");
    });
    expect(() => disconnect()).not.toThrow();

    const vitalReporter = createWebVitalsAnalyticsReporter(sink);
    vitalReporter({ name: "LCP", value: 1800 });
    expect(captured[1]?.name).toBe("web_vital");

    const errorReporter = createErrorBoundaryReporter(sink, { area: "rsc_boundary" });
    errorReporter(new Error("token=secret_12345 failed"));
    expect(String(captured[2]?.meta?.message)).not.toContain("secret_12345");

    const headers = createObservabilityHeaders({ sampled: true });
    expect(parseTraceparent(headers.traceparent)?.sampled).toBe(true);
    expect(parseTraceparent(createTraceparent({ sampled: false }))?.sampled).toBe(false);

    const engine = new AnalyticsEngine({ consentRequired: true, autoTrackDom: false, autoTrackPages: false });
    expect(engine.hasConsent()).toBe(false);
    engine.destroy();
  });
});
