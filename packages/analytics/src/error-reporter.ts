import { createWatchdogScrubber, extractErrorDetails } from "./error-watchdog-scrub";

export type ErrorReporterSink =
  | { track: (name: string, metadata?: Record<string, unknown>) => unknown }
  | { captureError: (error: unknown, metadata?: Record<string, unknown>) => void };

export interface ErrorBoundaryInfoLike {
  componentStack?: string | null | undefined;
}

export interface ErrorBoundaryReporterOptions {
  /** Event name emitted when using a `track`-based sink (default: `"client_error"`). */
  eventName?: string | undefined;
  /** Scrub credentials, tokens, emails, and PII before reporting (default: `true`). */
  scrubSecrets?: boolean | undefined;
  /** Logical UI surface or route segment name attached to reported metadata. */
  area?: string | undefined;
  /** Additional static metadata merged into reported error payloads (scrubbed before dispatch). */
  metadata?: Record<string, unknown> | undefined;
  /** Optional custom text sanitizer applied prior to built-in secret redaction. */
  sanitizeText?: ((text: string) => string) | undefined;
  /** Optional callback invoked if the underlying sink throws. */
  onError?: ((error: unknown) => void) | undefined;
}

function extractTopComponentFrame(componentStack: string | null | undefined): string | undefined {
  if (!componentStack) return undefined;
  for (const rawLine of componentStack.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return undefined;
}

export function createErrorBoundaryReporter(
  sink: ErrorReporterSink,
  options?: ErrorBoundaryReporterOptions
): (error: Error, errorInfo?: ErrorBoundaryInfoLike) => void {
  const eventName = options?.eventName ?? "client_error";
  const reportInternalError = (err: unknown): void => {
    if (!options?.onError) return;
    try {
      options.onError(err);
    } catch {
      // Never allow internal reporter error callbacks to crash an error boundary.
    }
  };

  const scrubber = createWatchdogScrubber({
    scrubSecrets: options?.scrubSecrets !== false,
    sanitizeText: options?.sanitizeText,
    reportInternalError,
  });

  return (error: Error, errorInfo?: ErrorBoundaryInfoLike): void => {
    try {
      const details = extractErrorDetails(error);
      const cleanMessage = scrubber.scrub(details.message) ?? "Unknown error";
      const cleanStack = scrubber.scrub(details.stack);
      const rawTopFrame = extractTopComponentFrame(errorInfo?.componentStack);
      const cleanComponent = scrubber.scrub(rawTopFrame);
      const cleanMetadata = scrubber.scrubMetadata(options?.metadata, []);
      const errorName =
        error instanceof Error && error.name ? error.name : "Error";

      const payload: Record<string, unknown> = {
        ...(cleanMetadata ?? {}),
        ...(options?.area !== undefined ? { area: options.area } : {}),
        errorName,
        message: cleanMessage,
        ...(cleanComponent !== undefined ? { component: cleanComponent } : {}),
        ...(cleanStack !== undefined ? { stack: cleanStack } : {}),
      };

      if ("captureError" in sink && typeof sink.captureError === "function") {
        const sanitizedError = new Error(cleanMessage);
        sanitizedError.name = errorName;
        if (cleanStack !== undefined) {
          sanitizedError.stack = cleanStack;
        }
        sink.captureError(sanitizedError, payload);
        return;
      }

      if ("track" in sink && typeof sink.track === "function") {
        const res = sink.track(eventName, payload);
        if (res instanceof Promise) {
          res.catch(reportInternalError);
        }
      }
    } catch (err) {
      reportInternalError(err);
    }
  };
}
