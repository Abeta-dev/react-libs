/**
 * Internal pure-TypeScript Web Storage & clock utilities shared across `@abeta.dev/auth/core`.
 */

export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function resolveBrowserStorage(
  kind: "sessionStorage" | "localStorage"
): BrowserStorageLike | null {
  try {
    if (typeof globalThis === "undefined" || !(kind in globalThis)) {
      return null;
    }
    const candidate = Reflect.get(globalThis, kind) as Partial<BrowserStorageLike> | undefined;
    if (
      candidate &&
      typeof candidate.getItem === "function" &&
      typeof candidate.setItem === "function" &&
      typeof candidate.removeItem === "function"
    ) {
      return candidate as BrowserStorageLike;
    }
  } catch {
    // Restricted WebViews, private browsing, or sandboxed iframes can throw SecurityError.
  }
  return null;
}

export function readSafeClock(clock: () => number): number {
  try {
    const value = clock();
    return Number.isFinite(value) ? value : Date.now();
  } catch {
    return Date.now();
  }
}
