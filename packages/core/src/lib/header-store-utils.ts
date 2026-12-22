/**
 * @file header-store-utils.ts — Internal shared guards for core cache/header/session stores.
 */

export const MAX_TIMER_DELAY_MS = 2_147_483_647;

/**
 * Returns `true` when `value` contains ASCII control characters (`< 0x20` or `0x7f`).
 * Pass `allowTab = true` for HTTP header values where OWS HTAB (`0x09`) is permitted.
 */
export function hasAsciiControlChar(value: string, allowTab = false): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x7f || (code < 0x20 && !(allowTab && code === 0x09))) {
      return true;
    }
  }
  return false;
}

/**
 * Returns `true` when `value` contains characters unsafe in HTTP header field values
 * (control chars `< 0x20`, DEL `0x7f`, or non-ASCII `>= 0x80` that trigger Fetch ByteString
 * `TypeError`s or Unicode line-separator smuggling).
 */
export function hasInvalidHeaderValueChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code >= 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Safely reads a property from `globalThis` without throwing in SSR, private browsing,
 * or sandboxed iframe environments.
 */
export function readGlobalProp<T>(prop: string): T | null {
  try {
    if (typeof globalThis !== "undefined" && prop in globalThis) {
      const value = Reflect.get(globalThis, prop);
      return value ? (value as T) : null;
    }
  } catch {
    // SSR, private browsing, or sandboxed iframe.
  }
  return null;
}

/**
 * Invokes each subscriber snapshot with error isolation so one throwing listener
 * never prevents remaining subscribers from receiving updates.
 */
export function notifyStoreListeners<TArgs extends unknown[]>(
  listeners: ReadonlySet<(...args: TArgs) => void>,
  ...args: TArgs
): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(...args);
    } catch {
      // Isolate subscriber errors.
    }
  }
}
