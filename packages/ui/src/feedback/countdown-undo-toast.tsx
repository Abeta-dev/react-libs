"use client";

import * as React from "react";
import { RotateCcw, X } from "lucide-react";
import { cn } from "../lib/utils";

export interface CountdownUndoToastLabels {
  /** Primary undo action label (default: `"Undo"`). */
  undo?: string | undefined;
  /** Accessible label for the optional dismiss button (default: `"Dismiss"`). */
  dismiss?: string | undefined;
  /** Status suffix announced/shown when paused on hover or focus (default: `"Paused"`). */
  paused?: string | undefined;
  /** Accessible label for the countdown progress bar (default: `"Time remaining to undo"`). */
  progressLabel?: string | undefined;
  /** Formatter for remaining seconds badge (default: `(s) => \`\${s}s\``). */
  secondsRemaining?: ((seconds: number) => string) | undefined;
}

export interface CountdownUndoToastProps {
  /** Controls visibility and timer lifecycle of the undo bar. */
  open: boolean;
  /** Primary action message (e.g. `"Item archived"`). */
  message: React.ReactNode;
  /** Optional secondary detail line. */
  description?: React.ReactNode | undefined;
  /** Countdown window in milliseconds before committing (default: `5000`). */
  durationMs?: number | undefined;
  /** Timer tick interval in milliseconds (default: `50`). */
  tickIntervalMs?: number | undefined;
  /** Invoked when the user clicks Undo; cancels pending commit/expire callbacks. */
  onUndo: () => void;
  /** Invoked once when the countdown elapses without an undo. */
  onCommit?: (() => void) | undefined;
  /** Alias callback invoked once when the countdown expires without an undo. */
  onExpire?: (() => void) | undefined;
  /** Optional manual dismiss handler; renders a mobile-hardened close button and binds `Escape` dismiss when supplied. */
  onDismiss?: (() => void) | undefined;
  /** Pause countdown while pointer hovers over the toast (default: `true`). */
  pauseOnHover?: boolean | undefined;
  /** Pause countdown while keyboard focus is inside the toast (default: `true`). */
  pauseOnFocus?: boolean | undefined;
  /** Localized labels and progress formatter. */
  labels?: CountdownUndoToastLabels | undefined;
  /** Additional classes applied to the toast container. */
  className?: string | undefined;
}

function useCountdownTimer(
  open: boolean,
  isPaused: boolean,
  safeDuration: number,
  safeTick: number,
  onComplete: () => void
): { remainingMs: number; cancel: () => boolean } {
  const [remainingMs, setRemainingMs] = React.useState<number>(safeDuration);
  const [prevOpen, setPrevOpen] = React.useState<boolean>(open);
  const [prevDuration, setPrevDuration] = React.useState<number>(safeDuration);

  // Synchronously reset remainingMs on reopen/duration change so reopening never flashes 0s for 1 frame.
  if (open !== prevOpen || safeDuration !== prevDuration) {
    setPrevOpen(open);
    setPrevDuration(safeDuration);
    if (open) {
      setRemainingMs(safeDuration);
    }
  }

  const remainingRef = React.useRef<number>(safeDuration);
  const settledRef = React.useRef<boolean>(false);
  const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const onCompleteRef = React.useRef(onComplete);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  React.useEffect(() => {
    if (open) {
      settledRef.current = false;
      remainingRef.current = safeDuration;
      setRemainingMs(safeDuration);
    } else {
      clearTimer();
    }
  }, [clearTimer, open, safeDuration]);

  React.useEffect(() => {
    if (!open || isPaused || settledRef.current) return;
    let lastTickMs = Date.now();
    const timer = setInterval(() => {
      if (settledRef.current) {
        clearTimer();
        return;
      }
      const nowMs = Date.now();
      const elapsed = Math.max(0, nowMs - lastTickMs);
      lastTickMs = nowMs;
      const next = Math.max(0, remainingRef.current - elapsed);
      remainingRef.current = next;
      setRemainingMs(next);
      if (next === 0 && !settledRef.current) {
        settledRef.current = true;
        clearTimer();
        onCompleteRef.current();
      }
    }, safeTick);
    timerRef.current = timer;
    return () => {
      clearInterval(timer);
      if (timerRef.current === timer) {
        timerRef.current = null;
      }
    };
  }, [clearTimer, open, isPaused, safeDuration, safeTick]);

  const cancel = React.useCallback((): boolean => {
    clearTimer();
    if (settledRef.current) return false;
    settledRef.current = true;
    return true;
  }, [clearTimer]);

  return { remainingMs, cancel };
}

function useEscapeDismiss(
  open: boolean,
  onDismiss: (() => void) | undefined,
  cancel: () => boolean
): void {
  const onDismissRef = React.useRef(onDismiss);
  React.useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  React.useEffect(() => {
    if (!open || !onDismissRef.current || typeof document === "undefined") {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
        return;
      }
      if (!onDismissRef.current) return;
      event.preventDefault();
      cancel();
      onDismissRef.current();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [cancel, open, onDismiss]);
}

function resolveCountdownLabels(
  labels: CountdownUndoToastLabels | undefined,
  remainingSec: number
) {
  return {
    undoLabel: labels?.undo ?? "Undo",
    dismissLabel: labels?.dismiss ?? "Dismiss",
    pausedLabel: labels?.paused ?? "Paused",
    progressLabel: labels?.progressLabel ?? "Time remaining to undo",
    timeText: labels?.secondsRemaining ? labels.secondsRemaining(remainingSec) : `${remainingSec}s`,
  };
}

function CountdownProgressBar({
  label,
  remainingMs,
  durationMs,
}: {
  label: string;
  remainingMs: number;
  durationMs: number;
}) {
  const pct = Math.max(0, Math.min(100, (remainingMs / durationMs) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={Math.round(remainingMs)}
      data-slot="countdown-undo-progress"
      className="h-1 w-full bg-muted"
    >
      <div
        className="h-full bg-primary transition-[width] duration-75 ease-linear motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function CountdownToastActions({
  undoLabel,
  dismissLabel,
  onUndoClick,
  onDismissClick,
}: {
  undoLabel: string;
  dismissLabel: string;
  onUndoClick: () => void;
  onDismissClick: (() => void) | undefined;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onUndoClick}
        data-slot="countdown-undo-action"
        className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{undoLabel}</span>
      </button>

      {onDismissClick ? (
        <button
          type="button"
          onClick={onDismissClick}
          aria-label={dismissLabel}
          data-slot="countdown-undo-dismiss"
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Accessible timed undo notification bar with isolated `role="status"` / `aria-live="polite"`
 * announcement region (decoupled from the 20Hz progressbar), hover/focus pause,
 * `Escape` dismiss when `onDismiss` is provided, reduced-motion progress bar,
 * mobile `>= 44px` Undo button, and full `labels` i18n customization.
 */
export function CountdownUndoToast({
  open,
  message,
  description,
  durationMs = 5000,
  tickIntervalMs = 50,
  onUndo,
  onCommit,
  onExpire,
  onDismiss,
  pauseOnHover = true,
  pauseOnFocus = true,
  labels,
  className,
}: CountdownUndoToastProps) {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(100, Math.floor(durationMs)) : 5000;
  const safeTick = Number.isFinite(tickIntervalMs) ? Math.max(16, Math.floor(tickIntervalMs)) : 50;

  const [hovered, setHovered] = React.useState<boolean>(false);
  const [focused, setFocused] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open || !pauseOnHover) setHovered(false);
  }, [open, pauseOnHover]);

  React.useEffect(() => {
    if (!open || !pauseOnFocus) setFocused(false);
  }, [open, pauseOnFocus]);

  const isPaused = (pauseOnHover && hovered) || (pauseOnFocus && focused);
  const { remainingMs, cancel } = useCountdownTimer(open, isPaused, safeDuration, safeTick, () => {
    onCommit?.();
    onExpire?.();
  });

  useEscapeDismiss(open, onDismiss, cancel);

  if (!open) return null;

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const { undoLabel, dismissLabel, pausedLabel, progressLabel, timeText } = resolveCountdownLabels(
    labels,
    remainingSec
  );

  return (
    <div
      data-slot="countdown-undo-toast"
      data-paused={isPaused ? "true" : "false"}
      onMouseEnter={() => { if (pauseOnHover) setHovered(true); }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => { if (pauseOnFocus) setFocused(true); }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      className={cn(
        "relative w-full max-w-md overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <div
              role="status"
              aria-live="polite"
              data-slot="countdown-undo-announcement"
              className="min-w-0 flex-1 space-y-0.5"
            >
              <span className="block truncate">{message}</span>
              {description ? <p className="text-xs font-normal text-muted-foreground">{description}</p> : null}
              {isPaused ? <span className="sr-only">{pausedLabel}</span> : null}
            </div>
            <span
              aria-hidden="true"
              data-slot="countdown-undo-timer"
              className="shrink-0 tabular-nums text-xs font-normal text-muted-foreground"
            >
              {isPaused ? `${timeText} · ${pausedLabel}` : timeText}
            </span>
          </div>
        </div>

        <CountdownToastActions
          undoLabel={undoLabel}
          dismissLabel={dismissLabel}
          onUndoClick={() => { if (cancel()) onUndo(); }}
          onDismissClick={onDismiss ? () => { cancel(); onDismiss(); } : undefined}
        />
      </div>

      <CountdownProgressBar label={progressLabel} remainingMs={remainingMs} durationMs={safeDuration} />
    </div>
  );
}
