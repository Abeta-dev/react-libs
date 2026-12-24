'use client';

import * as React from 'react';
import { clsx } from 'clsx';
import {
  getImpersonationRemainingMs,
  isImpersonationExpired,
  type ImpersonationClaim,
  type ImpersonationMode,
} from '../core/impersonation';
import { SpinnerIcon } from '../icons/spinner-icon';
import {
  buildBannerClassName,
  type ImpersonationBannerPlacement,
} from './banner-class-merge';

export type { ImpersonationClaim, ImpersonationMode, ImpersonationBannerPlacement };

export interface ImpersonationBannerLabels {
  /** Accessible landmark label for `role="region"`. Default: `"Active impersonation session"`. */
  ariaLabel?: string | undefined;
  /** Badge label when `claim.mode === "full"`. Default: `"Full access"`. */
  fullAccess?: string | undefined;
  /** Badge label when `claim.mode === "read_only"`. Default: `"Read-only"`. */
  readOnly?: string | undefined;
  /** Status badge label when the session has expired. Default: `"Expired"`. */
  expired?: string | undefined;
  /** Prefix before the impersonated subject. Default: `"Impersonating"`. */
  impersonatingPrefix?: string | undefined;
  /** Formatter for the acting operator parenthetical. Default: `(actor) => "(actor: " + actor + ")"`. */
  actorFormat?: ((actor: string) => string) | undefined;
  /** Prefix before `claim.reason`. Default: `"Reason:"`. */
  reasonPrefix?: string | undefined;
  /** Exit button label. Default: `"End Session"`. */
  exitLabel?: string | undefined;
  /** Formatter for the live countdown badge. Default formats minutes/seconds left. */
  remainingTime?: ((remainingMs: number) => string) | undefined;
}

export interface ImpersonationBannerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Parsed RFC 8693 impersonation claim describing actor, subject, mode, and optional metadata. */
  claim: ImpersonationClaim;
  /** Callback invoked when the operator clicks the "End Session" button. */
  onExit?: (() => void | Promise<void>) | undefined;
  /** Optional human-readable label for the impersonated subject (defaults to `claim.subjectId`). */
  subjectLabel?: string | undefined;
  /** Optional human-readable label for the acting operator (defaults to `claim.actorEmail ?? claim.actorId`). */
  actorLabel?: string | undefined;
  /** Show the acting operator parenthetical after the impersonated subject (default: `true`). */
  showActor?: boolean | undefined;
  /** Accessible landmark label for `role="region"` (overridden by `labels.ariaLabel`). */
  ariaLabel?: string | undefined;
  /** Label for the exit action button (overridden by `labels.exitLabel`). Default: `"End Session"`. */
  exitLabel?: string | undefined;
  /** Localized strings and formatters for all visible copy and ARIA labels. */
  labels?: ImpersonationBannerLabels | undefined;
  /** Controlled loading state while terminating the impersonation session. */
  isExiting?: boolean | undefined;
  /** Deterministic reference timestamp (ms) for SSR-safe expiry & countdown evaluation. */
  nowMs?: number | undefined;
  /** Show live expiry countdown badge when `claim.expiresAt` is present and active (default: `true`). */
  showCountdown?: boolean | undefined;
  /** Callback invoked once when the impersonation session transitions to expired. */
  onExpired?: (() => void) | undefined;
  /** Optional transient alert message shown when a restricted action is blocked (e.g., write in read-only mode). */
  blockedMessage?: string | null | undefined;
  /** Visual placement of the banner (`"inline"`, `"top"` sticky bar, or `"bottom"` floating bar). Default: `"inline"`. */
  placement?: ImpersonationBannerPlacement | undefined;
}

function formatDefaultRemainingTime(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  if (totalSec < 60) {
    return `${totalSec}s left`;
  }
  const totalMin = Math.ceil(totalSec / 60);
  if (totalMin < 60) {
    return `${totalMin}m left`;
  }
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
}

function normalizeExpiryKey(value: number): number {
  if (!Number.isFinite(value)) return Number.NaN;
  return Object.is(value, -0) ? 0 : value;
}

function useImpersonationClock(
  claim: ImpersonationClaim,
  nowMs: number | undefined,
  onExpired: (() => void) | undefined
): { isExpired: boolean; remainingMs: number | undefined } {
  const [clientNowMs, setClientNowMs] = React.useState<number | undefined>(undefined);
  const onExpiredRef = React.useRef(onExpired);
  const expiredNotifiedForRef = React.useRef<{ notified: boolean; value: number | undefined }>({
    notified: false,
    value: undefined,
  });
  const expiresAt = claim.expiresAt;

  React.useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  React.useEffect(() => {
    if (nowMs !== undefined || expiresAt === undefined) {
      setClientNowMs(undefined);
      return undefined;
    }

    let timerId: ReturnType<typeof globalThis.setTimeout> | undefined;
    let cancelled = false;
    const timerClaim: ImpersonationClaim = {
      actorId: '',
      subjectId: '',
      mode: 'read_only',
      expiresAt,
    };

    const tick = () => {
      if (cancelled) return;
      const now = Date.now();
      setClientNowMs(now);
      const rem = getImpersonationRemainingMs(timerClaim, now);
      if (rem === undefined || rem <= 0) {
        return;
      }
      const nextDelay =
        rem <= 60_000 ? Math.min(rem, 1_000) : Math.min(rem - 60_000, 30_000);
      timerId = globalThis.setTimeout(tick, Math.max(1, nextDelay));
    };

    tick();

    return () => {
      cancelled = true;
      if (timerId !== undefined) {
        globalThis.clearTimeout(timerId);
      }
    };
  }, [nowMs, expiresAt]);

  const effectiveNowMs = nowMs ?? clientNowMs;
  const isExpired =
    effectiveNowMs !== undefined &&
    expiresAt !== undefined &&
    isImpersonationExpired(claim, effectiveNowMs);

  const remainingMs =
    effectiveNowMs !== undefined && expiresAt !== undefined && !isExpired
      ? getImpersonationRemainingMs(claim, effectiveNowMs)
      : undefined;

  React.useEffect(() => {
    if (!isExpired || expiresAt === undefined) {
      expiredNotifiedForRef.current = { notified: false, value: undefined };
      return;
    }
    const normalizedExpiry = normalizeExpiryKey(expiresAt);
    if (
      !expiredNotifiedForRef.current.notified ||
      !Object.is(expiredNotifiedForRef.current.value, normalizedExpiry)
    ) {
      expiredNotifiedForRef.current = { notified: true, value: normalizedExpiry };
      onExpiredRef.current?.();
    }
  }, [isExpired, expiresAt]);

  return { isExpired, remainingMs };
}

function ImpersonationShieldIcon({ isFullAccess }: { isFullAccess: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
        isFullAccess
          ? 'bg-destructive text-destructive-foreground'
          : 'bg-warning text-warning-foreground'
      )}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    </span>
  );
}

interface ResolvedBannerCopy {
  displaySubject: string;
  displayActor: string;
  resolvedAriaLabel: string;
  resolvedExitLabel: string;
  modeLabel: string;
  expiredLabel: string;
  impersonatingPrefix: string;
  actorText: string;
  reasonPrefix: string;
  formatRemaining: (remainingMs: number) => string;
}

interface ResolveBannerCopyInput {
  claim: ImpersonationClaim;
  isFullAccess: boolean;
  subjectLabel: string | undefined;
  actorLabel: string | undefined;
  showActor: boolean;
  ariaLabel: string;
  exitLabel: string;
  labels: ImpersonationBannerLabels | undefined;
}

function resolveBannerCopy({
  claim,
  isFullAccess,
  subjectLabel,
  actorLabel,
  showActor,
  ariaLabel,
  exitLabel,
  labels,
}: ResolveBannerCopyInput): ResolvedBannerCopy {
  const displaySubject = subjectLabel?.trim() || claim.subjectId;
  const displayActor = actorLabel?.trim() || claim.actorEmail?.trim() || claim.actorId.trim();
  const formatActor = labels?.actorFormat ?? ((actor: string) => `(actor: ${actor})`);
  const modeLabel = isFullAccess
    ? (labels?.fullAccess ?? 'Full access')
    : (labels?.readOnly ?? 'Read-only');

  return {
    displaySubject,
    displayActor,
    resolvedAriaLabel: labels?.ariaLabel ?? ariaLabel,
    resolvedExitLabel: labels?.exitLabel ?? exitLabel,
    modeLabel,
    expiredLabel: labels?.expired ?? 'Expired',
    impersonatingPrefix: labels?.impersonatingPrefix ?? 'Impersonating',
    actorText: showActor && displayActor.length > 0 ? formatActor(displayActor) : '',
    reasonPrefix: labels?.reasonPrefix ?? 'Reason:',
    formatRemaining: labels?.remainingTime ?? formatDefaultRemainingTime,
  };
}

interface ImpersonationExitButtonProps {
  busy: boolean;
  isFullAccess: boolean;
  label: string;
  onClick: () => void;
}

function ImpersonationExitButton({
  busy,
  isFullAccess,
  label,
  onClick,
}: ImpersonationExitButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy ? 'true' : undefined}
      className={clsx(
        'inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        isFullAccess
          ? 'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90'
          : 'border-border bg-card text-foreground hover:bg-muted'
      )}
    >
      {busy ? (
        <SpinnerIcon size={16} className="animate-spin motion-reduce:animate-none" />
      ) : null}
      <span>{label}</span>
    </button>
  );
}

function useImpersonationExit(
  onExit: (() => void | Promise<void>) | undefined,
  isExiting: boolean
): { busy: boolean; handleExitClick: () => void } {
  const [pendingExit, setPendingExit] = React.useState(false);
  const inFlightRef = React.useRef(false);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const busy = isExiting || pendingExit;

  const handleExit = React.useCallback(async () => {
    if (!onExit || busy || inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setPendingExit(true);
    try {
      await onExit();
    } catch {
      // Prevent unhandled click-handler rejections; callers manage error feedback.
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setPendingExit(false);
      }
    }
  }, [busy, onExit]);

  const handleExitClick = React.useCallback(() => {
    void handleExit();
  }, [handleExit]);

  return { busy, handleExitClick };
}

interface ImpersonationBannerSummaryProps {
  isFullAccess: boolean;
  isExpired: boolean;
  remainingMs: number | undefined;
  showCountdown: boolean;
  showActor: boolean;
  reason: string | undefined;
  copy: ResolvedBannerCopy;
}

function ImpersonationBannerSummary({
  isFullAccess,
  isExpired,
  remainingMs,
  showCountdown,
  showActor,
  reason,
  copy,
}: ImpersonationBannerSummaryProps) {
  const showRemaining = showCountdown && !isExpired && remainingMs !== undefined;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ImpersonationShieldIcon isFullAccess={isFullAccess} />

      <span
        data-slot="impersonation-mode-badge"
        className={clsx(
          'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide',
          isFullAccess
            ? 'bg-destructive text-destructive-foreground'
            : 'bg-warning text-warning-foreground'
        )}
      >
        {copy.modeLabel}
      </span>

      {isExpired ? (
        <span
          data-slot="impersonation-expired-badge"
          role="status"
          aria-live="polite"
          className="inline-flex items-center rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-destructive-foreground"
        >
          {copy.expiredLabel}
        </span>
      ) : null}

      {showRemaining ? (
        <span
          data-slot="impersonation-countdown"
          className="inline-flex items-center rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium tabular-nums text-foreground"
        >
          {copy.formatRemaining(remainingMs)}
        </span>
      ) : null}

      <p className="leading-snug">
        {copy.impersonatingPrefix}{' '}
        <strong className="font-semibold" data-slot="impersonation-subject">
          {copy.displaySubject}
        </strong>
        {showActor && copy.actorText.trim().length > 0 ? (
          <>
            {' '}
            <span className="opacity-80" data-slot="impersonation-actor">
              {copy.actorText}
            </span>
          </>
        ) : null}
      </p>

      {reason ? (
        <p className="text-xs opacity-80" data-slot="impersonation-reason">
          {copy.reasonPrefix} {reason}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Non-dismissible WCAG 2.2 AA impersonation status banner displaying the acting
 * operator, target subject, read-only vs. full-access badge, live expiry countdown,
 * transient blocked-action alert, optional audit reason, and an accessible >= 44px
 * "End Session" button styled strictly with semantic design tokens.
 */
export const ImpersonationBanner = React.forwardRef<HTMLDivElement, ImpersonationBannerProps>(
  function ImpersonationBanner(
    {
      claim,
      onExit,
      subjectLabel,
      actorLabel,
      showActor = true,
      ariaLabel = 'Active impersonation session',
      exitLabel = 'End Session',
      labels,
      isExiting = false,
      nowMs,
      showCountdown = true,
      onExpired,
      blockedMessage,
      placement = 'inline',
      className,
      ...rest
    },
    ref
  ) {
    const { busy, handleExitClick } = useImpersonationExit(onExit, isExiting);
    const { isExpired, remainingMs } = useImpersonationClock(claim, nowMs, onExpired);
    const isFullAccess = claim.mode === 'full';
    const copy = resolveBannerCopy({
      claim,
      isFullAccess,
      subjectLabel,
      actorLabel,
      showActor,
      ariaLabel,
      exitLabel,
      labels,
    });

    return (
      <div
        ref={ref}
        data-slot="impersonation-banner"
        data-mode={claim.mode}
        data-expired={isExpired ? 'true' : 'false'}
        data-placement={placement}
        role="region"
        aria-label={copy.resolvedAriaLabel}
        className={buildBannerClassName(placement, isFullAccess, className)}
        {...rest}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ImpersonationBannerSummary
            isFullAccess={isFullAccess}
            isExpired={isExpired}
            remainingMs={remainingMs}
            showCountdown={showCountdown}
            showActor={showActor}
            reason={claim.reason}
            copy={copy}
          />

          {onExit ? (
            <ImpersonationExitButton
              busy={busy}
              isFullAccess={isFullAccess}
              label={copy.resolvedExitLabel}
              onClick={handleExitClick}
            />
          ) : null}
        </div>

        {blockedMessage ? (
          <div
            role="alert"
            aria-live="assertive"
            data-slot="impersonation-blocked-alert"
            className="rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-destructive-foreground"
          >
            {blockedMessage}
          </div>
        ) : null}
      </div>
    );
  }
);
ImpersonationBanner.displayName = 'ImpersonationBanner';
