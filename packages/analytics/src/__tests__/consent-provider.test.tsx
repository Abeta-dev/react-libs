import * as React from "react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, renderHook } from "@testing-library/react";
import { AnalyticsProvider, useAnalytics } from "../react";
import { getAnalyticsEngine } from "../engine";
import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

describe("AnalyticsProvider consent & stable useAnalytics fallback", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
    vi.restoreAllMocks();
  });

  it("exposes hasConsent/setConsent through AnalyticsProvider and gates track calls until opted in", async () => {
    const events: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "consent_provider_mock",
      track: vi.fn((e) => events.push(e)),
      trackBatch: vi.fn((batch) => events.push(...batch)),
    };

    function ConsentProbe() {
      const { hasConsent, setConsent, track, engine } = useAnalytics();
      const [status, setStatus] = React.useState("denied");
      const [lastResult, setLastResult] = React.useState("none");

      return (
        <div>
          <span data-testid="consent-status">{status}</span>
          <span data-testid="last-track">{lastResult}</span>
          <button
            type="button"
            onClick={() => {
              const ev = track("checkout_cta_clicked", { channel: "upi" });
              setLastResult(ev ? ev.eventName : "suppressed");
            }}
          >
            Fire Event
          </button>
          <button
            type="button"
            onClick={() => {
              setConsent(true);
              setStatus(hasConsent() ? "granted" : "denied");
            }}
          >
            Grant Consent
          </button>
          <button
            type="button"
            onClick={() => {
              void engine?.flush();
            }}
          >
            Flush
          </button>
        </div>
      );
    }

    render(
      <AnalyticsProvider
        config={{
          appId: "consent-app",
          adapters: [adapter],
          batchSize: 1,
          consentRequired: true,
          autoTrackDom: false,
          autoTrackPages: false,
        }}
      >
        <ConsentProbe />
      </AnalyticsProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Fire Event" }));
    expect(screen.getByTestId("last-track")).toHaveTextContent("suppressed");
    expect(events).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Grant Consent" }));
    expect(screen.getByTestId("consent-status")).toHaveTextContent("granted");

    fireEvent.click(screen.getByRole("button", { name: "Fire Event" }));
    expect(screen.getByTestId("last-track")).toHaveTextContent("checkout_cta_clicked");
    expect(events.some((e) => e.eventName === "checkout_cta_clicked")).toBe(true);
  });

  it("returns a referentially stable frozen noop context outside AnalyticsProvider when no engine exists", () => {
    getAnalyticsEngine()?.destroy();

    const { result, rerender } = renderHook(() => useAnalytics());
    const first = result.current;
    rerender();
    const second = result.current;

    expect(first).toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
    expect(first.engine).toBeNull();
    expect(first.hasConsent()).toBe(false);
    expect(first.track("noop_event")).toBeUndefined();
    expect(first.trackPageView({ path: "/noop" })).toBeUndefined();
  });

  it("returns stable noop context during SSR renderToString outside AnalyticsProvider", () => {
    let capturedConsent: boolean | undefined;
    let capturedFrozen: boolean | undefined;

    function StandaloneSsrComponent() {
      const ctx = useAnalytics();
      capturedConsent = ctx.hasConsent();
      capturedFrozen = Object.isFrozen(ctx);
      return <div>Standalone SSR</div>;
    }

    const html = renderToString(<StandaloneSsrComponent />);
    expect(html).toContain("Standalone SSR");
    expect(capturedConsent).toBe(false);
    expect(capturedFrozen).toBe(true);
  });
});
