'use client';

import * as React from 'react';
import { useWebPush } from './context';

export interface PushPermissionBannerProps {
  /** Heading displayed in the soft-ask prompt. */
  title?: string;
  /** Value proposition explaining why notifications help the user. */
  description?: string;
  /** Primary CTA button label. */
  enableLabel?: string;
  /** Secondary dismiss CTA label. */
  dismissLabel?: string;
  /** Optional class name for layout customization. */
  className?: string;
  /** Callback invoked when the user dismisses the soft-ask banner. */
  onDismiss?: () => void;
}

/**
 * Accessible soft-ask push permission banner with built-in iOS Safari Add-to-Home-Screen
 * guidance and browser-settings recovery instructions when permission is denied.
 *
 * Never triggers `Notification.requestPermission()` automatically on mount.
 */
export function PushPermissionBanner({
  title = 'Stay updated in real time',
  description = 'Get instant alerts for order milestones, payment settlements, and security events.',
  enableLabel = 'Enable notifications',
  dismissLabel = 'Not now',
  className = '',
  onDismiss,
}: PushPermissionBannerProps) {
  const { status, isBusy, error, subscribe } = useWebPush();
  const [dismissed, setDismissed] = React.useState(false);
  const headingId = React.useId();

  if (dismissed || status === 'subscribed' || status === 'unsupported' || status === 'idle') {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    onDismiss?.();
  };

  if (status === 'ios-needs-install') {
    return (
      <section
        aria-labelledby={headingId}
        className={`rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h2 id={headingId} className="text-sm font-semibold text-foreground">
              Install app on iOS to enable push alerts
            </h2>
            <p className="text-sm text-muted-foreground">
              Safari on iOS requires installing this app to your Home Screen before enabling Web Push.
              Tap <strong>Share</strong> and choose <strong>Add to Home Screen</strong>, then reopen the app.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-10 shrink-0 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {dismissLabel}
          </button>
        </div>
      </section>
    );
  }

  if (status === 'denied') {
    return (
      <section
        aria-labelledby={headingId}
        role="status"
        className={`rounded-lg border border-border bg-muted/40 p-4 text-foreground ${className}`.trim()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id={headingId} className="text-sm font-semibold text-foreground">
              Browser notifications are blocked
            </h2>
            <p className="text-sm text-muted-foreground">
              You will still receive updates inside your Notification Inbox. To re-enable push alerts,
              open your browser site settings and set <strong>Notifications</strong> to <strong>Allow</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-10 shrink-0 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Dismiss
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm ${className}`.trim()}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 id={headingId} className="text-sm font-semibold text-foreground">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
          {error && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleDismiss}
            disabled={isBusy}
            className="min-h-10 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {dismissLabel}
          </button>
          <button
            type="button"
            onClick={() => void subscribe()}
            disabled={isBusy}
            aria-busy={isBusy}
            className="min-h-10 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {isBusy ? 'Enabling…' : enableLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
