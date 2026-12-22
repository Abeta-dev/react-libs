"use client";

import * as React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { buttonVariants } from "../forms/button-variants";
import { cn } from "../lib/utils";
import { ErrorState, type ErrorStateProps } from "./error-state";

export { ErrorState, type ErrorStateProps };

export interface FallbackProps {
  error: Error;
  resetErrorBoundary: () => void;
}

export type FallbackRender = (props: FallbackProps) => React.ReactNode;

export type ErrorBoundaryVariant = "page" | "panel" | "inline";

export interface ErrorBoundaryLabels {
  /** Heading shown in the built-in fallback UI. */
  title?: string | undefined;
  /** Supporting error explanation (defaults to `error.message`). */
  description?: string | undefined;
  /** Label for the retry action button (default: `"Try again"`). */
  retryLabel?: string | undefined;
}

export interface ErrorBoundaryProps {
  children?: React.ReactNode | undefined;
  fallback?: React.ReactNode | FallbackRender | undefined;
  onError?: ((error: Error, errorInfo: React.ErrorInfo) => void) | undefined;
  onReset?: (() => void) | undefined;
  resetKeys?: unknown[] | undefined;
  /** Built-in fallback layout density: `'page'` (default), `'panel'`, or `'inline'`. */
  variant?: ErrorBoundaryVariant | undefined;
  /** Customizable copy for the built-in fallback states. */
  labels?: ErrorBoundaryLabels | undefined;
  /**
   * Whether the built-in fallback may display `error.message` when `labels.description` is omitted.
   * Set to `false` in production surfaces where internal error details should never be exposed to end users.
   * (default: `true` for backward compatibility)
   */
  showErrorDetails?: boolean | undefined;
  /** Optional className applied to the built-in fallback wrapper. */
  className?: string | undefined;
}

export interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

function areResetKeysDifferent(
  prevKeys: unknown[] = [],
  nextKeys: unknown[] = []
): boolean {
  if (prevKeys.length !== nextKeys.length) return true;
  return prevKeys.some((k, i) => !Object.is(k, nextKeys.at(i)));
}

function normalizeBoundaryError(thrown: unknown): Error {
  if (thrown instanceof Error) {
    return thrown;
  }
  if (typeof thrown === "string" && thrown.trim().length > 0) {
    return new Error(thrown.trim());
  }
  return new Error("An unexpected error occurred while rendering this component.");
}

function defaultTitleForVariant(variant: ErrorBoundaryVariant): string {
  if (variant === "panel") {
    return "Unable to display this section";
  }
  if (variant === "inline") {
    return "Unable to load content";
  }
  return "Something went wrong";
}

interface BuiltInFallbackProps {
  variant: ErrorBoundaryVariant;
  title: string;
  description: string;
  retryLabel: string;
  onRetry: () => void;
  className?: string | undefined;
}

function BuiltInErrorFallback({
  variant,
  title,
  description,
  retryLabel,
  onRetry,
  className,
}: BuiltInFallbackProps) {
  if (variant === "inline") {
    return (
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-variant="inline"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-foreground",
          className
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="font-medium leading-snug text-foreground">{title}</p>
            {description ? (
              <p className="truncate text-xs text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "min-h-[44px] min-w-[44px] shrink-0 gap-1.5 px-3.5 text-xs"
          )}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {retryLabel}
        </button>
      </div>
    );
  }

  if (variant === "panel") {
    return (
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-variant="panel"
        className={cn(
          "flex flex-col items-start gap-4 rounded-xl border border-destructive/30 bg-card p-5 text-card-foreground shadow-sm",
          className
        )}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold leading-snug text-foreground">{title}</h3>
            {description ? (
              <p className="text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "min-h-[44px] min-w-[44px] gap-2 px-4"
          )}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {retryLabel}
        </button>
      </div>
    );
  }

  return (
    <ErrorState
      title={title}
      description={description}
      actionLabel={retryLabel}
      onAction={onRetry}
      className={className}
    />
  );
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      error: normalizeBoundaryError(error),
    };
  }

  componentDidCatch(error: unknown, errorInfo: React.ErrorInfo) {
    this.props.onError?.(normalizeBoundaryError(error), errorInfo);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (
      this.state.hasError &&
      prevProps.resetKeys &&
      this.props.resetKeys &&
      areResetKeysDifferent(prevProps.resetKeys, this.props.resetKeys)
    ) {
      this.resetErrorBoundary();
    }
  }

  resetErrorBoundary = () => {
    this.props.onReset?.();
    this.setState({
      hasError: false,
      error: null,
    });
  };

  render() {
    const { hasError, error } = this.state;
    const {
      fallback,
      children,
      variant = "page",
      labels,
      showErrorDetails = true,
      className,
    } = this.props;

    if (!hasError || !error) {
      return children ?? null;
    }

    if (typeof fallback === "function") {
      return (fallback as FallbackRender)({
        error,
        resetErrorBoundary: this.resetErrorBoundary,
      });
    }

    if (fallback !== undefined) {
      return fallback;
    }

    const fallbackDescription =
      "An unexpected error occurred while rendering this component.";
    const resolvedDescription =
      labels?.description ??
      (showErrorDetails && error.message ? error.message : fallbackDescription);

    return (
      <BuiltInErrorFallback
        variant={variant}
        title={labels?.title ?? defaultTitleForVariant(variant)}
        description={resolvedDescription}
        retryLabel={labels?.retryLabel ?? "Try again"}
        onRetry={this.resetErrorBoundary}
        className={className}
      />
    );
  }
}

export interface PanelErrorBoundaryProps extends Omit<ErrorBoundaryProps, "variant"> {
  /** Visual variant (default: `'panel'`). */
  variant?: "panel" | "inline" | undefined;
  /** Optional section/panel display name used in the default fallback title when `labels.title` is omitted. */
  panelName?: string | undefined;
}

/**
 * Convenience error boundary pre-configured for isolated dashboard cards, widgets,
 * and sub-panels so a local render failure never crashes the surrounding page.
 */
export function PanelErrorBoundary({
  variant = "panel",
  panelName,
  labels,
  ...props
}: PanelErrorBoundaryProps) {
  const mergedLabels: ErrorBoundaryLabels | undefined =
    panelName && !labels?.title
      ? { ...labels, title: `Unable to load ${panelName}` }
      : labels;

  return (
    <ErrorBoundary
      variant={variant}
      {...(mergedLabels !== undefined ? { labels: mergedLabels } : {})}
      {...props}
    />
  );
}

/**
 * HOC to wrap components with an ErrorBoundary while preserving refs.
 */
export function withErrorBoundary<P extends object, Ref = unknown>(
  Component: React.ComponentType<P>,
  errorBoundaryProps?: Omit<ErrorBoundaryProps, "children">
) {
  const Wrapped = React.forwardRef<Ref, P>((props, ref) => (
    <ErrorBoundary {...errorBoundaryProps}>
      {/* @ts-expect-error - generic forwardRef pass-through */}
      <Component {...props} ref={ref} />
    </ErrorBoundary>
  ));

  Wrapped.displayName = `withErrorBoundary(${
    Component.displayName || Component.name || "Component"
  })`;

  return Wrapped;
}

/**
 * Hook to imperatively trigger an ErrorBoundary boundary from event handlers or async calls.
 */
export function useErrorBoundary() {
  const [error, setError] = React.useState<Error | null>(null);

  if (error) {
    throw error;
  }

  return {
    showBoundary: (err: Error) => setError(err),
    resetBoundary: () => setError(null),
  };
}
