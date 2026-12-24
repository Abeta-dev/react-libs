import { createWatchdogScrubber, extractErrorDetails } from "./error-watchdog-scrub";
import { catchIfThenable } from "./thenable";

export type ErrorReporterSink =
  | { track: (name: string, metadata?: Record<string, unknown>) => unknown }
  | { captureError: (error: unknown, metadata?: Record<string, unknown>) => unknown };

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
  /** Optional callback invoked if the underlying sink throws or rejects. */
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

/**
 * Creates a non-throwing error reporter for React Error Boundaries and Next.js `app/error.tsx`.
 *
 * When a sink exposes both `captureError` and `track`, `captureError` takes precedence.
 */
export function createErrorBoundaryReporter(
  sink: ErrorReporterSink,
  options?: ErrorBoundaryReporterOptions
): (error: unknown, errorInfo?: ErrorBoundaryInfoLike) => void {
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

  return (error: unknown, errorInfo?: ErrorBoundaryInfoLike): void => {
    try {
      const details = extractErrorDetails(error);
      const cleanMessage = scrubber.scrub(details.message) ?? "Unknown error";
      const cleanStack = scrubber.scrub(details.stack);
      const rawTopFrame = extractTopComponentFrame(errorInfo?.componentStack);
      const cleanComponent = scrubber.scrub(rawTopFrame);
      const cleanMetadata = scrubber.scrubMetadata(options?.metadata, []);
      const rawErrorName =
        error instanceof Error && error.name ? error.name : "Error";
      const cleanErrorName = scrubber.scrub(rawErrorName) ?? "Error";
      const cleanArea =
        options?.area !== undefined ? scrubber.scrub(options.area) : undefined;

      const baseMeta: Record<string, unknown> = {
        ...(cleanMetadata ?? {}),
        ...(cleanArea !== undefined ? { area: cleanArea } : {}),
        errorName: cleanErrorName,
        ...(cleanComponent !== undefined ? { component: cleanComponent } : {}),
      };

      if ("captureError" in sink && typeof sink.captureError === "function") {
        const sanitizedError = new Error(cleanMessage);
        sanitizedError.name = cleanErrorName;
        if (cleanStack !== undefined) {
          sanitizedError.stack = cleanStack;
        }
        catchIfThenable(sink.captureError(sanitizedError, baseMeta), reportInternalError);
        return;
      }

      if ("track" in sink && typeof sink.track === "function") {
        const trackPayload: Record<string, unknown> = {
          ...baseMeta,
          message: cleanMessage,
          ...(cleanStack !== undefined ? { stack: cleanStack } : {}),
        };
        catchIfThenable(sink.track(eventName, trackPayload), reportInternalError);
      }
    } catch (err) {
      reportInternalError(err);
    }
  };
}
