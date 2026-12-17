'use client';

import * as React from 'react';
import { clsx } from 'clsx';
import { FeatureFlagContext } from '../context/feature-flag-context';

export interface FeatureDisabledGuardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Feature flag key evaluated against `<FeatureFlagProvider>` unless `enabled` is set. */
  flagKey?: string | undefined;
  /** Optional explicit boolean override taking precedence over `flagKey`. */
  enabled?: boolean | undefined;
  /** Fallback decision when `flagKey` is absent. Default: `false` (fail-closed). */
  fallbackEnabled?: boolean | undefined;
  /** Custom fallback rendered instead of the default accessible notice when disabled. */
  fallback?: React.ReactNode | undefined;
  /** Optional loading UI rendered while `<FeatureFlagProvider>` is actively fetching flags. */
  loadingFallback?: React.ReactNode | undefined;
  /** Heading for the default disabled notice. */
  title?: string | undefined;
  /** Supporting message for the default disabled notice. */
  description?: string | undefined;
  /** Optional trailing action (e.g., button or link) inside the default disabled notice. */
  action?: React.ReactNode | undefined;
  children: React.ReactNode;
}

/**
 * Conditionally renders `children` when a feature flag is enabled, or renders
 * a custom `fallback` / WCAG 2.2 AA semantic-token disabled notice when disabled.
 */
export const FeatureDisabledGuard = React.forwardRef<HTMLDivElement, FeatureDisabledGuardProps>(
  function FeatureDisabledGuard(
    {
      flagKey,
      enabled,
      fallbackEnabled,
      fallback,
      loadingFallback,
      title = 'Feature unavailable',
      description = 'This capability is currently disabled for your workspace.',
      action,
      className,
      children,
      ...rest
    },
    ref
  ) {
    const context = React.useContext(FeatureFlagContext);
    const headingId = React.useId();

    const isWaitingForFlags =
      enabled === undefined && Boolean(context?.loading) && loadingFallback !== undefined;
    if (isWaitingForFlags) {
      return <>{loadingFallback}</>;
    }

    let isEnabled: boolean;
    if (typeof enabled === 'boolean') {
      isEnabled = enabled;
    } else if (flagKey && context) {
      isEnabled = context.isEnabled(flagKey, fallbackEnabled);
    } else {
      isEnabled = fallbackEnabled ?? false;
    }

    if (isEnabled) {
      return <>{children}</>;
    }

    if (fallback !== undefined) {
      return <>{fallback}</>;
    }

    return (
      <div
        ref={ref}
        data-slot="feature-disabled-guard"
        data-flag={flagKey}
        role="status"
        aria-live="polite"
        aria-labelledby={headingId}
        className={clsx(
          'flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xs sm:flex-row sm:items-center sm:justify-between',
          className
        )}
        {...rest}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </span>
          <div className="space-y-1">
            <h3 id={headingId} className="text-sm font-semibold leading-snug text-foreground">
              {title}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    );
  }
);
FeatureDisabledGuard.displayName = 'FeatureDisabledGuard';
