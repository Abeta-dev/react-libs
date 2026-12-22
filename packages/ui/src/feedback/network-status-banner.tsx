"use client";

import * as React from "react";
import { AlertTriangle, RefreshCw, Wifi, WifiOff, X } from "lucide-react";
import { buttonVariants } from "../forms/button-variants";
import { Card } from "../layout/card";
import { cn } from "../lib/utils";

export type NetworkConnectionQuality = "offline" | "slow" | "online";

export interface NetworkStatusLabels {
  /** Message shown when offline (default: `"You are offline. Changes are saved locally and will sync automatically."`). */
  offline: string;
  /** Message shown when on a slow/constrained connection (default: `"Slow network connection detected. Some updates may take longer."`). */
  slow: string;
  /** Message shown while actively reconnecting (default: `"Reconnecting to network..."`). */
  reconnecting: string;
  /** Message shown while syncing queued mutations (default: `"Syncing pending changes..."`). */
  syncing: string;
  /** Message shown when online with queued mutations ready to sync (default: `"Pending local changes ready to sync."`). */
  pending: string;
  /** Message shown when online with zero pending changes (default: `"Back online"`). */
  online: string;
  /** Label for the manual retry button (default: `"Retry"`). */
  retry: string;
  /** Accessible label for the optional dismiss button (default: `"Dismiss network status banner"`). */
  dismiss: string;
  /** Formatter for the pending count pill (default: `(count) => \`\${count} pending\``). */
  pendingCount: (count: number) => string;
}

const DEFAULT_NETWORK_STATUS_LABELS: NetworkStatusLabels = {
  offline: "You are offline. Changes are saved locally and will sync automatically.",
  slow: "Slow network connection detected. Some updates may take longer.",
  reconnecting: "Reconnecting to network...",
  syncing: "Syncing pending changes...",
  pending: "Pending local changes ready to sync.",
  online: "Back online",
  retry: "Retry",
  dismiss: "Dismiss network status banner",
  pendingCount: (count: number) => `${count} pending`,
};

export interface NetworkStatusBannerProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Current connectivity state. Defaults to `true` when `connectionQuality` is omitted. */
  isOnline?: boolean | undefined;
  /** Coarse connectivity quality tier (`"offline" | "slow" | "online"`). Works alongside `isOnline` for backward compatibility. */
  connectionQuality?: NetworkConnectionQuality | undefined;
  /** True while actively attempting to restore connectivity. */
  isReconnecting?: boolean | undefined;
  /** True while flushing queued mutations. */
  isSyncing?: boolean | undefined;
  /** Number of pending mutations waiting in the local queue. */
  pendingCount?: number | undefined;
  /** Callback triggered when the user taps the manual retry button. */
  onRetry?: (() => void) | undefined;
  /** Renders a dismiss button allowing the user to hide the current status tier. */
  dismissible?: boolean | undefined;
  /** Callback fired when the user dismisses the banner. */
  onDismiss?: (() => void) | undefined;
  /** Optional i18n label overrides. All English defaults are preserved when omitted. */
  labels?: Partial<NetworkStatusLabels> | undefined;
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

function normalizePendingCount(pendingCount: number): number {
  return Number.isFinite(pendingCount) && pendingCount > 0 ? Math.floor(pendingCount) : 0;
}

function resolveEffectiveQuality(
  isOnline: boolean | undefined,
  connectionQuality: NetworkConnectionQuality | undefined
): NetworkConnectionQuality {
  if (isOnline === false) {
    return "offline";
  }
  if (connectionQuality !== undefined) {
    return connectionQuality;
  }
  return "online";
}

function resolveNetworkStatusLabels(
  labels: Partial<NetworkStatusLabels> | undefined,
  legacy: {
    offlineLabel?: string | undefined;
    reconnectingLabel?: string | undefined;
    syncingLabel?: string | undefined;
    retryLabel?: string | undefined;
  }
): NetworkStatusLabels {
  return {
    offline: labels?.offline ?? legacy.offlineLabel ?? DEFAULT_NETWORK_STATUS_LABELS.offline,
    slow: labels?.slow ?? DEFAULT_NETWORK_STATUS_LABELS.slow,
    reconnecting:
      labels?.reconnecting ??
      legacy.reconnectingLabel ??
      DEFAULT_NETWORK_STATUS_LABELS.reconnecting,
    syncing: labels?.syncing ?? legacy.syncingLabel ?? DEFAULT_NETWORK_STATUS_LABELS.syncing,
    pending: labels?.pending ?? DEFAULT_NETWORK_STATUS_LABELS.pending,
    online: labels?.online ?? DEFAULT_NETWORK_STATUS_LABELS.online,
    retry: labels?.retry ?? legacy.retryLabel ?? DEFAULT_NETWORK_STATUS_LABELS.retry,
    dismiss: labels?.dismiss ?? DEFAULT_NETWORK_STATUS_LABELS.dismiss,
    pendingCount: labels?.pendingCount ?? DEFAULT_NETWORK_STATUS_LABELS.pendingCount,
  };
}

function resolveBannerStatusText(params: {
  isOffline: boolean;
  isSlow: boolean;
  isReconnecting: boolean;
  isSyncing: boolean;
  hasPending: boolean;
  labels: NetworkStatusLabels;
}): string {
  const { isOffline, isSlow, isReconnecting, isSyncing, hasPending, labels } = params;
  if (isOffline && !isReconnecting) {
    return labels.offline;
  }
  if (isReconnecting) {
    return labels.reconnecting;
  }
  if (isSyncing) {
    return labels.syncing;
  }
  if (isSlow) {
    return labels.slow;
  }
  if (hasPending) {
    return labels.pending;
  }
  return labels.online;
}

function resolveBannerToneClass(params: {
  isOffline: boolean;
  isSlow: boolean;
  isBusy: boolean;
  hasPending: boolean;
}): string {
  const { isOffline, isSlow, isBusy, hasPending } = params;
  if (isOffline) {
    return "border-destructive/30 bg-destructive/10 text-destructive dark:bg-destructive/15";
  }
  if (isSlow) {
    return "border-warning/30 bg-warning/10 text-warning dark:bg-warning/15";
  }
  if (isBusy || hasPending) {
    return "border-info/30 bg-info/10 text-info dark:bg-info/15";
  }
  return "border-success/30 bg-success/10 text-success dark:bg-success/15";
}

function renderBannerIcon(isBusy: boolean, isOffline: boolean, isSlow: boolean) {
  if (isBusy) {
    return (
      <RefreshCw
        className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
        aria-hidden="true"
      />
    );
  }
  if (isOffline) {
    return <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (isSlow) {
    return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

function resolveStatusKey(params: {
  isOffline: boolean;
  isSlow: boolean;
  isReconnecting: boolean;
  isSyncing: boolean;
  hasPending: boolean;
}): string {
  if (params.isOffline && !params.isReconnecting) return "offline";
  if (params.isReconnecting) return params.isOffline ? "offline-reconnecting" : "reconnecting";
  if (params.isSyncing) return "syncing";
  if (params.isSlow) return "slow";
  if (params.hasPending) return "pending";
  return "online";
}

interface NetworkStatusActionsProps {
  onRetry: (() => void) | undefined;
  dismissible: boolean;
  isBusy: boolean;
  retryLabel: string;
  dismissLabel: string;
  onDismiss: () => void;
}

function NetworkStatusActions({
  onRetry,
  dismissible,
  isBusy,
  retryLabel,
  dismissLabel,
  onDismiss,
}: NetworkStatusActionsProps) {
  if (!onRetry && !dismissible) {
    return null;
  }
  return (
    <div className="flex shrink-0 items-center gap-2">
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={isBusy}
          aria-busy={isBusy || undefined}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "min-h-[44px] min-w-[44px] shrink-0 bg-background/80 px-4 text-xs font-medium text-foreground hover:bg-background"
          )}
        >
          <RefreshCw
            className={cn(
              "mr-1.5 h-3.5 w-3.5",
              isBusy && "animate-spin motion-reduce:animate-none"
            )}
            aria-hidden="true"
          />
          {retryLabel}
        </button>
      ) : null}
      {dismissible ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center rounded-md text-current transition-colors hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function NetworkStatusBanner({
  isOnline,
  connectionQuality,
  isReconnecting = false,
  isSyncing = false,
  pendingCount = 0,
  onRetry,
  dismissible = false,
  onDismiss,
  labels,
  offlineLabel,
  reconnectingLabel,
  syncingLabel,
  retryLabel,
  showWhenOnline = false,
  className,
  ...props
}: NetworkStatusBannerProps) {
  const effectiveQuality = resolveEffectiveQuality(isOnline, connectionQuality);
  const isOffline = effectiveQuality === "offline";
  const isSlow = effectiveQuality === "slow";
  const safePendingCount = normalizePendingCount(pendingCount);
  const hasPending = safePendingCount > 0;
  const shouldRender =
    isOffline || isSlow || isReconnecting || isSyncing || hasPending || showWhenOnline;

  const currentStatusKey = resolveStatusKey({
    isOffline,
    isSlow,
    isReconnecting,
    isSyncing,
    hasPending,
  });

  const [dismissedKey, setDismissedKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (
      !shouldRender ||
      !dismissible ||
      (dismissedKey !== null && dismissedKey !== currentStatusKey)
    ) {
      setDismissedKey(null);
    }
  }, [currentStatusKey, dismissible, dismissedKey, shouldRender]);

  const handleDismiss = React.useCallback(() => {
    setDismissedKey(currentStatusKey);
    onDismiss?.();
  }, [currentStatusKey, onDismiss]);

  if (!shouldRender || (dismissible && dismissedKey === currentStatusKey)) {
    return null;
  }

  const isBusy = isReconnecting || isSyncing;
  const resolvedLabels = resolveNetworkStatusLabels(labels, {
    offlineLabel,
    reconnectingLabel,
    syncingLabel,
    retryLabel,
  });
  const statusText = resolveBannerStatusText({
    isOffline,
    isSlow,
    isReconnecting,
    isSyncing,
    hasPending,
    labels: resolvedLabels,
  });
  const toneClass = resolveBannerToneClass({ isOffline, isSlow, isBusy, hasPending });

  return (
    <div
      role={isOffline ? "alert" : "status"}
      aria-live={isOffline ? "assertive" : "polite"}
      aria-atomic="true"
      data-quality={effectiveQuality}
      className={cn(
        "flex w-full flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 text-sm transition-colors",
        toneClass,
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {renderBannerIcon(isBusy, isOffline, isSlow)}
        <p className="text-xs font-medium sm:text-sm">{statusText}</p>
        {hasPending ? (
          <span
            data-testid="network-pending-count"
            className="inline-flex shrink-0 items-center rounded-full border border-current/20 bg-background/70 px-2 py-0.5 text-xs font-semibold tabular-nums"
          >
            {resolvedLabels.pendingCount(safePendingCount)}
          </span>
        ) : null}
      </div>

      <NetworkStatusActions
        onRetry={onRetry}
        dismissible={dismissible}
        isBusy={isBusy}
        retryLabel={resolvedLabels.retry}
        dismissLabel={resolvedLabels.dismiss}
        onDismiss={handleDismiss}
      />
    </div>
  );
}

export interface NetworkRetryStateProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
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
  const safePendingCount = normalizePendingCount(pendingCount);
  return (
    <Card
      role="status"
      aria-live="polite"
      className={cn("px-6 py-10 text-center", className)}
      {...props}
    >
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-warning/30 bg-warning/10 text-warning dark:bg-warning/15">
        <WifiOff className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{description}</p>
      ) : null}
      {safePendingCount > 0 ? (
        <p className="mt-2 text-xs font-medium text-muted-foreground tabular-nums">
          {safePendingCount} queued {safePendingCount === 1 ? "change" : "changes"} pending sync
        </p>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          aria-busy={isRetrying || undefined}
          className={cn(
            buttonVariants({ variant: "outline", size: "default" }),
            "mt-5 min-h-[44px] min-w-[44px] px-5"
          )}
        >
          <RefreshCw
            className={cn(
              "mr-2 h-4 w-4",
              isRetrying && "animate-spin motion-reduce:animate-none"
            )}
            aria-hidden="true"
          />
          {retryLabel}
        </button>
      ) : null}
    </Card>
  );
}
