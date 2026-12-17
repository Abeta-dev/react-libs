'use client';

import * as React from 'react';
import { useWebPush } from './context';

export interface PushPermissionBannerLabels {
  /** Heading displayed in the default soft-ask prompt. */
  title?: string | undefined;
  /** Value proposition explaining why notifications help the user. */
  description?: string | undefined;
  /** Primary CTA button label (default: `'Enable notifications'`). */
  enable?: string | undefined;
  /** Busy label displayed while subscribing (default: `'Enabling…'`). */
  enabling?: string | undefined;
  /** Secondary dismiss CTA label on default & iOS prompts (default: `'Not now'`). */
  dismiss?: string | undefined;
  /** Dismiss CTA label when permission is denied (default: `'Dismiss'`). */
  deniedDismiss?: string | undefined;
  /** Heading shown on non-standalone iOS Safari requiring Home Screen install. */
  iosTitle?: string | undefined;
  /** Instructions shown on non-standalone iOS Safari. */
  iosDescription?: React.ReactNode | undefined;
  /** Heading shown when browser notification permission is denied. */
  deniedTitle?: string | undefined;
  /** Recovery instructions shown when browser notification permission is denied. */
  deniedDescription?: React.ReactNode | undefined;
}

export interface PushPermissionBannerProps {
  /** Heading displayed in the soft-ask prompt. */
  title?: string | undefined;
  /** Value proposition explaining why notifications help the user. */
  description?: string | undefined;
  /** Primary CTA button label. */
  enableLabel?: string | undefined;
  /** Secondary dismiss CTA label. */
  dismissLabel?: string | undefined;
  /** Optional full i18n label map covering default, iOS install, and denied states. */
  labels?: PushPermissionBannerLabels | undefined;
  /** Optional class name for layout customization. */
  className?: string | undefined;
  /** Callback invoked when the user dismisses the soft-ask banner. */
  onDismiss?: (() => void) | undefined;
}

function resolveBannerLabels(props: PushPermissionBannerProps) {
  const l = props.labels;
  return {
    title: l?.title ?? props.title ?? 'Stay updated in real time',
    description:
      l?.description ??
      props.description ??
      'Get instant alerts for order milestones, payment settlements, and security events.',
    enable: l?.enable ?? props.enableLabel ?? 'Enable notifications',
    enabling: l?.enabling ?? 'Enabling…',
    dismiss: l?.dismiss ?? props.dismissLabel ?? 'Not now',
    deniedDismiss: l?.deniedDismiss ?? l?.dismiss ?? 'Dismiss',
    iosTitle: l?.iosTitle ?? 'Install app on iOS to enable push alerts',
    iosDescription: l?.iosDescription ?? (
      <>
        Safari on iOS requires installing this app to your Home Screen before enabling Web Push.
        Tap <strong>Share</strong> and choose <strong>Add to Home Screen</strong>, then reopen the app.
      </>
    ),
    deniedTitle: l?.deniedTitle ?? 'Browser notifications are blocked',
    deniedDescription: l?.deniedDescription ?? (
      <>
        You will still receive updates inside your Notification Inbox. To re-enable push alerts,
        open your browser site settings and set <strong>Notifications</strong> to <strong>Allow</strong>.
      </>
    ),
  };
}

/**
 * Accessible soft-ask push permission banner with built-in iOS Safari Add-to-Home-Screen
 * guidance, browser-settings recovery instructions when permission is denied, and full
 * optional `labels` i18n customization.
 *
 * Never triggers `Notification.requestPermission()` automatically on mount.
 */
export function PushPermissionBanner(props: PushPermissionBannerProps) {
  const { className = '', onDismiss } = props;
  const { status, isBusy, error, subscribe } = useWebPush();
  const [dismissed, setDismissed] = React.useState(false);
  const headingId = React.useId();

  if (dismissed || status === 'subscribed' || status === 'unsupported' || status === 'idle') {
    return null;
  }

  const copy = resolveBannerLabels(props);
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
              {copy.iosTitle}
            </h2>
            <p className="text-sm text-muted-foreground">{copy.iosDescription}</p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-10 shrink-0 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {copy.dismiss}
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
              {copy.deniedTitle}
            </h2>
            <p className="text-sm text-muted-foreground">{copy.deniedDescription}</p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-10 shrink-0 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {copy.deniedDismiss}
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
            {copy.title}
          </h2>
          <p className="text-sm text-muted-foreground">{copy.description}</p>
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
            {copy.dismiss}
          </button>
          <button
            type="button"
            onClick={() => void subscribe()}
            disabled={isBusy}
            aria-busy={isBusy || undefined}
            className="min-h-10 rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {isBusy ? copy.enabling : copy.enable}
          </button>
        </div>
      </div>
    </section>
  );
}
