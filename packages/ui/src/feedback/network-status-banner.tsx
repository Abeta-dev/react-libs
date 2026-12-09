"use client";

import * as React from "react";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";
import { Button } from "../forms/button";
import { Card } from "../layout/card";
import { cn } from "../lib/utils";

export interface NetworkStatusBannerProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Current connectivity state. Defaults to `true`. */
  isOnline?: boolean | undefined;
  /** True while actively attempting to restore connectivity. */
  isReconnecting?: boolean | undefined;
  /** True while flushing queued mutations. */
  isSyncing?: boolean | undefined;
  /** Number of pending mutations waiting in the local queue. */
  pendingCount?: number | undefined;
  /** Callback triggered when the user taps the manual retry button. */
  onRetry?: (() => void) | undefined;
  /** Custom label shown when offline. */
  offlineLabel?: string | undefined;
  /** Custom label shown while reconnecting. */
  reconnectingLabel?: string | undefined;
  /** Custom label shown while syncing queued updates. */
  syncingLabel?: string | undefined;
  /** Custom label for the retry button. */
  retryLabel?: string | undefined;
  /** Keep the banner visible even when online with zero pending items. */
  showWhenOnline?: boolean | undefined;
}

export function NetworkStatusBanner({
  isOnline = true,
  isReconnecting = false,
  isSyncing = false,
  pendingCount = 0,
  onRetry,
  offlineLabel = "You are offline. Changes are saved locally and will sync automatically.",
  reconnectingLabel = "Reconnecting to network...",
  syncingLabel = "Syncing pending changes...",
  retryLabel = "Retry",
  showWhenOnline = false,
  className,
  ...props
}: NetworkStatusBannerProps) {
  const hasPending = pendingCount > 0;
  const shouldRender = !isOnline || isReconnecting || isSyncing || hasPending || showWhenOnline;

  if (!shouldRender) {
    return null;
  }

  const isBusy = isReconnecting || isSyncing;

  let statusText = "Back online";
  if (!isOnline && !isReconnecting) {
    statusText = offlineLabel;
  } else if (isReconnecting) {
    statusText = reconnectingLabel;
  } else if (isSyncing) {
    statusText = syncingLabel;
  } else if (hasPending) {
    statusText = "Pending local changes ready to sync.";
  }

  const renderIcon = () => {
    if (isBusy) {
      return (
        <RefreshCw
          className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
      );
    }
    if (!isOnline) {
      return <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />;
    }
    return <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />;
  };

  let toneClass =
    "border-emerald-200 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100";
  if (!isOnline) {
    toneClass =
      "border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100";
  } else if (isBusy || hasPending) {
    toneClass =
      "border-blue-200 bg-blue-50/90 text-blue-950 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100";
  }

  return (
    <div
      role={!isOnline ? "alert" : "status"}
      aria-live={!isOnline ? "assertive" : "polite"}
      aria-atomic="true"
      className={cn(
        "flex w-full flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 text-sm transition-colors",
        toneClass,
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {renderIcon()}
        <p className="text-xs font-medium sm:text-sm">{statusText}</p>
        {hasPending ? (
          <span
            data-testid="network-pending-count"
            className="inline-flex shrink-0 items-center rounded-full border border-current/20 bg-background/70 px-2 py-0.5 text-xs font-semibold tabular-nums"
          >
            {pendingCount} pending
          </span>
        ) : null}
      </div>

      {onRetry ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRetry}
          disabled={isBusy}
          aria-busy={isBusy}
          className="min-h-[44px] min-w-[44px] shrink-0 px-4 text-xs font-medium"
        >
          <RefreshCw
            className={cn(
              "mr-1.5 h-3.5 w-3.5",
              isBusy && "animate-spin motion-reduce:animate-none"
            )}
            aria-hidden="true"
          />
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export interface NetworkRetryStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  /** Primary heading shown in the offline/retry card. */
  title?: React.ReactNode | undefined;
  /** Supporting message explaining connectivity status. */
  description?: React.ReactNode | undefined;
  /** Optional count of queued local mutations waiting to sync. */
  pendingCount?: number | undefined;
  /** Disables the retry button and spins the icon while retrying. */
  isRetrying?: boolean | undefined;
  /** Manual retry handler. */
  onRetry?: (() => void) | undefined;
  /** Label for the retry button. */
  retryLabel?: string | undefined;
}

export function NetworkRetryState({
  title = "Connection unavailable",
  description = "Check your network connection and try again.",
  pendingCount = 0,
  isRetrying = false,
  onRetry,
  retryLabel = "Try again",
  className,
  ...props
}: NetworkRetryStateProps) {
  return (
    <Card
      role="status"
      aria-live="polite"
      className={cn("px-6 py-10 text-center", className)}
      {...props}
    >
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
        <WifiOff className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{description}</p>
      ) : null}
      {pendingCount > 0 ? (
        <p className="mt-2 text-xs font-medium text-muted-foreground tabular-nums">
          {pendingCount} queued {pendingCount === 1 ? "change" : "changes"} pending sync
        </p>
      ) : null}
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          onClick={onRetry}
          disabled={isRetrying}
          aria-busy={isRetrying}
          className="mt-5 min-h-[44px] min-w-[44px] px-5"
        >
          <RefreshCw
            className={cn(
              "mr-2 h-4 w-4",
              isRetrying && "animate-spin motion-reduce:animate-none"
            )}
            aria-hidden="true"
          />
          {retryLabel}
        </Button>
      ) : null}
    </Card>
  );
}
