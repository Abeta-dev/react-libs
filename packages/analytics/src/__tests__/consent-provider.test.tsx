import * as React from "react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, renderHook, act } from "@testing-library/react";
import { AnalyticsProvider, useAnalytics, type AnalyticsEngineLike } from "../react";
import { AnalyticsEngine, getAnalyticsEngine } from "../engine";
import type { AnalyticsAdapter, AnalyticsEvent } from "../types";

describe("AnalyticsProvider consent reactivity & stable useAnalytics fallback", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
    vi.restoreAllMocks();
  });

  it("re-renders sibling useAnalytics consumers automatically when consent toggles via UI or engine.setConsent", async () => {
    const events: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "consent_provider_mock",
      track: vi.fn((e) => events.push(e)),
      trackBatch: vi.fn((batch) => events.push(...batch)),
    };

    function ConsentControls() {
      const { setConsent, track } = useAnalytics();
      return (
        <div>
          <button type="button" onClick={() => track("checkout_cta_clicked", { channel: "upi" })}>
            Fire Event
          </button>
          <button type="button" onClick={() => setConsent(true)}>
            Grant Consent
          </button>
          <button type="button" onClick={() => setConsent(false)}>
            Revoke Consent
          </button>
        </div>
      );
    }

    function SiblingConsentStatus() {
      // No local useState mirror — driven strictly by reactive context consentGranted
      const { consentGranted } = useAnalytics();
      return (
        <span data-testid="sibling-consent">
          {consentGranted ? "granted" : "denied"}
        </span>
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
        <ConsentControls />
        <SiblingConsentStatus />
      </AnalyticsProvider>
    );

    expect(screen.getByTestId("sibling-consent")).toHaveTextContent("denied");

    fireEvent.click(screen.getByRole("button", { name: "Fire Event" }));
    expect(events).toHaveLength(0);

    // Grant via sibling button -> SiblingConsentStatus re-renders automatically
    fireEvent.click(screen.getByRole("button", { name: "Grant Consent" }));
    expect(screen.getByTestId("sibling-consent")).toHaveTextContent("granted");

    fireEvent.click(screen.getByRole("button", { name: "Fire Event" }));
    expect(events.some((e) => e.eventName === "checkout_cta_clicked")).toBe(true);

    // Direct external engine.setConsent(false) -> SiblingConsentStatus re-renders automatically
    act(() => {
      getAnalyticsEngine()?.setConsent(false);
    });
    expect(screen.getByTestId("sibling-consent")).toHaveTextContent("denied");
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
    expect(first.consentGranted).toBe(false);
    expect(first.hasConsent()).toBe(false);
    expect(first.track("noop_event")).toBeUndefined();
    expect(first.trackPageView({ path: "/noop" })).toBeUndefined();
  });

  it("returns stable noop context during SSR renderToString outside AnalyticsProvider", () => {
    let capturedConsent: boolean | undefined;
    let capturedFrozen: boolean | undefined;

    function StandaloneSsrComponent() {
      const ctx = useAnalytics();
      capturedConsent = ctx.consentGranted;
      capturedFrozen = Object.isFrozen(ctx);
      return <div>Standalone SSR</div>;
    }

    const html = renderToString(<StandaloneSsrComponent />);
    expect(html).toContain("Standalone SSR");
    expect(capturedConsent).toBe(false);
    expect(capturedFrozen).toBe(true);
  });

  it("accepts both AnalyticsEngine instances and structural AnalyticsEngineLike implementations without casts", () => {
    const events: AnalyticsEvent[] = [];
    const realEngine = new AnalyticsEngine({
      consentRequired: false,
      appId: "structural-check",
      adapters: [
        {
          name: "capture",
          track: (e) => events.push(e),
          trackBatch: (b) => events.push(...b),
        },
      ],
      batchSize: 1,
      autoTrackDom: false,
      autoTrackPages: false,
    });

    const structuralRef: AnalyticsEngineLike = realEngine;

    function Consumer() {
      const { engine, track } = useAnalytics();
      return (
        <button type="button" onClick={() => track("from_external_engine", { hasEngine: Boolean(engine) })}>
          Track External
        </button>
      );
    }

    render(
      <AnalyticsProvider engine={structuralRef}>
        <Consumer />
      </AnalyticsProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Track External" }));
    expect(events.some((e) => e.eventName === "from_external_engine")).toBe(true);
    realEngine.destroy();
  });
});

describe("AnalyticsProvider config changes", () => {
  afterEach(() => {
    getAnalyticsEngine()?.destroy();
  });

  it("requires consent by default when consentRequired is omitted from the provider config", async () => {
    const events: AnalyticsEvent[] = [];
    const adapter: AnalyticsAdapter = {
      name: "provider_default_consent",
      onInit: vi.fn(),
      setConsent: vi.fn(),
      track: vi.fn((e) => events.push(e)),
      trackBatch: vi.fn((batch) => events.push(...batch)),
    };

    function Controls() {
      const { consentGranted, setConsent, track, identify } = useAnalytics();
      return (
        <div>
          <span data-testid="default-consent">{consentGranted ? "granted" : "denied"}</span>
          <button
            type="button"
            onClick={() => {
              identify("user_default");
              track("default_cta_clicked");
            }}
          >
            Fire
          </button>
          <button type="button" onClick={() => setConsent(true)}>
            Allow
          </button>
        </div>
      );
    }

    render(
      <AnalyticsProvider config={{ appId: "default-consent-app", adapters: [adapter], batchSize: 1, autoTrackDom: false }}>
        <Controls />
      </AnalyticsProvider>
    );

    expect(screen.getByTestId("default-consent")).toHaveTextContent("denied");
    fireEvent.click(screen.getByRole("button", { name: "Fire" }));
    expect(events).toHaveLength(0);
    expect(adapter.onInit).not.toHaveBeenCalled();
    expect(adapter.setConsent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(screen.getByTestId("default-consent")).toHaveTextContent("granted");
    expect(adapter.onInit).toHaveBeenCalledTimes(1);
    expect(adapter.setConsent).toHaveBeenCalledWith(true);
    expect(events.map((e) => e.eventName)).toContain("page_view");

    fireEvent.click(screen.getByRole("button", { name: "Fire" }));
    await act(async () => {
      await getAnalyticsEngine()?.flush();
    });
    expect(events.map((e) => e.eventName)).toContain("default_cta_clicked");
  });

  it("re-creates the engine when consentStorageKey changes", () => {
    function Probe() {
      const analytics = useAnalytics();
      return <span>{String(analytics.consentGranted)}</span>;
    }
    const base = { autoTrackDom: false, autoTrackPages: false };
    const { rerender } = render(
      <AnalyticsProvider config={{ ...base, consentStorageKey: "tenant_a_consent" }}>
        <Probe />
      </AnalyticsProvider>
    );
    const first = getAnalyticsEngine();
    rerender(
      <AnalyticsProvider config={{ ...base, consentStorageKey: "tenant_b_consent" }}>
        <Probe />
      </AnalyticsProvider>
    );
    const second = getAnalyticsEngine();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
  });
});
