'use client';

import * as React from 'react';
import { clsx } from 'clsx';
import { isImpersonationExpired, type ImpersonationClaim } from '../core/impersonation';
import { SpinnerIcon } from '../icons/spinner-icon';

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
  /** Accessible landmark label for `role="region"`. */
  ariaLabel?: string | undefined;
  /** Label for the exit action button. Default: `"End Session"`. */
  exitLabel?: string | undefined;
  /** Controlled loading state while terminating the impersonation session. */
  isExiting?: boolean | undefined;
  /** Deterministic reference timestamp (ms) for SSR-safe expiry badge evaluation. */
  nowMs?: number | undefined;
}

/**
 * Non-dismissible WCAG 2.2 AA impersonation status banner displaying the acting
 * operator, target subject, read-only vs. full-access badge, optional audit reason,
 * and an accessible >= 44px "End Session" button.
 */
export const ImpersonationBanner = React.forwardRef<HTMLDivElement, ImpersonationBannerProps>(
  function ImpersonationBanner(
    {
      claim,
      onExit,
      subjectLabel,
      actorLabel,
      ariaLabel = 'Active impersonation session',
      exitLabel = 'End Session',
      isExiting = false,
      nowMs,
      className,
      ...rest
    },
    ref
  ) {
    const [pendingExit, setPendingExit] = React.useState(false);
    const [clientNowMs, setClientNowMs] = React.useState<number | undefined>(undefined);
    const busy = isExiting || pendingExit;
    const expiresAt = claim.expiresAt;

    React.useEffect(() => {
      if (nowMs !== undefined || expiresAt === undefined) {
        setClientNowMs(undefined);
        return undefined;
      }

      const now = Date.now();
      setClientNowMs(now);

      if (!Number.isFinite(expiresAt)) {
        return undefined;
      }

      let expMs: number;
      if (expiresAt <= 0) {
        expMs = 0;
      } else if (expiresAt < 1_000_000_000_000) {
        expMs = Math.trunc(expiresAt * 1000);
      } else {
        expMs = Math.trunc(expiresAt);
      }
      const remainingMs = expMs - now;
      // Guard against 32-bit signed int setTimeout overflow (~24.8 days)
      const MAX_TIMEOUT_MS = 2_147_483_647;
      if (remainingMs <= 0 || remainingMs > MAX_TIMEOUT_MS) {
        return undefined;
      }

      const timerId = globalThis.setTimeout(() => {
        setClientNowMs(Date.now());
      }, remainingMs);

      return () => {
        globalThis.clearTimeout(timerId);
      };
    }, [nowMs, expiresAt]);

    const effectiveNowMs = nowMs ?? clientNowMs;
    const isFullAccess = claim.mode === 'full';
    const isExpired =
      effectiveNowMs !== undefined &&
      expiresAt !== undefined &&
      isImpersonationExpired(claim, effectiveNowMs);

    const displaySubject = subjectLabel?.trim() || claim.subjectId;
    const displayActor = actorLabel?.trim() || claim.actorEmail || claim.actorId;
    const modeLabel = isFullAccess ? 'Full access' : 'Read-only';

    const handleExit = async () => {
      if (!onExit || busy) {
        return;
      }
      setPendingExit(true);
      try {
        await onExit();
      } finally {
        setPendingExit(false);
      }
    };

    return (
      <div
        ref={ref}
        data-slot="impersonation-banner"
        data-mode={claim.mode}
        data-expired={isExpired ? 'true' : 'false'}
        role="region"
        aria-label={ariaLabel}
        className={clsx(
          'flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 text-sm',
          isFullAccess
            ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
            : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100',
          className
        )}
        {...rest}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span
            aria-hidden="true"
            className={clsx(
              'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
              isFullAccess
                ? 'bg-destructive text-destructive-foreground'
                : 'bg-amber-400 text-amber-950'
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

          <span
            data-slot="impersonation-mode-badge"
            className={clsx(
              'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide',
              isFullAccess
                ? 'bg-destructive text-destructive-foreground'
                : 'border border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
            )}
          >
            {modeLabel}
          </span>

          {isExpired && (
            <span
              data-slot="impersonation-expired-badge"
              className="inline-flex items-center rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-destructive-foreground"
            >
              Expired
            </span>
          )}

          <p className="leading-snug">
            Impersonating{' '}
            <strong className="font-semibold" data-slot="impersonation-subject">
              {displaySubject}
            </strong>{' '}
            <span className="opacity-80" data-slot="impersonation-actor">
              (actor: {displayActor})
            </span>
          </p>

          {claim.reason && (
            <p className="text-xs opacity-80" data-slot="impersonation-reason">
              Reason: {claim.reason}
            </p>
          )}
        </div>

        {onExit && (
          <button
            type="button"
            onClick={() => void handleExit()}
            disabled={busy}
            aria-busy={busy ? 'true' : undefined}
            className={clsx(
              'inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
              isFullAccess
                ? 'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90'
                : 'border-amber-300 bg-card text-foreground hover:bg-muted dark:border-amber-800'
            )}
          >
            {busy && <SpinnerIcon size={16} className="motion-reduce:animate-none" />}
            <span>{exitLabel}</span>
          </button>
        )}
      </div>
    );
  }
);
ImpersonationBanner.displayName = 'ImpersonationBanner';
