"use client";

import * as React from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import { cn } from "../lib/utils";

export interface CountdownUndoToastLabels {
  /** Primary undo action label (default: `"Undo"`). */
  undo?: string | undefined;
  /** Optional Undo button label shown while `isUndoing` is `true` (defaults to `undo`). */
  undoing?: string | undefined;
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
  /**
   * Optional absolute deadline timestamp in epoch milliseconds (e.g. `Date.now() + 5000`).
   * When finite, remaining time is computed from `expiresAtMs - Date.now()` so re-renders
   * or unrelated prop updates never reset the active countdown timer. Falls back to
   * relative `durationMs` when omitted or non-finite.
   */
  expiresAtMs?: number | undefined;
  /**
   * When `true`, disables the Undo button with `aria-busy="true"`, renders a loading
   * spinner, and pauses the countdown while the async undo request is in flight.
   */
  isUndoing?: boolean | undefined;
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

function computeRemaining(deadline: number | undefined, fallback: number): number {
  return deadline !== undefined ? Math.max(0, Math.floor(deadline - Date.now())) : fallback;
}

function useCountdownTimer(
  open: boolean,
  isPaused: boolean,
  isUndoing: boolean,
  safeDuration: number,
  deadline: number | undefined,
  safeTick: number,
  onComplete: () => void
): { remainingMs: number; windowMaxMs: number; cancel: () => boolean } {
  const relDuration = deadline === undefined ? safeDuration : undefined;
  const resetKey = deadline !== undefined ? `e:${deadline}` : `d:${safeDuration}`;

  const [remainingMs, setRemainingMs] = React.useState<number>(() =>
    computeRemaining(deadline, safeDuration)
  );
  const [windowMaxMs, setWindowMaxMs] = React.useState<number>(() =>
    Math.max(safeDuration, computeRemaining(deadline, safeDuration), 1)
  );
  const [prevKey, setPrevKey] = React.useState<string>(open ? resetKey : "");

  // Synchronously reset remainingMs on reopen or deadline/duration change so reopening never flashes 0s.
  const activeKey = open ? resetKey : "";
  if (activeKey !== prevKey) {
    setPrevKey(activeKey);
    if (open) {
      const next = computeRemaining(deadline, safeDuration);
      setRemainingMs(next);
      setWindowMaxMs(Math.max(safeDuration, next, 1));
    }
  }

  const remainingRef = React.useRef<number>(remainingMs);
  const settledRef = React.useRef<boolean>(false);
  const lastResetKeyRef = React.useRef<string>("");
  const prevUndoingRef = React.useRef<boolean>(isUndoing);
  const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const onCompleteRef = React.useRef(onComplete);
  const safeDurationRef = React.useRef<number>(safeDuration);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    onCompleteRef.current = onComplete;
    safeDurationRef.current = safeDuration;
  }, [onComplete, safeDuration]);

  React.useEffect(() => {
    const wasUndoing = prevUndoingRef.current;
    prevUndoingRef.current = isUndoing;
    if (wasUndoing && !isUndoing && open) {
      settledRef.current = false;
    }
  }, [isUndoing, open]);

  React.useEffect(() => {
    if (!open) {
      lastResetKeyRef.current = "";
      clearTimer();
      return;
    }
    if (lastResetKeyRef.current !== resetKey) {
      lastResetKeyRef.current = resetKey;
      settledRef.current = false;
      const fallback = relDuration ?? safeDurationRef.current;
      const next = computeRemaining(deadline, fallback);
      remainingRef.current = next;
      setRemainingMs(next);
      setWindowMaxMs(Math.max(fallback, next, 1));
    }
  }, [clearTimer, open, resetKey, deadline, relDuration]);

  React.useEffect(() => {
    if (!open || isPaused || settledRef.current) return;
    let lastMs = Date.now();
    const tick = () => {
      if (settledRef.current) {
        clearTimer();
        return;
      }
      const now = Date.now();
      const next =
        deadline !== undefined
          ? Math.max(0, Math.floor(deadline - now))
          : Math.max(0, remainingRef.current - Math.max(0, now - lastMs));
      lastMs = now;
      remainingRef.current = next;
      setRemainingMs(next);
      if (next === 0 && !settledRef.current) {
        settledRef.current = true;
        clearTimer();
        onCompleteRef.current();
      }
    };
    if (deadline !== undefined) {
      tick();
      if (settledRef.current) return;
    }
    const timer = setInterval(tick, safeTick);
    timerRef.current = timer;
    return () => {
      clearInterval(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [clearTimer, open, isPaused, deadline, relDuration, safeTick]);

  const cancel = React.useCallback((): boolean => {
    clearTimer();
    if (settledRef.current) return false;
    settledRef.current = true;
    return true;
  }, [clearTimer]);

  return { remainingMs, windowMaxMs, cancel };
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
  remainingSec: number,
  isUndoing: boolean
) {
  const baseUndoLabel = labels?.undo ?? "Undo";
  return {
    undoLabel: isUndoing ? (labels?.undoing ?? baseUndoLabel) : baseUndoLabel,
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
  const safeMax = Math.max(durationMs, 1);
  const clampedRemaining = Math.max(0, Math.min(safeMax, remainingMs));
  const pct = (clampedRemaining / safeMax) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(clampedRemaining)}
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
  isUndoing,
  onUndoClick,
  onDismissClick,
}: {
  undoLabel: string;
  dismissLabel: string;
  isUndoing: boolean;
  onUndoClick: () => void;
  onDismissClick: (() => void) | undefined;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        disabled={isUndoing}
        aria-busy={isUndoing ? true : undefined}
        onClick={onUndoClick}
        data-slot="countdown-undo-action"
        className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
      >
        {isUndoing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        )}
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
 * announcement region (decoupled from the 20Hz progressbar), absolute `expiresAtMs` deadline
 * stability across re-renders, async `isUndoing` backpressure (`aria-busy="true"` + paused timer),
 * hover/focus pause, `Escape` dismiss when `onDismiss` is provided, reduced-motion progress bar,
 * mobile `>= 44px` Undo button, and full `labels` i18n customization.
 */
export function CountdownUndoToast({
  open,
  message,
  description,
  durationMs = 5000,
  expiresAtMs,
  isUndoing = false,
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
  const validExpiresAtMs =
    typeof expiresAtMs === "number" && Number.isFinite(expiresAtMs) ? expiresAtMs : undefined;

  const [hovered, setHovered] = React.useState<boolean>(false);
  const [focused, setFocused] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open || !pauseOnHover) setHovered(false);
  }, [open, pauseOnHover]);

  React.useEffect(() => {
    if (!open || !pauseOnFocus) setFocused(false);
  }, [open, pauseOnFocus]);

  const isHoverOrFocusPaused = (pauseOnHover && hovered) || (pauseOnFocus && focused);
  const isPaused = isUndoing || isHoverOrFocusPaused;

  const { remainingMs, windowMaxMs, cancel } = useCountdownTimer(
    open,
    isPaused,
    isUndoing,
    safeDuration,
    validExpiresAtMs,
    safeTick,
    () => {
      onCommit?.();
      onExpire?.();
    }
  );

  useEscapeDismiss(open, onDismiss, cancel);

  if (!open) return null;

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressMaxMs = Math.max(safeDuration, windowMaxMs, remainingMs, 1);
  const { undoLabel, dismissLabel, pausedLabel, progressLabel, timeText } = resolveCountdownLabels(
    labels,
    remainingSec,
    isUndoing
  );

  return (
    <div
      data-slot="countdown-undo-toast"
      data-paused={isPaused ? "true" : "false"}
      data-undoing={isUndoing ? "true" : "false"}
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
              {isHoverOrFocusPaused && !isUndoing ? <span className="sr-only">{pausedLabel}</span> : null}
            </div>
            <span
              aria-hidden="true"
              data-slot="countdown-undo-timer"
              className="shrink-0 tabular-nums text-xs font-normal text-muted-foreground"
            >
              {isHoverOrFocusPaused && !isUndoing ? `${timeText} · ${pausedLabel}` : timeText}
            </span>
          </div>
        </div>

        <CountdownToastActions
          undoLabel={undoLabel}
          dismissLabel={dismissLabel}
          isUndoing={isUndoing}
          onUndoClick={() => {
            if (isUndoing) return;
            if (cancel()) onUndo();
          }}
          onDismissClick={onDismiss ? () => { cancel(); onDismiss(); } : undefined}
        />
      </div>

      <CountdownProgressBar label={progressLabel} remainingMs={remainingMs} durationMs={progressMaxMs} />
    </div>
  );
}
