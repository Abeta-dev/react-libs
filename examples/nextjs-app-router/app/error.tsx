"use client";

import { useEffect, useRef } from "react";
import { createErrorBoundaryReporter } from "@abeta.dev/analytics";
import { useAnalytics } from "@abeta.dev/analytics/react";
import { Button } from "@abeta.dev/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@abeta.dev/ui/card";

export interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RouteError({ error, reset }: Readonly<RouteErrorProps>) {
  const { track, consentGranted } = useAnalytics();
  const reportedErrorRef = useRef<Error | null>(null);

  useEffect(() => {
    if (!consentGranted || reportedErrorRef.current === error) return;
    reportedErrorRef.current = error;
    const reportError = createErrorBoundaryReporter(
      { track },
      {
        area: "settlement_route",
        scrubSecrets: true,
        metadata: error.digest ? { digest: error.digest } : undefined,
      }
    );
    reportError(error);
  }, [consentGranted, error, track]);

  return (
    <main
      role="alert"
      aria-live="assertive"
      className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-6 py-12"
    >
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Settlement view could not load</CardTitle>
          <CardDescription>
            An unexpected error interrupted this route segment. Error details are scrubbed before
            telemetry reporting.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error.digest ? (
            <p className="font-mono text-xs text-muted-foreground">
              Reference digest: {error.digest}
            </p>
          ) : null}
        </CardContent>
        <CardFooter>
          <Button
            type="button"
            size="sm"
            debounceSec={false}
            className="min-h-11 sm:min-h-9"
            onClick={reset}
          >
            Try again
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
