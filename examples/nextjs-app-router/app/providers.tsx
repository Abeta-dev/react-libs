"use client";

import { useEffect, type ReactNode } from "react";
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
  const { engine, track, consentGranted, setConsent } = useAnalytics();

  useEffect(() => {
    if (!consentGranted) return;
    const reportVital = createWebVitalsAnalyticsReporter(
      { track },
      { extraMetadata: { app: "abeta-nextjs-starter" } }
    );
    return observeWebVitals(reportVital);
  }, [consentGranted, track]);

  function handleToggleConsent() {
    if (!engine) return;
    setConsent(!consentGranted);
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
            disabled={!engine}
            aria-pressed={consentGranted}
            className="min-h-11 sm:min-h-9"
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
