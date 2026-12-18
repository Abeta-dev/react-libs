/**
 * Pure, Node/RSC-safe debounce factories (`createDebouncer`, `createDebouncedCallback`).
 * Zero React or DOM dependencies — directly testable in Node and usable in headless engines.
 */

export interface DebouncerOptions {
  /**
   * When `true`, scheduling an empty string (`""`) bypasses the delay timer,
   * cancels any pending emission, and emits immediately. Default: `false`.
   */
  immediateEmpty?: boolean | undefined;
}

export interface Debouncer<T> {
  /** Schedules `value` to be emitted after `delayMs` (or immediately if `immediateEmpty` matches). */
  schedule: (value: T) => void;
  /** Cancels any pending scheduled emission without emitting. */
  cancel: () => void;
  /** Immediately emits any pending value and clears the timer. */
  flush: () => void;
  /** Returns `true` while a scheduled emission is waiting for its timer. */
  isPending: () => boolean;
}

export interface DebouncedCallback<TArgs extends readonly unknown[]> {
  (...args: TArgs): void;
  /** Cancels any pending scheduled invocation. */
  cancel: () => void;
  /** Immediately executes any pending invocation with its latest arguments. */
  flush: () => void;
  /** Returns `true` while a scheduled invocation is pending. */
  isPending: () => boolean;
}

function normalizeDelay(delayMs: number): number {
  return Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0;
}

/**
 * Creates a pure stateful debouncer that emits the latest scheduled value after `delayMs`.
 */
export function createDebouncer<T>(
  onEmit: (value: T) => void,
  delayMs = 400,
  options?: DebouncerOptions
): Debouncer<T> {
  const wait = normalizeDelay(delayMs);
  const immediateEmpty = Boolean(options?.immediateEmpty);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasPending = false;
  let pendingValue: T | undefined;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    hasPending = false;
    pendingValue = undefined;
  };

  const flush = () => {
    if (!hasPending) return;
    const valueToEmit = pendingValue as T;
    cancel();
    onEmit(valueToEmit);
  };

  const schedule = (value: T) => {
    cancel();
    if (wait === 0 || (immediateEmpty && value === "")) {
      onEmit(value);
      return;
    }
    hasPending = true;
    pendingValue = value;
    timer = setTimeout(() => {
      timer = null;
      hasPending = false;
      const emitVal = pendingValue as T;
      pendingValue = undefined;
      onEmit(emitVal);
    }, wait);
  };

  return {
    schedule,
    cancel,
    flush,
    isPending: () => hasPending,
  };
}

/**
 * Creates a pure debounced function wrapper with `.cancel()`, `.flush()`, and `.isPending()`.
 */
export function createDebouncedCallback<TArgs extends readonly unknown[]>(
  fn: (...args: TArgs) => void,
  delayMs = 400
): DebouncedCallback<TArgs> {
  const wait = normalizeDelay(delayMs);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingArgs: TArgs | null = null;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pendingArgs = null;
  };

  const flush = () => {
    if (pendingArgs === null) return;
    const args = pendingArgs;
    cancel();
    fn(...args);
  };

  const debounced = ((...args: TArgs) => {
    cancel();
    if (wait === 0) {
      fn(...args);
      return;
    }
    pendingArgs = args;
    timer = setTimeout(() => {
      timer = null;
      const latest = pendingArgs;
      pendingArgs = null;
      if (latest !== null) {
        fn(...latest);
      }
    }, wait);
  }) as DebouncedCallback<TArgs>;

  debounced.cancel = cancel;
  debounced.flush = flush;
  debounced.isPending = () => pendingArgs !== null;

  return debounced;
}
