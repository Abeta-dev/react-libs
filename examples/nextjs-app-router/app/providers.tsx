"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ConsoleAdapter,
  createWebVitalsAnalyticsReporter,
  observeWebVitals,
  type AnalyticsConfig,
} from "@abeta.dev/analytics";
import { AnalyticsProvider, useAnalytics } from "@abeta.dev/analytics/react";
import { Button } from "@abeta.dev/ui/button";

const ANALYTICS_CONFIG: AnalyticsConfig = {
  appId: "abeta-nextjs-starter",
  consentRequired: true,
  respectDoNotTrack: true,
  autoTrackDom: false,
  autoTrackPages: false,
  adapters: [new ConsoleAdapter()],
};

function FieldObservabilityBridge({ children }: Readonly<{ children: ReactNode }>) {
  const { track, hasConsent, setConsent } = useAnalytics();
  const [consentGranted, setConsentGranted] = useState(false);

  useEffect(() => {
    setConsentGranted(hasConsent());
  }, [hasConsent]);

  useEffect(() => {
    const reportVital = createWebVitalsAnalyticsReporter(
      { track },
      { extraMetadata: { app: "abeta-nextjs-starter" } }
    );
    return observeWebVitals(reportVital);
  }, [track]);

  function handleToggleConsent() {
    const next = !consentGranted;
    setConsent(next);
    setConsentGranted(next);
  }

  return (
    <>
      <aside
        aria-label="Telemetry consent preferences"
        className="border-b border-border bg-card text-card-foreground"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-xs">
          <p role="status" aria-live="polite" className="text-muted-foreground">
            Field telemetry (typed events, Core Web Vitals, scrubbed errors):{" "}
            <strong className="text-foreground">
              {consentGranted ? "Opted in" : "Blocked until opt-in"}
            </strong>
          </p>
          <Button
            type="button"
            size="sm"
            variant={consentGranted ? "outline" : "default"}
            debounceSec={false}
            aria-pressed={consentGranted}
            onClick={handleToggleConsent}
          >
            {consentGranted ? "Revoke Telemetry Consent" : "Enable Field Telemetry"}
          </Button>
        </div>
      </aside>
      {children}
    </>
  );
}

export function AppProviders({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <AnalyticsProvider config={ANALYTICS_CONFIG}>
      <FieldObservabilityBridge>{children}</FieldObservabilityBridge>
    </AnalyticsProvider>
  );
}
