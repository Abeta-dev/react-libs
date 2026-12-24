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
   * Synced in client effects for zero SSR hydration mismatch; falls back to `durationMs` if omitted/non-finite.
   */
  expiresAtMs?: number | undefined;
  /** When `true`, disables Undo/Dismiss (`aria-busy="true"`), announces status, and pauses countdown. */
  isUndoing?: boolean | undefined;
  /** Timer tick interval in milliseconds (default: `50`). */
  tickIntervalMs?: number | undefined;
  /** Invoked when the user clicks Undo; cancels pending commit/expire callbacks. */
  onUndo: () => void;
  /** Invoked once when the countdown elapses without an undo. */
  onCommit?: (() => void) | undefined;
  /** Alias callback invoked once when the countdown expires without an undo. */
  onExpire?: (() => void) | undefined;
  /** Optional manual dismiss handler; renders close button and binds `Escape` dismiss when supplied. */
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

interface TimerState {
  remaining: number;
  settled: boolean;
  lastKey: string;
  wasUndoing: boolean;
  timer: ReturnType<typeof setInterval> | null;
  onComplete: () => void;
  safeDuration: number;
}

function computeClientRemaining(deadline: number | undefined, fallback: number): number {
  return deadline !== undefined ? Math.max(0, Math.floor(deadline - Date.now())) : fallback;
}

function useCountdownInterval(
  open: boolean,
  isPaused: boolean,
  deadline: number | undefined,
  relDuration: number | undefined,
  safeTick: number,
  stateRef: React.MutableRefObject<TimerState>,
  clearTimer: () => void,
  setRemainingMs: React.Dispatch<React.SetStateAction<number>>
): void {
  React.useEffect(() => {
    const st = stateRef.current;
    if (!open || isPaused || st.settled) return;
    let lastMs = Date.now();
    const tick = () => {
      if (st.settled) {
        clearTimer();
        return;
      }
      const now = Date.now();
      const next =
        deadline !== undefined
          ? Math.max(0, Math.floor(deadline - now))
          : Math.max(0, st.remaining - Math.max(0, now - lastMs));
      lastMs = now;
      st.remaining = next;
      setRemainingMs(next);
      if (next === 0 && !st.settled) {
        st.settled = true;
        clearTimer();
        st.onComplete();
      }
    };
    if (deadline !== undefined) {
      tick();
      if (st.settled) return;
    }
    const timer = setInterval(tick, safeTick);
    st.timer = timer;
    return () => {
      clearInterval(timer);
      if (st.timer === timer) st.timer = null;
    };
  }, [clearTimer, open, isPaused, deadline, relDuration, safeTick, stateRef, setRemainingMs]);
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

  const [remainingMs, setRemainingMs] = React.useState(safeDuration);
  const [windowMaxMs, setWindowMaxMs] = React.useState(Math.max(safeDuration, 1));
  const [prevKey, setPrevKey] = React.useState(open ? resetKey : "");

  const activeKey = open ? resetKey : "";
  if (activeKey !== prevKey) {
    setPrevKey(activeKey);
    if (open) {
      setRemainingMs(safeDuration);
      setWindowMaxMs(Math.max(safeDuration, 1));
    }
  }

  const stateRef = React.useRef<TimerState>({
    remaining: safeDuration,
    settled: false,
    lastKey: "",
    wasUndoing: isUndoing,
    timer: null,
    onComplete,
    safeDuration,
  });

  const clearTimer = React.useCallback(() => {
    const st = stateRef.current;
    if (st.timer !== null) {
      clearInterval(st.timer);
      st.timer = null;
    }
  }, []);

  React.useEffect(() => {
    const st = stateRef.current;
    st.onComplete = onComplete;
    st.safeDuration = safeDuration;
  }, [onComplete, safeDuration]);

  React.useEffect(() => {
    const st = stateRef.current;
    if (st.wasUndoing && !isUndoing && open) st.settled = false;
    st.wasUndoing = isUndoing;
  }, [isUndoing, open]);

  React.useEffect(() => {
    const st = stateRef.current;
    if (!open) {
      st.lastKey = "";
      clearTimer();
      return;
    }
    if (st.lastKey !== resetKey) {
      st.lastKey = resetKey;
      st.settled = false;
      const fallback = relDuration ?? st.safeDuration;
      const next = computeClientRemaining(deadline, fallback);
      st.remaining = next;
      setRemainingMs(next);
      setWindowMaxMs(Math.max(fallback, next, 1));
    }
  }, [clearTimer, open, resetKey, deadline, relDuration]);

  useCountdownInterval(open, isPaused, deadline, relDuration, safeTick, stateRef, clearTimer, setRemainingMs);

  const cancel = React.useCallback((): boolean => {
    clearTimer();
    if (stateRef.current.settled) return false;
    stateRef.current.settled = true;
    return true;
  }, [clearTimer]);

  return { remainingMs, windowMaxMs, cancel };
}

function useEscapeDismiss(
  open: boolean,
  isUndoing: boolean,
  onDismiss: (() => void) | undefined,
  cancel: () => boolean
): void {
  const ref = React.useRef(onDismiss);
  React.useEffect(() => {
    ref.current = onDismiss;
  }, [onDismiss]);

  React.useEffect(() => {
    if (!open || isUndoing || !ref.current || typeof document === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || !ref.current) return;
      e.preventDefault();
      cancel();
      ref.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [cancel, open, isUndoing, onDismiss]);
}

function CountdownAnnouncement({
  message,
  description,
  isUndoing,
  uiPaused,
  undoLabel,
  pausedLabel,
  timeText,
}: {
  message: React.ReactNode;
  description: React.ReactNode | undefined;
  isUndoing: boolean;
  uiPaused: boolean;
  undoLabel: string;
  pausedLabel?: string | undefined;
  timeText: string;
}) {
  const paused = (pausedLabel ?? "Paused").trim();
  let srStatus: string | null = null;
  if (isUndoing) srStatus = undoLabel || null;
  else if (uiPaused && paused) srStatus = paused;

  return (
    <div className="min-w-0 flex-1 space-y-0.5">
      <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
        <div
          role="status"
          aria-live="polite"
          data-slot="countdown-undo-announcement"
          className="min-w-0 flex-1 space-y-0.5"
        >
          <span className="block min-w-0 truncate">{message}</span>
          {description ? (
            <p className="min-w-0 break-words text-xs font-normal text-muted-foreground">{description}</p>
          ) : null}
          {srStatus ? <span className="sr-only">{srStatus}</span> : null}
        </div>
        <span
          aria-hidden="true"
          data-slot="countdown-undo-timer"
          className="shrink-0 tabular-nums text-xs font-normal text-muted-foreground"
        >
          {uiPaused && !isUndoing && paused ? `${timeText} · ${paused}` : timeText}
        </span>
      </div>
    </div>
  );
}

function CountdownProgressBar({ label, rem, max }: { label?: string | undefined; rem: number; max: number }) {
  const safeMax = Math.max(max, 1);
  const clamped = Math.max(0, Math.min(safeMax, rem));
  return (
    <div
      role="progressbar"
      aria-label={label?.trim() || "Time remaining to undo"}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(clamped)}
      data-slot="countdown-undo-progress"
      className="h-1 w-full bg-muted"
    >
      <div
        className="h-full bg-primary transition-[width] duration-75 ease-linear motion-reduce:transition-none"
        style={{ width: `${(clamped / safeMax) * 100}%` }}
      />
    </div>
  );
}

function CountdownToastActions({
  undoLabel,
  dismissLabel,
  isUndoing,
  onUndo,
  onDismiss,
}: {
  undoLabel: string;
  dismissLabel: string;
  isUndoing: boolean;
  onUndo: () => void;
  onDismiss: (() => void) | undefined;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        disabled={isUndoing}
        aria-busy={isUndoing ? true : undefined}
        onClick={onUndo}
        data-slot="countdown-undo-action"
        className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
      >
        {isUndoing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{undoLabel}</span>
      </button>
      {onDismiss ? (
        <button
          type="button"
          disabled={isUndoing}
          onClick={onDismiss}
          aria-label={dismissLabel}
          data-slot="countdown-undo-dismiss"
          className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Accessible timed undo notification bar with SSR-hydration-safe `expiresAtMs` deadline
 * stability, async `isUndoing` backpressure (`aria-busy="true"` + polite status + disabled dismiss),
 * hover/focus pause, `Escape` dismiss, reduced-motion progress bar, and full `labels` i18n.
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
  const safeTick = Number.isFinite(tickIntervalMs)
    ? Math.min(2_147_483_647, Math.max(16, Math.floor(tickIntervalMs)))
    : 50;
  const validExpiresAtMs =
    typeof expiresAtMs === "number" && Number.isFinite(expiresAtMs) ? expiresAtMs : undefined;

  const toastRef = React.useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = React.useState(false);
  const [focused, setFocused] = React.useState(false);

  React.useEffect(() => {
    if (!open || !pauseOnHover) setHovered(false);
  }, [open, pauseOnHover]);

  React.useEffect(() => {
    setFocused(
      open && pauseOnFocus && typeof document !== "undefined"
        ? Boolean(toastRef.current?.contains(document.activeElement))
        : false
    );
  }, [open, pauseOnFocus, isUndoing]);

  const uiPaused = (pauseOnHover && hovered) || (pauseOnFocus && focused);
  const isPaused = isUndoing || uiPaused;

  const { remainingMs, windowMaxMs, cancel } = useCountdownTimer(
    open,
    isPaused,
    isUndoing,
    safeDuration,
    validExpiresAtMs,
    safeTick,
    () => { onCommit?.(); onExpire?.(); }
  );

  useEscapeDismiss(open, isUndoing, onDismiss, cancel);

  if (!open) return null;

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const baseUndo = labels?.undo?.trim() || "Undo";
  const undoLabel = isUndoing ? labels?.undoing?.trim() || baseUndo : baseUndo;
  const dismissLabel = labels?.dismiss?.trim() || "Dismiss";
  const timeText = labels?.secondsRemaining ? labels.secondsRemaining(remainingSec) : `${remainingSec}s`;

  return (
    <div
      ref={toastRef}
      data-slot="countdown-undo-toast"
      data-paused={isPaused ? "true" : "false"}
      data-undoing={isUndoing ? "true" : "false"}
      onMouseEnter={() => { if (pauseOnHover) setHovered(true); }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => { if (pauseOnFocus) setFocused(true); }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className={cn(
        "relative w-full max-w-md overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg",
        className
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
        <CountdownAnnouncement
          message={message}
          description={description}
          isUndoing={isUndoing}
          uiPaused={uiPaused}
          undoLabel={undoLabel}
          pausedLabel={labels?.paused}
          timeText={timeText}
        />
        <CountdownToastActions
          undoLabel={undoLabel}
          dismissLabel={dismissLabel}
          isUndoing={isUndoing}
          onUndo={() => { if (!isUndoing && cancel()) onUndo(); }}
          onDismiss={onDismiss ? () => { if (!isUndoing) { cancel(); onDismiss(); } } : undefined}
        />
      </div>
      <CountdownProgressBar
        label={labels?.progressLabel}
        rem={remainingMs}
        max={Math.max(safeDuration, windowMaxMs, remainingMs, 1)}
      />
    </div>
  );
}
